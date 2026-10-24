package com.ssafy.seoulisland.racing.league;

import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.ConcurrentWebSocketSessionDecorator;

import com.ssafy.seoulisland.identity.PlayerDisconnector;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.racing.league.RacingLeagueData.Ref;
import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.FieldError;
import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.RankChange;
import com.ssafy.seoulisland.racing.league.RacingRank.Profile;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 레이싱 리그 5단계 멀티 방: 방 목록 · 만들기 · 참가(코드로도) · 나가기(REST) + WebSocket /ws/racing/{roomId}.
 * 판정 규칙은 {@link RacingRoomMatch}. 끝난 방은 사람마다 racing_results 한 줄(race_id = 방 × 사람)로 저장하고,
 * 랭크방은 같은 트랜잭션에서 RP 반영 (RacingRank.apply, 인원 = 출발한 사람 수). 같은 줄이 이미 있으면 다시 반영하지 않는다.
 */
@Service
public class RacingRoomService implements PlayerDisconnector {
    /** 지표 (S0): tick 지연 · 처리 시간. 테스트에서 직접 만들면 기록 안 함 */
    private com.ssafy.seoulisland.ops.RealtimeMeters.Tick tickMeter = com.ssafy.seoulisland.ops.RealtimeMeters.Tick.NOOP;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void realtimeMeters(com.ssafy.seoulisland.ops.RealtimeMeters meters) {
        this.tickMeter = meters.tick("racing", 50, false);
    }

    private static final Logger log = LoggerFactory.getLogger(RacingRoomService.class);
    static final int MAX_ROOMS = 40, MAX_FRIENDLY_LAPS = 5;
    /** 티어 → 차 id 앞부분 (프런트 racing/vehicle/cars 티어 차 · racing-tiers.json body). */
    static final Map<String, String> CAR_PREFIX = Map.of("silver", "kart-", "gold", "sedan-", "platinum", "sports-", "diamond", "f1-");
    private static final String CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

    record Car(String carId, String carKey, Map<String, Integer> stats) {
    }

    record Connection(UUID player, RacingRoomMatch room, WebSocketSession socket) {
    }

    final Map<UUID, RacingRoomMatch> rooms = new ConcurrentHashMap<>();
    final Map<UUID, UUID> membership = new ConcurrentHashMap<>();
    final Map<String, Connection> connections = new ConcurrentHashMap<>();
    private final Map<UUID, Integer> sentVersion = new ConcurrentHashMap<>();
    private final JsonMapper json;
    private final JdbcClient db;
    private final TransactionTemplate tx;
    private final RacingRankService rank;
    private final RacingLeagueService league;
    private final SecureRandom random = new SecureRandom();
    private long ticks;

    public RacingRoomService(JsonMapper json, JdbcClient db, PlatformTransactionManager txManager, RacingRankService rank, RacingLeagueService league) {
        this.json = json;
        this.db = db;
        this.tx = txManager == null ? null : new TransactionTemplate(txManager);
        this.rank = rank;
        this.league = league;
    }

    RacingRoomMatch room(UUID id) {
        RacingRoomMatch r = rooms.get(id);
        if (r == null) throw RacingLeagueException.roomNotFound();
        return r;
    }

    public List<Map<String, Object>> list(String tier) {
        return rooms.values().stream().filter(r -> "waiting".equals(r.phase) && (tier == null || tier.equals(r.tier)))
                .map(RacingRoomMatch::summary).toList();
    }

    public Map<String, Object> me(UUID player) {
        UUID id = membership.get(player);
        RacingRoomMatch r = id == null ? null : rooms.get(id);
        if (r == null) return null;
        synchronized (r) {
            RacingRoomMatch.Racer p = r.players.get(player);
            return p == null || p.left ? null : r.view(player, System.currentTimeMillis());
        }
    }

    /** 차 · 스탯 검사 (티어 차만 · 스탯 5개 20~60 합계 200). 참가할 때 잠긴다. */
    static Car car(String tier, Map<String, Object> body) {
        List<FieldError> errors = new ArrayList<>();
        Object carId = body == null ? null : body.get("carId"), carKey = body == null ? null : body.get("carKey");
        if (!(carId instanceof String id) || !RacingLeagueService.CAR_ID.matcher(id).matches() || !id.startsWith(CAR_PREFIX.get(tier)))
            errors.add(new FieldError("carId", CAR_PREFIX.get(tier) + "… 티어 차여야 합니다."));
        if (!(carKey instanceof String key) || !RacingLeagueService.CAR_KEY.matcher(key).matches())
            errors.add(new FieldError("carKey", "default 또는 drawn:<id> 입니다."));
        Map<String, Integer> stats = new LinkedHashMap<>();
        if (body != null && body.get("stats") instanceof Map<?, ?> m)
            for (var e : m.entrySet()) if (e.getValue() instanceof Number n) stats.put(String.valueOf(e.getKey()), n.intValue());
        RacingLeagueService.statErrors(stats, errors);
        if (!errors.isEmpty()) throw RacingLeagueException.invalid(errors);
        return new Car((String) carId, (String) carKey, RacingLeagueService.canonicalStats(stats));
    }

    /** body: { name?, kind: RANKED|FRIENDLY, tier?(친선), mapId?(친선, 없으면 서버), laps?(친선 1~5), capacity 2~8, aiFill?(친선), carId, carKey, stats } */
    public synchronized Map<String, Object> create(PlayerPrincipal me, Map<String, Object> body) {
        requireFree(me.playerId());
        String kind = body == null ? null : String.valueOf(body.get("kind"));
        if (!"RANKED".equals(kind) && !"FRIENDLY".equals(kind)) throw RacingLeagueException.invalid(List.of(new FieldError("kind", "RANKED 또는 FRIENDLY 입니다.")));
        boolean ranked = "RANKED".equals(kind);
        String tier = ranked ? rank.view(me.playerId()).tier() : String.valueOf(body.get("tier"));
        if (RacingLeagueData.tier(tier) == null) throw RacingLeagueException.invalid(List.of(new FieldError("tier", "없는 티어입니다.")));
        int capacity = body.get("capacity") instanceof Number n ? n.intValue() : ranked ? RacingRoomMatch.MAX_CAPACITY : 4;
        int min = ranked ? RacingRoomMatch.MIN_RANKED : 2;
        if (capacity < min || capacity > RacingRoomMatch.MAX_CAPACITY)
            throw RacingLeagueException.invalid(List.of(new FieldError("capacity", min + "~" + RacingRoomMatch.MAX_CAPACITY + " 명입니다.")));
        int laps = ranked ? RacingRank.RANKED_LAPS : body.get("laps") instanceof Number n ? n.intValue() : RacingRank.RANKED_LAPS;
        if (laps < 1 || laps > MAX_FRIENDLY_LAPS) throw RacingLeagueException.invalid(List.of(new FieldError("laps", "1~" + MAX_FRIENDLY_LAPS + " 랩입니다.")));
        Object wanted = body.get("mapId");
        String mapId = ranked || !(wanted instanceof String w) || w.isBlank() ? league.pickRankedMap(tier) : w;
        Ref ref = RacingLeagueData.resolve(tier, mapId, LocalDate.now(RacingLeagueService.KST));
        if (ref == null) throw RacingLeagueException.mapNotRecordable();
        Car car = car(tier, body);
        String title = body.get("name") instanceof String s && !s.isBlank() ? s.strip() : me.nickname() + (ranked ? "의 랭크방" : "의 친선방");
        if (title.length() > 30) throw RacingLeagueException.invalid(List.of(new FieldError("name", "30자까지예요.")));
        if (rooms.size() >= MAX_ROOMS) throw RacingLeagueException.roomBusy();
        long now = System.currentTimeMillis();
        RacingRoomMatch r = new RacingRoomMatch(newCode(), title, kind, tier, mapId, ref, laps, capacity, !ranked && Boolean.TRUE.equals(body.get("aiFill")), now);
        r.join(me.playerId(), me.nickname(), car.carId(), car.carKey(), car.stats(), now);
        rooms.put(r.id, r);
        membership.put(me.playerId(), r.id);
        return r.view(me.playerId(), now);
    }

    private String newCode() {
        while (true) {
            StringBuilder b = new StringBuilder();
            for (int i = 0; i < 6; i++) b.append(CODE_CHARS.charAt(random.nextInt(CODE_CHARS.length())));
            String code = b.toString();
            if (rooms.values().stream().noneMatch(r -> r.code.equals(code))) return code;
        }
    }

    public synchronized Map<String, Object> join(PlayerPrincipal me, UUID id, Map<String, Object> body) {
        UUID existing = membership.get(me.playerId());
        if (id.equals(existing)) { Map<String, Object> v = me(me.playerId()); if (v != null) return v; }
        requireFree(me.playerId());
        RacingRoomMatch r = room(id);
        if (r.ranked() && !r.tier.equals(rank.view(me.playerId()).tier()))
            throw RacingLeagueException.room("랭크방은 같은 티어(" + r.tier + ")만 들어갈 수 있어요.");
        Car car = car(r.tier, body);
        long now = System.currentTimeMillis();
        try {
            r.join(me.playerId(), me.nickname(), car.carId(), car.carKey(), car.stats(), now);
        } catch (IllegalArgumentException ex) {
            throw RacingLeagueException.room(ex.getMessage());
        }
        membership.put(me.playerId(), id);
        return r.view(me.playerId(), now);
    }

    public Map<String, Object> joinByCode(PlayerPrincipal me, String code, Map<String, Object> body) {
        String c = code == null ? "" : code.strip().toUpperCase();
        RacingRoomMatch r = rooms.values().stream().filter(x -> x.code.equals(c) && !"finished".equals(x.phase)).findFirst()
                .orElseThrow(RacingLeagueException::roomNotFound);
        return join(me, r.id, body);
    }

    private void requireFree(UUID player) {
        Map<String, Object> current = me(player);
        if (current != null && !"finished".equals(current.get("phase"))) throw RacingLeagueException.room("참가 중인 방으로 먼저 돌아가 주세요.");
        membership.remove(player);
    }

    public synchronized void leave(UUID player, UUID expected) {
        UUID id = expected == null ? membership.get(player) : expected;
        if (id == null || !membership.remove(player, id)) return;
        RacingRoomMatch r = rooms.get(id);
        if (r != null) r.leave(player, System.currentTimeMillis());
        for (Connection c : connections.values())
            if (c.player.equals(player) && c.room == r) { connections.remove(c.socket.getId()); close(c.socket, 1000, "방에서 나갔어요"); }
    }

    // --- WebSocket ----------------------------------------------------------

    public void attach(UUID id, PlayerPrincipal me, WebSocketSession raw) {
        RacingRoomMatch r = room(id);
        RacingRoomMatch.require(id.equals(membership.get(me.playerId())), "먼저 방에 참가해 주세요");
        WebSocketSession socket = new ConcurrentWebSocketSessionDecorator(raw, 2_000, 256 * 1024);
        long now = System.currentTimeMillis();
        synchronized (r) {
            String old = r.member(me.playerId()).socket;
            r.attach(me.playerId(), raw.getId(), now);
            if (old != null) { Connection prev = connections.remove(old); if (prev != null) close(prev.socket, 4009, "다른 창에서 접속했어요"); }
            connections.put(raw.getId(), new Connection(me.playerId(), r, socket));
        }
        send(socket, Map.of("t", "welcome", "room", r.view(me.playerId(), now)));
    }

    public void detach(String socket) {
        Connection c = connections.remove(socket);
        if (c != null) c.room.detach(c.player, socket, System.currentTimeMillis());
    }

    /** pos { slot, seq, p:[x,y,z], q:[x,y,z,w], v:[x,y,z], s } · ready { ready } · start · loaded · leave */
    public void receive(String socket, JsonNode m) {
        Connection c = connections.get(socket);
        if (c == null) return;
        long now = System.currentTimeMillis();
        try {
            switch (m.path("t").asString()) {
                case "pos" -> {
                    Map<String, Object> snap = c.room.position(c.player, m.path("slot").asInt(-1), m.path("seq").asInt(0),
                            nums(m.path("p"), 3), nums(m.path("q"), 4), nums(m.path("v"), 3), num(m.path("s")), now);
                    if (snap != null) send(c.socket, snap);
                }
                case "ready" -> c.room.ready(c.player, m.path("ready").asBoolean(false));
                case "start" -> c.room.start(c.player, now);
                case "loaded" -> c.room.loaded(c.player, now);
                case "leave" -> leave(c.player, c.room.id);
                default -> { }
            }
        } catch (IllegalArgumentException ex) {
            send(c.socket, Map.of("t", "denied", "message", ex.getMessage()));
        }
    }

    static double num(JsonNode v) {
        return v.isNumber() ? v.asDouble() : Double.NaN;
    }

    static double[] nums(JsonNode a, int n) {
        if (!a.isArray() || a.size() != n) return null;
        double[] out = new double[n];
        for (int i = 0; i < n; i++) out[i] = num(a.path(i));
        return out;
    }

    /** 50ms: 경주 중 방은 위치 묶음(20Hz), 방 상태는 바뀌었거나 0.5초마다. */
    @Scheduled(fixedDelay = 50, scheduler = com.ssafy.seoulisland.ops.TickSchedulers.GAME_TICKS)
    public void tick() {
        long started = tickMeter.begin();
        try {
            tickNow();
        } finally {
            tickMeter.end(started);
        }
    }

    private void tickNow() {
        long now = System.currentTimeMillis();
        boolean slow = ticks++ % 10 == 0;
        for (RacingRoomMatch r : rooms.values()) {
            r.tick(now);
            if ("finished".equals(r.phase) && !r.settled) settle(r);
            String phase;
            int version;
            synchronized (r) { phase = r.phase; version = r.rosterVersion; }
            if ("countdown".equals(phase) || "racing".equals(phase)) {
                Map<String, Object> states = Map.of("t", "s", "time", now, "cars", r.states());
                for (Connection c : connections.values()) if (c.room == r) send(c.socket, states);
            }
            Integer last = sentVersion.put(r.id, version);
            if (slow || last == null || last != version)
                for (Connection c : connections.values()) if (c.room == r) send(c.socket, Map.of("t", "room", "room", r.view(c.player, now)));
            synchronized (r) {
                boolean empty = r.players.values().stream().allMatch(p -> p.left);
                if (empty || ("finished".equals(r.phase) && now - r.finishedAt > 60_000) || ("waiting".equals(r.phase) && now - r.created > RacingRoomMatch.WAIT_MS)) {
                    rooms.remove(r.id, r);
                    sentVersion.remove(r.id);
                    for (UUID p : r.players.keySet()) membership.remove(p, r.id);
                    for (Connection c : connections.values()) if (c.room == r) { connections.remove(c.socket.getId()); close(c.socket, 1000, "방이 끝났어요"); }
                }
            }
        }
    }

    // --- 정산 ---------------------------------------------------------------

    /** 끝난 방: 사람마다 결과 한 줄 + 랭크방 RP (한 방 한 사람 한 번 = race_id 유일). */
    void settle(RacingRoomMatch r) {
        List<RacingRoomMatch.Racer> people;
        int field;
        synchronized (r) {
            if (r.settled) return;
            r.settled = true;
            people = r.players.values().stream().filter(p -> p.slot >= 0).toList();
            field = r.grid().size();
        }
        for (RacingRoomMatch.Racer p : people) {
            int place = p.finished ? p.rank : field;
            Map<String, Object> result = new LinkedHashMap<>();
            result.put("key", p.key()); result.put("nickname", p.nickname); result.put("rank", place); result.put("dnf", !p.finished);
            result.put("finishTime", p.finished ? p.finishTime : null); result.put("lapTimes", lapTimes(r, p));
            try {
                RankChange change = tx == null ? null : tx.execute(status -> record(r, p, place, field, result));
                result.put("rankChange", change);
            } catch (DuplicateKeyException e) {
                log.info("racing room result already saved room={} player={}", r.id, p.id);
            } catch (RuntimeException e) {
                log.warn("racing room result failed room={} player={}", r.id, p.id, e);
            }
            synchronized (r) { r.results.put(p.key(), result); r.rosterVersion++; }
        }
    }

    static List<Double> lapTimes(RacingRoomMatch r, RacingRoomMatch.Racer p) {
        List<Double> out = new ArrayList<>();
        int sectors = r.ref.sectors();
        double start = 0;
        for (int i = sectors - 1; i < p.splits.size(); i += sectors) {
            out.add(Math.round((p.splits.get(i) - start) * 1000) / 1000.0);
            start = p.splits.get(i);
        }
        return out;
    }

    static UUID raceId(UUID room, UUID player) {
        return UUID.nameUUIDFromBytes(("racing-room:" + room + ":" + player).getBytes(StandardCharsets.UTF_8));
    }

    private RankChange record(RacingRoomMatch r, RacingRoomMatch.Racer p, int place, int field, Map<String, Object> result) {
        RankChange change = null;
        if (r.ranked()) {
            Profile before = rank.lock(p.id);
            change = rank.record(p.id, RacingRank.apply(before, place, field));
        }
        List<Double> laps = lapTimes(r, p);
        Double best = !p.finished || laps.isEmpty() ? null : laps.stream().min(Double::compare).orElse(null);
        Map<String, Object> response = new LinkedHashMap<>(result);
        response.put("rankChange", change); response.put("roomId", r.id); response.put("tier", r.tier); response.put("mapId", r.mapId);
        Instant now = Instant.now().truncatedTo(ChronoUnit.MICROS);
        db.sql("""
                INSERT INTO racing_results(id, player_id, race_id, idempotency_key, request_hash, tier, car_id, car_key, stats,
                  map_id, laps, ai_count, dnf, finish_rank, finish_time, best_lap_time, lap_times, response_json, created_at, mode, rank_change, room_id)
                VALUES (?, ?, ?, ?, 'room', ?, ?, ?, CAST(? AS jsonb), ?, ?, ?, ?, ?, ?, ?, CAST(? AS jsonb), CAST(? AS jsonb), ?, ?, CAST(? AS jsonb), ?)
                """).params(UUID.randomUUID(), p.id, raceId(r.id, p.id), "room:" + r.id, r.tier, p.carId, p.carKey, json.writeValueAsString(p.stats),
                r.mapId, r.laps, field - 1, !p.finished, place, p.finished ? p.finishTime : null, best, json.writeValueAsString(laps),
                json.writeValueAsString(response), now.atOffset(ZoneOffset.UTC), r.ranked() ? "room_ranked" : "room_friendly",
                change == null ? null : json.writeValueAsString(change), r.id).update();
        return change;
    }

    // ------------------------------------------------------------------------

    void send(WebSocketSession socket, Object value) {
        try {
            if (socket.isOpen()) socket.sendMessage(new TextMessage(json.writeValueAsString(value)));
        } catch (Exception ex) {
            detach(socket.getId());
            close(socket, 1011, "연결이 끊겼어요");
        }
    }

    static void close(WebSocketSession socket, int code, String message) {
        try { socket.close(new CloseStatus(code, message)); } catch (Exception ignored) { }
    }

    /** 이용 정지: 이 회원의 연결을 모두 끊는다 */
    @Override
    public int disconnect(UUID playerId, String reason, String message) {
        int n = 0;
        for (Connection c : List.copyOf(connections.values())) {
            if (c.player().equals(playerId)) {
                connections.remove(c.socket().getId());
                close(c.socket(), 4403, "banned");
                n++;
            }
        }
        return n;
    }
}

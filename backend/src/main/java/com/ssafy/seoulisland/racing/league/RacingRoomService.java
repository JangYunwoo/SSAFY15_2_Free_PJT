package com.ssafy.seoulisland.racing.league;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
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
import org.springframework.web.socket.WebSocketSession;

import com.ssafy.seoulisland.game.room.RoomGame;
import com.ssafy.seoulisland.game.room.RoomHub;
import com.ssafy.seoulisland.game.room.RoomRuntime;
import com.ssafy.seoulisland.game.room.RoomSocketHandler;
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
@com.ssafy.seoulisland.ops.role.ConditionalOnAppRole(com.ssafy.seoulisland.ops.role.AppRole.RACING)
@Service
public class RacingRoomService implements PlayerDisconnector, RoomSocketHandler.Endpoint {
    /** 방 · 소켓 · 보내기 · tick 은 공통 RoomHub (S7). 다시 붙기 20초 = RacingRoomMatch.RECONNECT_MS (완주 못 함 처리는 방 tick 이) */
    static final RoomHub.Spec SPEC = new RoomHub.Spec("racing", 50, RacingRoomService.MAX_ROOMS, java.time.Duration.ofMillis(RacingRoomMatch.RECONNECT_MS), null, false);
    /** 보내기 줄 칸: 위치 묶음 · 방 보기 (둘 다 최신 하나만) */
    static final int SLOT_CARS = 0, SLOT_ROOM = 1;

    /** 스프링: 보내기 실행기 + 지표 (테스트에서 직접 만들면 부른 스레드에서 보내고 기록 안 함) */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void roomRuntime(RoomRuntime runtime) {
        hub.bind(runtime);
    }

    private static final Logger log = LoggerFactory.getLogger(RacingRoomService.class);
    static final int MAX_ROOMS = 40, MAX_ARCADE_LAPS = 10;
    private static final String CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

    /** livery = 내 디자인 색 · 무늬 (외형만, 다른 참가자 화면에 같은 모습으로). 없으면 null = 클래스 기본 색. */
    record Car(String carId, String carKey, Map<String, Integer> stats, Map<String, Object> livery) {
    }

    private static final java.util.Set<String> PATTERNS = java.util.Set.of("stripes", "diagonal", "dots", "checker", "zigzag");

    /** 외형 색 · 무늬 검사: color · accent 0..0xffffff, 무늬 종류 5가지 · scale 0.25~4. 잘못되면 null(기본 색) — 성능과 무관. */
    static Map<String, Object> livery(Object raw) {
        if (!(raw instanceof Map<?, ?> m)) return null;
        Integer color = rgb(m.get("color")), accent = rgb(m.get("accent"));
        if (color == null) return null;
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("color", color);
        if (accent != null) out.put("accent", accent);
        if (m.get("pattern") instanceof Map<?, ?> p && p.get("kind") instanceof String kind && PATTERNS.contains(kind) && rgb(p.get("color")) != null) {
            double scale = p.get("scale") instanceof Number n ? Math.max(0.25, Math.min(4, n.doubleValue())) : 1;
            out.put("pattern", Map.of("kind", kind, "color", rgb(p.get("color")), "scale", scale));
        }
        return out;
    }

    private static Integer rgb(Object v) {
        return v instanceof Number n && n.doubleValue() == Math.floor(n.doubleValue()) && n.longValue() >= 0 && n.longValue() <= 0xffffff ? n.intValue() : null;
    }

    final RoomHub<RacingRoomMatch> hub;
    final Map<UUID, RacingRoomMatch> rooms;
    final Map<UUID, UUID> membership;
    final Map<String, RoomHub.Conn<RacingRoomMatch>> connections;
    private final Map<UUID, Integer> sentVersion = new ConcurrentHashMap<>();
    private final JsonMapper json;
    private final JdbcClient db;
    private final TransactionTemplate tx;
    private final RacingRankService rank;
    private final RacingLeagueService league;
    private final SecureRandom random = new SecureRandom();
    private long ticks;
    /** 이번 tick 이 0.5초마다의 방 보기 tick 인지 */
    private volatile boolean slow;

    public RacingRoomService(JsonMapper json, JdbcClient db, PlatformTransactionManager txManager, RacingRankService rank, RacingLeagueService league) {
        this.json = json;
        this.db = db;
        this.tx = txManager == null ? null : new TransactionTemplate(txManager);
        this.rank = rank;
        this.league = league;
        this.hub = new RoomHub<>(SPEC, new Rules(), json);
        this.rooms = hub.rooms;
        this.membership = hub.membership;
        this.connections = hub.connections;
    }

    RacingRoomMatch room(UUID id) {
        RacingRoomMatch r = hub.room(id);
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
            return p == null || p.left ? null : hub.addressed(r.id, r.view(player, System.currentTimeMillis()));
        }
    }

    /** 차 · 스탯 검사 (티어 차만 · 스탯 5개 20~60 합계 200). 참가할 때 잠긴다. */
    static Car car(String tier, Map<String, Object> body) {
        List<FieldError> errors = new ArrayList<>();
        Object carId = body == null ? null : body.get("carId"), carKey = body == null ? null : body.get("carKey");
        if (!(carId instanceof String id) || !RacingLeagueService.CAR_ID.matcher(id).matches() || !RacingLeagueData.carFitsTier(tier, id))
            errors.add(new FieldError("carId", RacingLeagueData.carPrefix(tier) + "… 티어 차여야 합니다."));
        // 방 판은 모두 같은 물리: 클래스 기본 보조만 (F1 = F1_RAW)
        Object assist = body == null ? null : body.get("assistProfile");
        if (assist != null && !(assist instanceof String a && a.equals(RacingLeagueData.defaultAssist(tier))))
            errors.add(new FieldError("assistProfile", "방에서는 클래스 기본 보조(" + RacingLeagueData.defaultAssist(tier) + ")만 씁니다."));
        if (!(carKey instanceof String key) || !RacingLeagueService.CAR_KEY.matcher(key).matches())
            errors.add(new FieldError("carKey", "default 또는 drawn:<id> 입니다."));
        Map<String, Integer> stats = new LinkedHashMap<>();
        if (body != null && body.get("stats") instanceof Map<?, ?> m)
            for (var e : m.entrySet()) if (e.getValue() instanceof Number n) stats.put(String.valueOf(e.getKey()), n.intValue());
        RacingLeagueService.statErrors(stats, errors);
        if (!errors.isEmpty()) throw RacingLeagueException.invalid(errors);
        // 그린 디자인뿐 아니라 기본 차량의 무작위 도색도 방 안 모든 참가자에게 공유한다.
        Map<String, Object> look = livery(body.get("livery"));
        return new Car((String) carId, (String) carKey, RacingLeagueService.canonicalStats(stats), look);
    }

    /** body: { name?, kind: RANKED|ARCADE, tier?(아케이드), mapId?(아케이드, 없으면 서버), laps?, capacity 2~8, aiFill?(아케이드), carId, carKey, stats } */
    public synchronized Map<String, Object> create(PlayerPrincipal me, Map<String, Object> body) {
        requireFree(me.playerId());
        String kind = body == null ? null : String.valueOf(body.get("kind"));
        if (!"RANKED".equals(kind) && !"ARCADE".equals(kind)) throw RacingLeagueException.invalid(List.of(new FieldError("kind", "RANKED 또는 ARCADE 입니다.")));
        boolean ranked = "RANKED".equals(kind);
        String tier = ranked ? rank.view(me.playerId()).tier() : String.valueOf(body.get("tier"));
        if (RacingLeagueData.tier(tier) == null) throw RacingLeagueException.invalid(List.of(new FieldError("tier", "없는 티어입니다.")));
        int capacity = body.get("capacity") instanceof Number n ? n.intValue() : ranked ? RacingRoomMatch.MAX_CAPACITY : 4;
        int min = ranked ? RacingRoomMatch.MIN_RANKED : 2;
        if (capacity < min || capacity > RacingRoomMatch.MAX_CAPACITY)
            throw RacingLeagueException.invalid(List.of(new FieldError("capacity", min + "~" + RacingRoomMatch.MAX_CAPACITY + " 명입니다.")));
        // 랩 수: 아케이드 · 랭크방 모두 방장이 1~10 (기본 3)
        int laps = body.get("laps") instanceof Number n ? n.intValue() : RacingRank.RANKED_LAPS;
        if (laps < 1 || laps > MAX_ARCADE_LAPS) throw RacingLeagueException.invalid(List.of(new FieldError("laps", "1~" + MAX_ARCADE_LAPS + " 랩입니다.")));
        Object wanted = body.get("mapId");
        // 맵: 방장이 고른 맵(랭크방은 검증된 실제 맵만), 안 고르면 서버가
        boolean picked = wanted instanceof String w && !w.isBlank();
        String mapId = picked ? (String) wanted : league.pickRankedMap(tier);
        if (ranked && picked && !RacingLeagueData.isRealMap(tier, mapId)) throw RacingLeagueException.mapNotRecordable();
        Ref ref = RacingLeagueData.resolve(tier, mapId, LocalDate.now(RacingLeagueService.KST));
        if (ref == null) throw RacingLeagueException.mapNotRecordable();
        Car car = car(tier, body);
        if (!ranked && league != null) league.requireUnlocked(me.playerId(), tier); // 아케이드방 클래스도 레벨 잠금 (랭크방 = 내 랭크 티어)
        if (league != null) league.requireOwnDesign(me.playerId(), car.carKey());
        String title = body.get("name") instanceof String s && !s.isBlank() ? s.strip() : me.nickname() + (ranked ? "의 랭크방" : "의 아케이드방");
        if (title.length() > 30) throw RacingLeagueException.invalid(List.of(new FieldError("name", "30자까지예요.")));
        hub.requireSlot(RacingLeagueException::roomBusy);
        long now = System.currentTimeMillis();
        boolean aiFill = !ranked && Boolean.TRUE.equals(body.get("aiFill"));
        // 빈자리 AI 수: 없으면 정원까지, 있으면 0 ~ 정원-1
        int aiCount = body.get("aiCount") instanceof Number n ? n.intValue() : -1;
        if (aiCount < -1 || aiCount > capacity - 1)
            throw RacingLeagueException.invalid(List.of(new FieldError("aiCount", "0~" + (capacity - 1) + " 대입니다.")));
        RacingRoomMatch r = new RacingRoomMatch(newCode(), title, kind, tier, mapId, ref, laps, capacity, aiFill, aiCount, now);
        // 빈자리에 앉을 에이전트를 방이 열려 있는 동안 묶어 둔다 (출발은 소켓에서라 DB 를 안 부르게 미리)
        if (aiFill && agentDrivers != null)
            r.agentPool.addAll(agentDrivers.assign(me.playerId(), aiCount < 0 ? capacity - 1 : aiCount,
                    Duration.ofMillis(RacingRoomMatch.WAIT_MS).plus(AGENT_RACE_HOLD)));
        r.join(me.playerId(), me.nickname(), car.carId(), car.carKey(), car.stats(), now).livery = car.livery();
        hub.opened(r, me.playerId());
        return hub.addressed(r.id, r.view(me.playerId(), now));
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
        hub.requireOpen();
        requireFree(me.playerId());
        RacingRoomMatch r = room(id);
        if (r.ranked() && !r.tier.equals(rank.view(me.playerId()).tier()))
            throw RacingLeagueException.room("랭크방은 같은 티어(" + r.tier + ")만 들어갈 수 있어요.");
        Car car = car(r.tier, body);
        if (!r.ranked() && league != null) league.requireUnlocked(me.playerId(), r.tier);
        if (league != null) league.requireOwnDesign(me.playerId(), car.carKey());
        long now = System.currentTimeMillis();
        try {
            r.join(me.playerId(), me.nickname(), car.carId(), car.carKey(), car.stats(), now).livery = car.livery();
        } catch (IllegalArgumentException ex) {
            throw RacingLeagueException.room(ex.getMessage());
        }
        hub.joined(me.playerId(), id);
        return hub.addressed(r.id, r.view(me.playerId(), now));
    }

    /** Presentation-only named AI seat. It is never added to room membership and cannot receive human rewards. */
    public synchronized Map<String,Object> joinScriptedCompanion(UUID owner,UUID agent,String name){
        UUID roomId=membership.get(owner);if(roomId==null)throw RacingLeagueException.room("레이싱 대기실에 먼저 들어가 주세요.");
        RacingRoomMatch r=room(roomId);long now=System.currentTimeMillis();
        synchronized(r){
            if(r.ranked())throw RacingLeagueException.room("나현은 아케이드 방에서만 함께 달릴 수 있어요.");
            RacingRoomMatch.require("waiting".equals(r.phase),"출발 전 대기실에서만 나현을 부를 수 있어요");
            if(membership.containsKey(agent) && !roomId.equals(membership.get(agent)))throw RacingLeagueException.room("나현은 다른 레이싱 방에 있어요.");
            r.joinScriptedAgent(agent,name,now);
        }
        return hub.addressed(r.id,r.view(owner,now));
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
        hub.leave(player, id, "방에서 나갔어요");
    }

    // --- WebSocket ----------------------------------------------------------

    @Override
    public void attach(UUID id, PlayerPrincipal me, WebSocketSession raw) {
        RacingRoomMatch r = room(id);
        RacingRoomMatch.require(id.equals(membership.get(me.playerId())), "먼저 방에 참가해 주세요");
        hub.attach(r, me.playerId(), raw);
    }

    @Override
    public void detach(String socket) {
        hub.detach(socket);
    }

    @Override
    public void receive(String socket, JsonNode m) {
        hub.receive(socket, m);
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
        slow = ticks++ % 10 == 0;
        hub.tick();
    }

    /** 레이싱 규칙: 화면이 위치를 보내면 RacingRoomMatch 가 검사(받지 않은 위치 → snap) */
    final class Rules implements RoomGame<RacingRoomMatch> {
        @Override public UUID id(RacingRoomMatch r) { return r.id; }
        @Override public boolean member(RacingRoomMatch r, UUID player) { RacingRoomMatch.Racer p = r.players.get(player); return p != null && !p.left; }
        @Override public Collection<UUID> players(RacingRoomMatch r) { return r.players.keySet(); }
        @Override public String attach(RacingRoomMatch r, UUID player, String session, long now) {
            String old = r.member(player).socket;
            r.attach(player, session, now);
            return old;
        }
        @Override public void detach(RacingRoomMatch r, UUID player, String session, long now) { r.detach(player, session, now); }
        @Override public void leave(RacingRoomMatch r, UUID player, long now) { r.leave(player, now); }
        /** 다시 붙기 시간이 지나면 완주 못 함 — RacingRoomMatch.tick 이 한다 */
        @Override public void expired(RacingRoomMatch r, UUID player, long now) { }
        @Override public Object welcome(RacingRoomMatch r, UUID player, long now) { return Map.of("t", "welcome", "room", r.view(player, now)); }

        /** pos · ready · car(대기실 차량 변경) · map · start · loaded · leave */
        @Override public void onInput(RoomHub.Conn<RacingRoomMatch> c, JsonNode m, long now) {
            switch (m.path("t").asString()) {
                case "pos" -> {
                    Map<String, Object> snap = c.room.position(c.player, m.path("slot").asInt(-1), m.path("seq").asInt(0),
                            nums(m.path("p"), 3), nums(m.path("q"), 4), nums(m.path("v"), 3), num(m.path("s")), now);
                    if (snap != null) hub.event(c, snap);
                }
                case "ready" -> c.room.ready(c.player, m.path("ready").asBoolean(false));
                case "car" -> {
                    @SuppressWarnings("unchecked")
                    Map<String, Object> body = json.convertValue(m, Map.class);
                    Car selected = car(c.room.tier, body);
                    c.room.setCar(c.player, selected.carId(), selected.carKey(), selected.stats(), selected.livery());
                }
                case "arcade" -> {
                    RacingRoomMatch.require("ARCADE".equals(c.room.kind) && "racing".equals(c.room.phase), "아케이드 경주 중에만 아이템을 쓸 수 있어요");
                    String action = m.path("action").asString("");
                    RacingRoomMatch.require(Set.of("booster", "shield", "spike", "missile", "mortar", "repair").contains(action), "없는 아이템이에요");
                    int slot = m.path("slot").asInt(-1);
                    RacingRoomMatch.Racer owner = c.room.grid().stream().filter(p -> p.slot == slot).findFirst().orElse(null);
                    boolean mine = owner != null && (c.player.equals(owner.id) || (owner.bot && c.player.equals(c.room.host)));
                    RacingRoomMatch.require(mine, "내 차 아이템만 쓸 수 있어요");
                    var event = hub.text(Map.of("t", "arcade", "slot", slot, "action", action));
                    for (var peer : hub.conns(c.room)) if (peer != c) hub.event(peer, event);
                }
                case "map" -> {
                    // 방장 맵 바꾸기 (대기 중): 랭크방은 검증된 실제 맵만, 아케이드방은 기록 가능한 맵
                    String id = m.path("mapId").asString("");
                    Ref ref = RacingLeagueData.resolve(c.room.tier, id, LocalDate.now(RacingLeagueService.KST));
                    if (ref == null || (c.room.ranked() && !RacingLeagueData.isRealMap(c.room.tier, id))) throw new IllegalArgumentException("이 방에서 고를 수 없는 맵이에요"); // 허브가 그 소켓에 denied 로
                    c.room.setMap(c.player, id, ref);
                }
                case "start" -> c.room.start(c.player, now);
                case "loaded" -> c.room.loaded(c.player, now);
                case "leave" -> RacingRoomService.this.leave(c.player, c.room.id);
                default -> { }
            }
        }

        @Override public void tick(RacingRoomMatch r, long now) { r.tick(now); }
        @Override public boolean resultPending(RacingRoomMatch r) { return "finished".equals(r.phase) && !r.settled; }
        @Override public void result(RacingRoomMatch r) { if ("finished".equals(r.phase) && !r.settled) settle(r); }
        @Override public Object snapshot(RacingRoomMatch r, UUID player, long now) { return Map.of("t", "room", "room", r.view(player, now)); }

        /** 경주 중엔 위치 묶음(모두 같은 것이라 JSON 한 번), 방 보기는 바뀌었거나 0.5초마다 */
        @Override public void publish(RoomHub<RacingRoomMatch> h, RacingRoomMatch r, long now) {
            String phase;
            int version;
            synchronized (r) { phase = r.phase; version = r.rosterVersion; }
            var conns = h.conns(r);
            if ("countdown".equals(phase) || "racing".equals(phase)) {
                var states = h.text(Map.of("t", "s", "time", now, "cars", r.states()));
                for (var c : conns) h.state(c, SLOT_CARS, states);
            }
            Integer last = sentVersion.put(r.id, version);
            if (slow || last == null || last != version)
                for (var c : conns) h.state(c, SLOT_ROOM, snapshot(r, c.player, now));
        }

        @Override public String closeReason(RacingRoomMatch r, long now) {
            boolean empty = r.players.values().stream().allMatch(p -> p.left);
            return empty || ("finished".equals(r.phase) && now - r.finishedAt > 60_000) || ("waiting".equals(r.phase) && now - r.created > RacingRoomMatch.WAIT_MS) ? "방이 끝났어요" : null;
        }

        @Override public void closed(RacingRoomMatch r) { sentVersion.remove(r.id); }
    }

    // --- 정산 ---------------------------------------------------------------

    /** 끝난 방: 사람마다 결과 한 줄 + 랭크방 RP (한 방 한 사람 한 번 = race_id 유일). 에이전트 AI 는 에이전트 결과 · 경험치 (RP 없음). */
    void settle(RacingRoomMatch r) {
        List<RacingRoomMatch.Racer> people;
        List<RacingRoomMatch.Racer> agents;
        int field;
        synchronized (r) {
            if (r.settled) return;
            r.settled = true;
            people = r.players.values().stream().filter(p -> p.slot >= 0 && !p.bot).toList();
            agents = r.ai.stream().filter(b -> b.id != null).toList();
            field = r.grid().size();
        }
        settleAgents(r, agents, field);
        for (RacingRoomMatch.Racer p : people) {
            int place = p.finished ? p.rank : field;
            Map<String, Object> result = new LinkedHashMap<>();
            result.put("key", p.key()); result.put("nickname", p.nickname); result.put("rank", place); result.put("dnf", !p.finished);
            result.put("finishTime", p.finished ? p.finishTime : null); result.put("lapTimes", lapTimes(r, p));
            try {
                Map<String, Object> saved = tx == null ? null : tx.execute(status -> record(r, p, place, field, result));
                if (saved != null) { result.put("rankChange", saved.get("rankChange")); result.put("xp", saved.get("xp")); }
            } catch (DuplicateKeyException e) {
                log.info("racing room result already saved room={} player={}", r.id, p.id);
            } catch (RuntimeException e) {
                log.warn("racing room result failed room={} player={}", r.id, p.id, e);
            }
            synchronized (r) { r.results.put(p.key(), result); r.rosterVersion++; }
        }
    }

    private void settleAgents(RacingRoomMatch r, List<RacingRoomMatch.Racer> agents, int field) {
        if (agentDrivers == null) return;
        for (RacingRoomMatch.Racer b : agents) {
            int place = b.finished ? b.rank : field;
            try {
                if (tx != null && agentResults != null)
                    tx.execute(status -> agentResults.record(new RacingAgentResults.Entry(b.id, raceId(r.id, b.id), RacingAgentResults.ROOM, r.tier, r.mapId,
                            r.laps, place, field, b.finished, b.finished ? BigDecimal.valueOf(b.finishTime) : null, false)));
            } catch (RuntimeException e) {
                log.warn("racing room agent result failed room={} agent={}", r.id, b.id, e);
            }
        }
        List<UUID> pool;
        synchronized (r) { pool = r.agentPool.stream().map(RacingAgentDrivers.AgentDriver::id).toList(); }
        try {
            agentDrivers.release(pool, agentDrivers.raceCooldown());
        } catch (RuntimeException e) {
            log.warn("racing room agent release failed room={}", r.id, e);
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

    /** 레이싱 경험치 (방 결과와 같은 트랜잭션). */
    private RacingXpService xp;

    /** 13번 10장 #9: 판 끝 차 마모 (플래그 VEHICLE_WEAR_ENABLED 기본 꺼짐, 결과 행을 쓰는 같은 트랜잭션에서) */
    private com.ssafy.seoulisland.vehicle.VehicleWear wear;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void vehicleWear(com.ssafy.seoulisland.vehicle.VehicleWear wear) {
        this.wear = wear;
    }

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void xpService(RacingXpService xp) {
        this.xp = xp;
    }

    /** 빈자리 AI 에 앉는 에이전트 · 그 결과 (없으면 이름만 있는 AI) */
    private RacingAgentDrivers agentDrivers;
    private RacingAgentResults agentResults;
    /** 방이 출발한 뒤 경주 · 정산까지 에이전트를 묶어 두는 여유 */
    static final Duration AGENT_RACE_HOLD = Duration.ofMinutes(40);

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void agents(RacingAgentDrivers agentDrivers, RacingAgentResults agentResults) {
        this.agentDrivers = agentDrivers;
        this.agentResults = agentResults;
    }

    private Map<String, Object> record(RacingRoomMatch r, RacingRoomMatch.Racer p, int place, int field, Map<String, Object> result) {
        RankChange change = null;
        RacingXpService.XpChange gained = xp == null ? null : xp.award(p.id, place, p.finished, raceId(r.id, p.id), p.finished ? p.finishTime : null);
        if (r.ranked()) {
            Profile before = rank.lock(p.id);
            change = rank.record(p.id, RacingRank.apply(before, place, field));
        }
        List<Double> laps = lapTimes(r, p);
        Double best = !p.finished || laps.isEmpty() ? null : laps.stream().min(Double::compare).orElse(null);
        Map<String, Object> response = new LinkedHashMap<>(result);
        response.put("rankChange", change); response.put("roomId", r.id); response.put("tier", r.tier); response.put("mapId", r.mapId); response.put("xp", gained);
        Instant now = Instant.now().truncatedTo(ChronoUnit.MICROS);
        db.sql("""
                INSERT INTO racing_results(id, player_id, race_id, idempotency_key, request_hash, tier, car_id, car_key, stats,
                  map_id, laps, ai_count, dnf, finish_rank, finish_time, best_lap_time, lap_times, response_json, created_at, mode, rank_change, room_id, xp_points)
                VALUES (?, ?, ?, ?, 'room', ?, ?, ?, CAST(? AS jsonb), ?, ?, ?, ?, ?, ?, ?, CAST(? AS jsonb), CAST(? AS jsonb), ?, ?, CAST(? AS jsonb), ?, ?)
                """).params(UUID.randomUUID(), p.id, raceId(r.id, p.id), "room:" + r.id, r.tier, p.carId, p.carKey, json.writeValueAsString(p.stats),
                r.mapId, r.laps, field - 1, !p.finished, place, p.finished ? p.finishTime : null, best, json.writeValueAsString(laps),
                json.writeValueAsString(response), now.atOffset(ZoneOffset.UTC), r.ranked() ? "room_ranked" : "room_arcade",
                change == null ? null : json.writeValueAsString(change), r.id, gained == null ? null : gained.points()).update();
        if (wear != null && p.finished) wear.raceFinished(p.id, "racing-room:" + r.id);
        return response;
    }

    // ------------------------------------------------------------------------

    /** 이용 정지: 이 회원의 연결을 모두 끊는다 */
    @Override
    public int disconnect(UUID playerId, String reason, String message) {
        return hub.disconnect(playerId);
    }
}

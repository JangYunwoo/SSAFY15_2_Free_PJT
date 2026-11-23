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
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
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
import com.ssafy.seoulisland.agent.AgentConversation;
import com.ssafy.seoulisland.agent.AgentInteractions;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.identity.PlayerDisconnector;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.racing.league.RacingLeagueData.Ref;
import com.ssafy.seoulisland.storage.ObjectStorage;
import com.ssafy.seoulisland.storage.StorageProperties;
import com.ssafy.seoulisland.vehicle.VehicleAppearance;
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
    record Car(String carId, String carKey, Map<String, Integer> stats, Map<String, Object> livery, boolean hideDriver) {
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
    private final ObjectStorage storage;
    private final StorageProperties storageProperties;
    private final SecureRandom random = new SecureRandom();
    private long ticks;
    /** 이번 tick 이 0.5초마다의 방 보기 tick 인지 */
    private volatile boolean slow;

    public RacingRoomService(JsonMapper json, JdbcClient db, PlatformTransactionManager txManager, RacingRankService rank, RacingLeagueService league,
            ObjectStorage storage, StorageProperties storageProperties) {
        this.json = json;
        this.db = db;
        this.tx = txManager == null ? null : new TransactionTemplate(txManager);
        this.rank = rank;
        this.league = league;
        this.storage = storage;
        this.storageProperties = storageProperties;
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
            errors.add(new FieldError("carKey", "default, drawn:<id> 또는 asset:<id> 입니다."));
        Map<String, Integer> stats = new LinkedHashMap<>();
        if (body != null && body.get("stats") instanceof Map<?, ?> m)
            for (var e : m.entrySet()) if (e.getValue() instanceof Number n) stats.put(String.valueOf(e.getKey()), n.intValue());
        RacingLeagueService.statErrors(stats, errors);
        if (!errors.isEmpty()) throw RacingLeagueException.invalid(errors);
        // 그린 디자인뿐 아니라 기본 차량의 무작위 도색도 방 안 모든 참가자에게 공유한다.
        Map<String, Object> look = livery(body.get("livery"));
        return new Car((String) carId, (String) carKey, RacingLeagueService.canonicalStats(stats), look, Boolean.TRUE.equals(body.get("hideDriver")));
    }

    /** body: { name?, kind: RANKED|ARCADE, tier?(아케이드), mapId?(아케이드, 없으면 서버), laps?, capacity 2~8, aiFill?(아케이드), carId, carKey, stats } */
    public synchronized Map<String, Object> create(PlayerPrincipal me, Map<String, Object> body) {
        requireFree(me.playerId());
        String kind = body == null ? null : String.valueOf(body.get("kind"));
        if (!"RANKED".equals(kind) && !"ARCADE".equals(kind)) throw RacingLeagueException.invalid(List.of(new FieldError("kind", "RANKED 또는 ARCADE 입니다.")));
        boolean ranked = "RANKED".equals(kind);
        // 랭크방 = 내 랭크 티어. 시연(app.racing.demo-unlock)에는 방장이 고른 클래스로도 연다 (그 클래스가 아닌 사람은 RP 그대로)
        Object wantedTier = body.get("tier");
        String tier = ranked && !(rank.demoUnlock() && wantedTier instanceof String t && RacingLeagueData.tier(t) != null)
                ? rank.view(me.playerId()).tier() : String.valueOf(wantedTier);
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
        AgentInteractions.FollowingAgent companion=interactions==null||ranked?null:interactions.following(me.playerId());
        boolean aiFill = !ranked && (Boolean.TRUE.equals(body.get("aiFill")) || companion!=null);
        // 빈자리 AI 수: 없으면 정원까지, 있으면 0 ~ 정원-1
        int aiCount = body.get("aiCount") instanceof Number n ? n.intValue() : -1;
        if (aiCount < -1 || aiCount > capacity - 1)
            throw RacingLeagueException.invalid(List.of(new FieldError("aiCount", "0~" + (capacity - 1) + " 대입니다.")));
        RacingRoomMatch r = new RacingRoomMatch(newCode(), title, kind, tier, mapId, ref, laps, capacity, aiFill, aiCount, now);
        r.companionId=companion==null?null:companion.id();
        // 빈자리에 앉을 에이전트를 방이 열려 있는 동안 묶어 둔다 (출발은 소켓에서라 DB 를 안 부르게 미리)
        if (aiFill && agentDrivers != null)
            r.agentPool.addAll(agentDrivers.assignPreferred(me.playerId(), companion==null?null:companion.id(), Math.max(companion==null?0:1, aiCount < 0 ? capacity - 1 : aiCount),
                    Duration.ofMillis(RacingRoomMatch.WAIT_MS).plus(AGENT_RACE_HOLD)));
        seat(r.join(me.playerId(), me.nickname(), car.carId(), car.carKey(), car.stats(), now), car, me.playerId());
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
        if (r.ranked() && !rank.demoUnlock() && !r.tier.equals(rank.view(me.playerId()).tier()))
            throw RacingLeagueException.room("랭크방은 같은 티어(" + r.tier + ")만 들어갈 수 있어요.");
        Car car = car(r.tier, body);
        if (!r.ranked() && league != null) league.requireUnlocked(me.playerId(), r.tier);
        if (league != null) league.requireOwnDesign(me.playerId(), car.carKey());
        long now = System.currentTimeMillis();
        try {
            seat(r.join(me.playerId(), me.nickname(), car.carId(), car.carKey(), car.stats(), now), car, me.playerId());
        } catch (IllegalArgumentException ex) {
            throw RacingLeagueException.room(ex.getMessage());
        }
        hub.joined(me.playerId(), id);
        return hub.addressed(r.id, r.view(me.playerId(), now));
    }

    /** Presentation-only named AI seat (아케이드 · 랭크). It is never added to room membership and cannot receive human rewards. */
    public synchronized Map<String,Object> joinScriptedCompanion(UUID owner,UUID agent,String name){
        UUID roomId=membership.get(owner);if(roomId==null)throw RacingLeagueException.room("레이싱 대기실에 먼저 들어가 주세요.");
        RacingRoomMatch r=room(roomId);long now=System.currentTimeMillis();
        synchronized(r){
            // 2026-11-22 시연: 랭크방도 (서버 선수는 RP · 기록 없이 출발 인원 · 순위에만 셈, settle 은 bot 을 뺌)
            RacingRoomMatch.require("waiting".equals(r.phase),"출발 전 대기실에서만 "+name+"을(를) 부를 수 있어요");
            if(membership.containsKey(agent) && !roomId.equals(membership.get(agent)))throw RacingLeagueException.room(name+"은(는) 다른 레이싱 방에 있어요.");
            r.joinScriptedAgent(agent,name,now).look=botLook(agent);
        }
        return hub.addressed(r.id,r.view(owner,now));
    }

    public Map<String, Object> joinByCode(PlayerPrincipal me, String code, Map<String, Object> body) {
        String c = code == null ? "" : code.strip().toUpperCase();
        RacingRoomMatch r = rooms.values().stream().filter(x -> x.code.equals(c) && !"finished".equals(x.phase)).findFirst()
                .orElseThrow(RacingLeagueException::roomNotFound);
        return join(me, r.id, body);
    }

    // --- 대기실 AI 주민 부르기 (63빌딩 "AI 주민 고르기"와 같은 화면) ----------------

    private RacingRoomMatch hosted(UUID me, UUID id) {
        RacingRoomMatch r = room(id);
        synchronized (r) {
            if (!me.equals(r.host) || !id.equals(membership.get(me))) throw RacingLeagueException.room("내가 만든 대기실에서 불러 주세요.");
            if (!"waiting".equals(r.phase)) throw RacingLeagueException.room("출발 전 대기실에서만 부를 수 있어요.");
        }
        return r;
    }

    private int freeSeats(RacingRoomMatch r) {
        synchronized (r) { return r.capacity - r.racers().size() - r.invited.size(); }
    }

    /** AI 주민 후보: 나와 가까운 순 (섬에 없으면 뒤로). available / busy / invited 와 이유. */
    public List<Map<String, Object>> agents(UUID me, UUID id) {
        RacingRoomMatch r = hosted(me, id);
        List<Map<String, Object>> pinned = new ArrayList<>();
        Set<UUID> cast = new HashSet<>();
        if (presenter(me)) {
            // 시연: 나현 · 현민 · 종빈을 맨 위에 (고르면 서버가 대신 달리는 선수로 바로 들어옴 · 기록 · 보상 없음)
            for (var m : com.ssafy.seoulisland.demo.DemoCast.members(db)) {
                boolean joined;
                synchronized (r) { var p = r.players.get(m.id()); joined = p != null && !p.left; }
                pinned.add(com.ssafy.seoulisland.demo.DemoCast.pinnedRow(m, joined));
                cast.add(m.id());
            }
        }
        if (agentDrivers == null) return pinned;
        Set<UUID> elsewhere = new HashSet<>();
        for (RacingRoomMatch other : rooms.values()) if (other != r) synchronized (other) {
            if (!"finished".equals(other.phase)) other.agentPool.forEach(a -> elsewhere.add(a.id()));
        }
        Set<UUID> invited;
        synchronized (r) { invited = Set.copyOf(r.invited); }
        Map<UUID, Island.ConversationResident> here = new HashMap<>();
        if (island != null) for (Island.ConversationResident c : island.conversationResidents()) here.put(c.playerId(), c);
        Island.ConversationResident host = here.get(me);
        List<Map<String, Object>> out = new ArrayList<>();
        for (RacingAgentDrivers.Roster a : agentDrivers.roster(me)) {
            if (cast.contains(a.id())) continue; // 맨 위 고정 줄에 이미 있음
            Island.ConversationResident at = here.get(a.id());
            Double distance = host == null || at == null ? null : (double) Math.round(Math.hypot(at.x() - host.x(), at.z() - host.z()));
            String state = "available", reason = null;
            if (invited.contains(a.id())) { state = "invited"; reason = "이미 부른 주민이에요"; }
            else if (elsewhere.contains(a.id()) || a.busy()) { state = "busy"; reason = "다른 경기에 가는 중이에요"; }
            else if (conversation != null && conversation.talkingWith(a.id(), me) != null) { state = "busy"; reason = "다른 사람과 이야기하는 중이에요"; }
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("playerId", a.id()); row.put("name", a.name()); row.put("distance", distance);
            row.put("state", state); row.put("reason", reason);
            row.put("withMe", conversation != null && a.id().equals(conversation.partnerOf(me)));
            out.add(row);
        }
        out.sort(Comparator.comparing((Map<String, Object> m) -> m.get("distance") == null ? Double.MAX_VALUE : (Double) m.get("distance"))
                .thenComparing(m -> String.valueOf(m.get("name"))));
        if (pinned.isEmpty()) return out;
        List<Map<String, Object>> all = new ArrayList<>(pinned);
        all.addAll(out);
        return all;
    }

    /** 방장이 고른 AI 주민을 빈자리에 앉힌다 (랭크방 포함 · 출발 인원에 셈). body: { agents: [playerId…] } */
    public synchronized Map<String, Object> inviteAgents(UUID me, UUID id, Map<String, Object> body) {
        RacingRoomMatch r = hosted(me, id);
        List<UUID> wanted = new ArrayList<>();
        if (body != null && body.get("agents") instanceof List<?> list)
            for (Object o : list) { try { UUID u = UUID.fromString(String.valueOf(o)); if (!wanted.contains(u)) wanted.add(u); } catch (IllegalArgumentException ignored) { /* 잘못된 id 는 뺌 */ } }
        if (wanted.isEmpty()) throw RacingLeagueException.room("부를 AI 주민을 골라 주세요.");
        if (presenter(me)) {
            // 시연 고정 3인: 서버가 대신 달리는 선수로 바로 앉힌다 (빈자리에 셈 · 기록 · 보상 없음). 나머지는 아래 원래 초대로
            var cast = com.ssafy.seoulisland.demo.DemoCast.members(db);
            List<com.ssafy.seoulisland.demo.DemoCast.Member> chosen = cast.stream().filter(m -> wanted.contains(m.id())).toList();
            if (!chosen.isEmpty()) {
                if (chosen.size() > freeSeats(r)) throw RacingLeagueException.room("빈자리가 " + freeSeats(r) + "개예요.");
                long now = System.currentTimeMillis();
                synchronized (r) {
                    // 2026-11-22: 랭크방도 시연 주민을 앉힘 (RP · 기록 없음, settle 이 bot 을 뺌)
                    for (var m : chosen) {
                        if (membership.containsKey(m.id()) && !id.equals(membership.get(m.id()))) throw RacingLeagueException.room(m.name() + ": 다른 레이싱 방에 있어요");
                        r.joinScriptedAgent(m.id(), m.name(), now).look = botLook(m.id());
                    }
                }
                chosen.forEach(m -> wanted.remove(m.id()));
                if (wanted.isEmpty()) synchronized (r) { return hub.addressed(r.id, r.view(me, System.currentTimeMillis())); }
            }
        }
        if (agentDrivers == null) throw RacingLeagueException.room("지금은 AI 주민을 부를 수 없어요.");
        if (wanted.size() > freeSeats(r)) throw RacingLeagueException.room("빈자리가 " + freeSeats(r) + "개예요.");
        Map<UUID, Map<String, Object>> rows = new HashMap<>();
        for (Map<String, Object> row : agents(me, id)) rows.put((UUID) row.get("playerId"), row);
        List<RacingAgentDrivers.AgentDriver> held = new ArrayList<>();
        Duration ttl = Duration.ofMillis(RacingRoomMatch.WAIT_MS).plus(AGENT_RACE_HOLD);
        for (UUID agent : wanted) {
            Map<String, Object> row = rows.get(agent);
            if (row == null) throw RacingLeagueException.room("AI 주민을 찾지 못했어요.");
            if (!"available".equals(row.get("state"))) throw RacingLeagueException.room(row.get("name") + ": " + row.get("reason"));
            RacingAgentDrivers.AgentDriver d = agentDrivers.assignChosen(me, agent, String.valueOf(row.get("name")), ttl);
            if (d == null) {
                agentDrivers.release(held.stream().map(RacingAgentDrivers.AgentDriver::id).toList(), Duration.ZERO);
                throw RacingLeagueException.room(row.get("name") + ": 다른 경기에 가는 중이에요");
            }
            held.add(d);
        }
        long now = System.currentTimeMillis();
        synchronized (r) {
            for (RacingAgentDrivers.AgentDriver d : held) {
                r.agentPool.removeIf(a -> a.id().equals(d.id()));
                r.agentPool.add(r.invited.size(), d);
                r.invited.add(d.id());
            }
            r.rosterVersion++;
            return hub.addressed(r.id, r.view(me, now));
        }
    }

    /** 사람 참가자 자리: 색 · 무늬 · 얼굴 숨기기 + 운전석에 앉을 섬 캐릭터 외형. */
    private void seat(RacingRoomMatch.Racer r, Car car, UUID player) {
        r.livery = car.livery();
        r.hideDriver = car.hideDriver();
        if (r.look == null) r.look = lookOf(player);
    }

    /** 서버 선수(시연 주민 · 동행 주민) 외형: 시연 주민은 정해 둔 옷 (DemoCast.look), 아니면 그 플레이어 외형. */
    private Object botLook(UUID id) {
        try {
            var cast = com.ssafy.seoulisland.demo.DemoCast.find(com.ssafy.seoulisland.demo.DemoCast.members(db), id);
            if (cast.isPresent()) {
                Object look = com.ssafy.seoulisland.demo.DemoCast.look(db, customization, cast.get());
                if (look != null) return look;
            }
        } catch (RuntimeException ignored) { /* 아래로 */ }
        return lookOf(id);
    }

    private Object lookOf(UUID player) {
        if (customization == null || player == null) return null;
        try { return customization.lookOf(player); } catch (RuntimeException e) { return null; }
    }

    /**
     * 같은 방 참가자의 그린 차 몸통 { id, revision, mesh, look } (다른 참가자 화면에 그 차를 그릴 때).
     * 나도 그 방에 있어야 하고, 그 사람이 지금 고른 차(carKey drawn:&lt;id&gt;)이며 그 사람 것일 때만. 이름 · 원본 그림은 보내지 않는다.
     */
    public Map<String, Object> drawnBody(UUID me, UUID roomId, UUID playerId) {
        if (!roomId.equals(membership.get(me))) throw RacingLeagueException.room("먼저 방에 참가해 주세요.");
        RacingRoomMatch r = room(roomId);
        String key;
        synchronized (r) {
            RacingRoomMatch.Racer p = r.players.get(playerId);
            key = p == null || p.left ? null : p.carKey;
        }
        if (key == null || !key.startsWith("drawn:")) throw RacingLeagueException.room("그린 차가 아니에요.");
        UUID drawn;
        try { drawn = UUID.fromString(key.substring("drawn:".length())); } catch (IllegalArgumentException e) { throw RacingLeagueException.room("그린 차가 아니에요."); }
        return db.sql("""
                SELECT d.id, d.revision, d.mesh_json::text AS mesh, d.look_json::text AS look FROM drawn_vehicles d
                WHERE d.id = ? AND d.owner_player_id = ? AND d.deleted_at IS NULL AND d.hidden_at IS NULL
                """).params(drawn, playerId).query((rs, i) -> {
                    Map<String, Object> v = new LinkedHashMap<>();
                    v.put("id", rs.getObject("id", UUID.class));
                    v.put("revision", rs.getLong("revision"));
                    v.put("mesh", json.readTree(rs.getString("mesh")));
                    v.put("look", rs.getString("look") == null ? null : json.readTree(rs.getString("look")));
                    return v;
                }).optional().orElseThrow(() -> RacingLeagueException.room("그린 차를 찾지 못했어요."));
    }

    /** Selected GLB body for a fellow racer only; return a short-lived URL, not the raw key. */
    public Map<String, Object> assetBody(UUID me, UUID roomId, UUID playerId) {
        if (!roomId.equals(membership.get(me))) throw RacingLeagueException.room("먼저 방에 참가해 주세요.");
        RacingRoomMatch r = room(roomId);
        String key;
        synchronized (r) {
            RacingRoomMatch.Racer p = r.players.get(playerId);
            key = p == null || p.left ? null : p.carKey;
        }
        if (key == null || !key.startsWith("asset:")) throw RacingLeagueException.room("AI 제작 차량이 아니에요.");
        UUID assetId;
        try { assetId = UUID.fromString(key.substring("asset:".length())); }
        catch (IllegalArgumentException e) { throw RacingLeagueException.room("AI 제작 차량이 아니에요."); }
        String[] asset = db.sql("""
                SELECT uf.storage_key, vi.appearance_config_json::text AS appearance
                FROM owned_assets oa
                JOIN vehicle_instances vi ON vi.owned_asset_id = oa.id
                JOIN asset_files af ON af.asset_id = oa.id AND af.file_role = 'GLB'
                JOIN uploaded_files uf ON uf.id = af.uploaded_file_id
                LEFT JOIN generated_assets ga ON ga.owned_asset_id = oa.id
                WHERE oa.id = ? AND oa.owner_player_id = ? AND oa.asset_type = 'VEHICLE'
                  AND oa.lifecycle_status = 'ACTIVE' AND vi.appearance_kind = 'GLB'
                  AND (ga.owned_asset_id IS NULL OR ga.disabled_at IS NULL)
                """).params(assetId, playerId).query((rs, i) -> new String[] {
                    rs.getString("storage_key"), rs.getString("appearance")
                }).optional().orElseThrow(() -> RacingLeagueException.room("AI 제작 차량을 찾지 못했어요."));
        Map<String, Object> view = new LinkedHashMap<>();
        view.put("id", assetId);
        view.put("glbUrl", storage.presignDownload(asset[0], storageProperties.previewUrlTtl()).toString());
        view.put("appearance", VehicleAppearance.read(asset[1], json).view());
        return view;
    }

    private com.ssafy.seoulisland.mvp.CustomizationService customization;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void customization(com.ssafy.seoulisland.mvp.CustomizationService customization) { this.customization = customization; }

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
                    if (league != null) league.requireOwnDesign(c.player, selected.carKey());
                    c.room.setCar(c.player, selected.carId(), selected.carKey(), selected.stats(), selected.livery(), selected.hideDriver());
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

        @Override public void closed(RacingRoomMatch r) {
            sentVersion.remove(r.id);
            // 출발 못 하고 닫힌 방: 부른 · 잡아 둔 AI 주민을 바로 풀어 준다 (안 그러면 "다른 경기에 가는 중" 으로 10분 넘게 묶임). 끝난 방은 settle 이 풂
            if (agentDrivers == null) return;
            List<UUID> pool;
            synchronized (r) { pool = r.settled ? List.of() : r.agentPool.stream().map(RacingAgentDrivers.AgentDriver::id).toList(); }
            if (!pool.isEmpty()) try { agentDrivers.release(pool, Duration.ZERO); } catch (RuntimeException e) { log.warn("racing room agent release on close failed room={}", r.id, e); }
        }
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

    /** 2026-11-20 시연: 진행자(관리자) 대기실 목록 맨 위에 나현 · 현민 · 종빈 고정 (demo/DemoCast) */
    private com.ssafy.seoulisland.admin.AdminGuard admins;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void admins(com.ssafy.seoulisland.admin.AdminGuard admins) { this.admins = admins; }
    private boolean presenter(UUID me) { return admins != null && admins.isActiveAdminPlayer(me); }

    /** 빈자리 AI 에 앉는 에이전트 · 그 결과 (없으면 이름만 있는 AI) */
    private RacingAgentDrivers agentDrivers;
    private RacingAgentResults agentResults;
    private AgentInteractions interactions;
    /** 방이 출발한 뒤 경주 · 정산까지 에이전트를 묶어 두는 여유 */
    static final Duration AGENT_RACE_HOLD = Duration.ofMinutes(40);

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void agents(RacingAgentDrivers agentDrivers, RacingAgentResults agentResults) {
        this.agentDrivers = agentDrivers;
        this.agentResults = agentResults;
    }
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void interactions(AgentInteractions interactions) { this.interactions = interactions; }
    /** 대기실 AI 주민 부르기: 거리(섬 위치) · 다른 사람과 대화 중인지 (한 프로세스 APP_ROLES=all 기준, 없으면 거리 없이) */
    private Island island;
    private AgentConversation conversation;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void island(Island island) { this.island = island; }
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void conversation(AgentConversation conversation) { this.conversation = conversation; }

    private Map<String, Object> record(RacingRoomMatch r, RacingRoomMatch.Racer p, int place, int field, Map<String, Object> result) {
        RankChange change = null;
        RacingXpService.XpChange gained = xp == null ? null : xp.award(p.id, place, p.finished, raceId(r.id, p.id), p.finished ? p.finishTime : null);
        if (r.ranked()) {
            Profile before = rank.lock(p.id);
            // 시연: 내 랭크 티어가 아닌 클래스 방은 순위만 남기고 RP 는 그대로 (혼자 랭크전 applyRanked 와 같음)
            if (before.tier().equals(r.tier)) change = rank.record(p.id, RacingRank.apply(before, place, field));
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

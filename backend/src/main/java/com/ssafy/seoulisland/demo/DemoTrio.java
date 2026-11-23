package com.ssafy.seoulisland.demo;

import java.util.*;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 발표 시연 NPC "다영"(예전 종빈) · "현민" (2026-11-20, docs/agents/nahyun-demo-interview.md).
 *
 * <p>AI 주민(에이전트) 계정이 아니다. 게임 서버가 자리 · 동작을 정하고 섬 모두에게 {@code {t:'demo-npc', list}} 로 알린다.
 * 화면은 이 둘을 다른 접속자처럼 그린다 (id {@code npc-<code>}): 이름표 · 말풍선 · 채팅 기록 · 감정표현이 다른 주민과 같은 길로 보인다.
 * 모습은 정한 플레이어 닉네임이 섬에서 보이는 외형(기본 생김새 + 입은 옷, CustomizationService.lookOf)을 그대로 쓴다 (현민=사토루 · 다영=발표자 MC 종빈, 옷은 DemoCast.OUTFITS 로 고정). 못 찾으면 기본 외형.
 * 스위치 {@code DEMO_TRIO_ENABLED}(기본 켜짐)를 끄면 나타나지 않는다. 서버 메모리만 쓴다 (다시 켜면 평소 자리에서 시작).
 */
@Service
public class DemoTrio {
    private static final Logger log = LoggerFactory.getLogger(DemoTrio.class);

    /** 한 명의 고정 설정. home: 평소 자리 (나현 낚시 자리 -15.5, 88.5 옆 걷기 땅) · homeAnim: 평소 동작 (화면의 원격 주민 동작 이름). */
    public record Def(String code, String name, String lookNickname, double homeX, double homeZ, double homeYaw, String homeAnim, Map<String, Object> fish) {
        public String id() { return "npc-" + code; }
    }
    /** 자랑용 물고기 (계정이 없어 가방 · 기록에는 없다. 화면의 자랑 표시에만 쓴다). 물고기 도감(fish_species)의 큰 물고기. */
    static Map<String, Object> fish(String code, String speciesCode, String name, int lengthCm, String color, String shape, String grade) {
        return Map.of("id", UUID.nameUUIDFromBytes(("demo-npc-fish:" + code).getBytes(java.nio.charset.StandardCharsets.UTF_8)),
                "speciesCode", speciesCode, "name", name, "lengthCm", lengthCm, "color", color, "shape", shape, "grade", grade);
    }
    /** 대답 순서: 나현(에이전트) → 현민 → 종빈. 물은 순서도 이 목록 순서. */
    public static final List<Def> DEFS = List.of(
            // 2026-11-20 3차: 현민 = 플레이어 "종빈 사토루", 종빈 = 플레이어 "따서갚는다니까" 의 외형 그대로
            // 2026-11-22: 현민 · 다영 평소 자리 = 낚시 자리 옆 길가 벤치 두 자리 (화면 demoNpcBench.js DEMO_NPC_BENCH_SEATS · 길을 봄 yaw 2.54 · 11-22 단풍나무와 초록나무 사이 길가로 옮김)
            new Def("hyunmin", "현민", "종빈 사토루", -22.2, 90.0, 2.54, "bench",
                    fish("hyunmin", "BLUEFIN_TUNA", "참다랑어", 182, "#2f4f7a", "tuna", "S+")),
            // 2026-11-21: 종빈 → 다영 (발표자 플레이어 생김새 · 11-22 닉네임 다영캉 → MC 종빈 + 정해 둔 옷차림, DemoCast.OUTFITS). 코드 jongbin · 자리 · 동작은 그대로
            new Def("jongbin", "다영", DemoCast.DAYOUNG_LOOK, -22.89, 89.53, 2.54, "bench",
                    fish("jongbin", "LONGTOOTH_GROUPER", "자바리(제주 다금바리)", 94, "#6b5440", "grouper", "S+")));

    static final long TICK_MS = 200;
    /** 외형은 무거우니 이 간격마다 한 번 같이 보낸다 (새로 들어온 화면이 이때 그린다). */
    static final int LOOK_EVERY_TICKS = 10;
    static final long LOOK_REFRESH_MS = 60_000;

    /** 걷기 · 뛰기 · 돌아가기 속도 (m/s), 따라가는 간격 (나현이 1.6m 에 서므로 그 뒤로 줄지어) */
    static final double WALK = 3.6, RUN = 7.0, HOME_WALK = 2.4, GAP = 3.0, GAP_STEP = 1.4;
    /** 진행자가 이만큼 넘게 멀어지면(차에서 내린 뒤 등) 화면 밖에서 진행자 뒤 SNAP_BEHIND 만큼으로 옮겨 온다 */
    static final double SNAP = 40, SNAP_BEHIND = 14;
    /** 진행자를 이만큼 못 찾으면(접속 끊김) 동행을 끝내고 돌아간다 */
    static final long OWNER_LOST_MS = 30_000;
    /** 걸어서 돌아가는 최대 시간. 넘으면 근처에 아무도 없을 때 평소 자리로 옮겨 선다 */
    static final long RETURN_WALK_MS = 150_000;
    /** 이 안에 사람이 있으면 눈앞이므로 옮겨 서지 않는다 */
    static final double SEEN = 35;
    static final int TRAIL_MAX = 20_000;
    enum Mode { HOME, FOLLOW, RETURN }

    /** 한 명의 지금 상태 (이 객체의 잠금 안에서만 바꾼다). */
    static final class Npc {
        final Def def;
        double x, z, yaw;
        String anim;
        Object look;
        Mode mode = Mode.HOME;
        UUID owner;
        long since, ownerSeenAt;
        /** 진행자 차에 탄 중 (on = 진행자 섬 id) · 이번 운전에 이미 물어봄 */
        boolean riding, rideAsked;
        String ownerPublicId;
        /** 지금 있는 곳: world 또는 진행자를 따라 들어간 집 (space:<id>) */
        String place = "world";
        /** 집 안: 진행자가 마지막으로 움직인 때 · 둘러보러 가는 점 · 거기서 쉬는 끝 */
        long ownerMovedAt, pauseUntil;
        double[] roam;
        /** 집 안에서 진행자가 지나간 자리 (걸을 수 있는 곳). 섬의 길(trail)은 돌아갈 때 쓰도록 그대로 둔다 */
        final List<double[]> room = new ArrayList<>();
        int roomCursor;
        /** 지나온 길 (따라갈 때 진행자 발자국, 돌아갈 때 거꾸로 걷는다). cursor: 지금 향하는 점 */
        final List<double[]> trail = new ArrayList<>();
        int cursor;
        Npc(Def def) { this.def = def; x = def.homeX(); z = def.homeZ(); yaw = def.homeYaw(); anim = def.homeAnim(); }
        void home() { x = def.homeX(); z = def.homeZ(); yaw = def.homeYaw(); anim = def.homeAnim(); mode = Mode.HOME; owner = null; trail.clear(); cursor = 0; riding = false; rideAsked = false; place = "world"; roam = null; room.clear(); }
        /** 집 안 길을 지금 자리 → 그 점으로 새로 */
        void restartRoom(double tx, double tz) { room.clear(); room.add(new double[]{x, z}); room.add(new double[]{tx, tz}); roomCursor = 1; roam = null; }
    }

    private final boolean enabled;
    private final Island island;
    private final JdbcClient db;
    final Map<String, Npc> npcs = new LinkedHashMap<>();
    private ScheduledExecutorService clock;
    private long ticks;
    private long lookLoadedAt = Long.MIN_VALUE / 2;

    public DemoTrio(@Value("${app.demo.trio.enabled:${DEMO_TRIO_ENABLED:true}}") boolean enabled, Island island, JdbcClient db) {
        this.enabled = enabled;
        this.island = island;
        this.db = db;
        for (Def d : DEFS) npcs.put(d.code(), new Npc(d));
    }

    public boolean enabled() { return enabled; }

    @PostConstruct void start() {
        if (!enabled) return;
        clock = Executors.newSingleThreadScheduledExecutor(r -> { Thread t = new Thread(r, "demo-trio"); t.setDaemon(true); return t; });
        clock.scheduleAtFixedRate(() -> {
            try { tick(System.currentTimeMillis()); } catch (RuntimeException e) { log.warn("시연 NPC 틱 실패: {}", e.toString()); }
        }, TICK_MS, TICK_MS, TimeUnit.MILLISECONDS);
    }
    @PreDestroy void stop() { if (clock != null) clock.shutdownNow(); }

    /** 틱마다 섬 주민 목록을 받는 쪽 (나현 동행의 "게임이 끝나면 돌아가기"). 이 객체 잠금 밖에서 부른다 */
    private volatile java.util.function.Consumer<List<Island.ConversationResident>> watcher;
    public void watch(java.util.function.Consumer<List<Island.ConversationResident>> value) { watcher = value; }

    /** 한 틱: 외형을 (가끔) 다시 읽고, 움직이고, 자리 · 동작을 섬 모두에게 알린다. */
    void tick(long now) {
        var live = island.conversationResidents();
        tick(now, live);
        var w = watcher;
        if (w != null) try { w.accept(live); } catch (RuntimeException e) { log.warn("시연 게임 끝 확인 실패: {}", e.toString()); }
    }
    private synchronized void tick(long now, List<Island.ConversationResident> live) {
        if (now - lookLoadedAt >= LOOK_REFRESH_MS) { lookLoadedAt = now; loadLooks(); }
        if (npcs.values().stream().anyMatch(n -> n.mode != Mode.HOME)) move(now, TICK_MS / 1000.0, live);
        boolean withLook = ticks++ % LOOK_EVERY_TICKS == 0;
        island.announce(Map.of("t", "demo-npc", "list", wire(now, withLook)));
    }

    synchronized List<Map<String, Object>> wire(long now, boolean withLook) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (Npc n : npcs.values()) {
            Map<String, Object> e = new LinkedHashMap<>();
            e.put("id", n.def.id()); e.put("name", n.def.name());
            e.put("x", round(n.x)); e.put("z", round(n.z)); e.put("yaw", round(n.yaw));
            e.put("a", n.anim); e.put("pl", n.place); e.put("ts", now);
            // 진행자 차에 탐: 화면은 그 차의 좌석에 앉힌다 (사람 동승자와 같은 on · st). 내리면 null
            e.put("on", n.riding ? n.ownerPublicId : null);
            if (n.riding) e.put("st", seat(n));
            if (withLook && n.look != null) e.put("look", n.look);
            out.add(e);
        }
        return out;
    }

    /** 플레이어 외형을 만드는 곳 (기본 생김새 + 입은 옷). 없으면 기본 외형 */
    private com.ssafy.seoulisland.mvp.CustomizationService customization;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void customization(com.ssafy.seoulisland.mvp.CustomizationService value) { customization = value; }

    /** 정한 닉네임 플레이어가 섬에서 보이는 그대로의 외형. 못 찾거나 읽지 못하면 빈 외형(화면 기본 모습) — 오류로 멈추지 않는다. */
    void loadLooks() {
        for (Npc n : npcs.values()) {
            var look = DemoCast.look(db, customization, n.def.lookNickname());
            n.look = look == null ? Map.of() : look;
            if (look == null) log.info("시연 NPC {}: 외형 플레이어 '{}' 의 외형을 찾지 못해 기본 외형", n.def.name(), n.def.lookNickname());
        }
    }

    // ── 동행 ─────────────────────────────────────────────

    public record Result(String code, String name, boolean following) {}

    /** 코드로 찾기 (화면 id "npc-<code>" 도 받음). 없으면 null */
    public Def def(String codeOrId) {
        String code = codeOrId != null && codeOrId.startsWith("npc-") ? codeOrId.substring(4) : codeOrId;
        Npc n = code == null ? null : npcs.get(code);
        return n == null ? null : n.def;
    }

    /**
     * 더블클릭: 따라오지 않으면 인사하고 따라온다, 이 사람을 따라오는 중이면 인사하고 평소 자리로 걸어간다.
     * 다른 사람을 따라오는 중이면 AGENT_TAKEN. 진행자 권한은 부르는 쪽(컨트롤러)이 확인한다.
     */
    public synchronized Result toggle(UUID me, String code, long now) {
        Npc n = code == null ? null : npcs.get(code);
        if (!enabled || n == null) throw new ApiProblem(404, "NPC_NOT_FOUND", "그 주민을 찾지 못했어요.");
        if (n.mode == Mode.FOLLOW && me.equals(n.owner)) { leave(n, now); return new Result(code, n.def.name(), false); }
        if (n.mode == Mode.FOLLOW) throw new ApiProblem(409, "AGENT_TAKEN", n.def.name() + " 님은 지금 다른 친구와 다니고 있어요.");
        var owner = island.conversationResidents().stream().filter(r -> r.playerId().equals(me)).findFirst()
                .orElseThrow(() -> new ApiProblem(409, "NOT_ON_ISLAND", "섬에 들어와 있을 때 부를 수 있어요."));
        if (!"world".equals(owner.place()) || Math.hypot(owner.x() - n.x, owner.z() - n.z) > 30)
            throw new ApiProblem(409, "AGENT_NOT_NEAR", n.def.name() + " 님 가까이에서 불러 주세요.");
        n.mode = Mode.FOLLOW; n.owner = me; n.since = now; n.ownerSeenAt = now;
        n.trail.clear(); n.trail.add(new double[]{n.x, n.z}); n.trail.add(new double[]{owner.x(), owner.z()}); n.cursor = 1;
        emote(n, "wave");
        return new Result(code, n.def.name(), true);
    }

    /** 동행을 끝낸다: 말없이 인사하고 평소 자리로 걸어간다 (보내기 더블클릭 · "마음껏 진행해주세요"). */
    public synchronized void leave(String code, long now) { Npc n = npcs.get(code); if (n != null && n.mode == Mode.FOLLOW) leave(n, now); }
    private void leave(Npc n, long now) {
        emote(n, "wave");
        n.riding = false; n.rideAsked = false;
        if (!"world".equals(n.place) && !n.trail.isEmpty()) {
            // 집 안에서 헤어짐: 문 앞(들어온 자리)으로 나와서 섬의 길을 거꾸로 걸어간다
            double[] door = n.trail.getLast();
            n.place = "world"; n.x = door[0]; n.z = door[1]; n.room.clear(); n.roam = null;
            n.cursor = n.trail.size() - 1;
        }
        n.mode = Mode.RETURN; n.owner = null; n.since = now;
        // 돌아갈 때는 지나온 길을 거꾸로: 지금 향하던 점의 앞 점부터
        n.cursor = Math.max(0, Math.min(n.cursor, n.trail.size() - 1) - 1);
    }

    /** 이 사람을 따라오는 NPC 들 (DEFS 순서). */
    public synchronized List<Def> followersOf(UUID me) {
        return npcs.values().stream().filter(n -> n.mode == Mode.FOLLOW && me.equals(n.owner)).map(n -> n.def).toList();
    }
    /** since 이전부터 따라오던 NPC 들만 (그 뒤에 부른 NPC 는 그 전에 한 말에 답하지 않음) */
    public synchronized List<Def> followersOf(UUID me, long since) {
        return npcs.values().stream().filter(n -> n.mode == Mode.FOLLOW && me.equals(n.owner) && n.since <= since).map(n -> n.def).toList();
    }

    /** 섬 모두에게 감정표현 (화면은 다른 주민의 감정표현과 같은 길로 그린다) */
    public void emote(String code, String e) { Npc n = npcs.get(code); if (n != null) emote(n, e); }
    private void emote(Npc n, String e) { island.announce(Map.of("t", "emote", "id", n.def.id(), "e", e)); }

    /** 물고기 자랑: 섬 모두에게 기존 자랑 표시와 같은 {t:'fish-showcase'} (말은 하지 않음) */
    public void showFish(String code) {
        Npc n = npcs.get(code);
        if (n == null || n.def.fish() == null) return;
        island.announce(Map.of("t", "fish-showcase", "id", n.def.id(), "fish", n.def.fish(), "durationMs", 8000));
    }

    /** 섬 모두에게 그 NPC 이름으로 한 줄 (채팅 기록 + 말풍선) */
    public void say(String code, String text) {
        Npc n = npcs.get(code);
        if (n == null || text == null || text.isBlank()) return;
        island.announce(Map.of("t", "chat", "id", n.def.id(), "name", n.def.name(), "text", text,
                "at", System.currentTimeMillis(), "messageId", UUID.randomUUID().toString()));
    }

    void move(long now, double dt, List<Island.ConversationResident> live) {
        for (Npc n : npcs.values()) {
            if (n.mode == Mode.FOLLOW) follow(n, now, dt, live);
            else if (n.mode == Mode.RETURN) walkHome(n, now, dt, live);
        }
    }

    private void follow(Npc n, long now, double dt, List<Island.ConversationResident> live) {
        var owner = live.stream().filter(r -> r.playerId().equals(n.owner)).findFirst().orElse(null);
        if (owner == null) {
            n.anim = "idle";
            if (now - n.ownerSeenAt > OWNER_LOST_MS) leave(n, now);
            return;
        }
        n.ownerSeenAt = now;
        // 2026-11-20 3차: 진행자가 집에 들어가면 같이 들어가 집 안을 둘러보고, 나오면 같이 나온다
        if (owner.place().startsWith("space:")) { inside(n, owner, now, dt); return; }
        // 진행자가 게임 · 가게 안: 들어가지 않고 그 자리(입구 근처)에서 기다린다
        // 게임이 끝나 진행자가 나오면 인사 없이 그 자리(입구 앞)에서 다시 따라온다 (2026-11-20: 각자 자리로 돌아가지 않음)
        if (!"world".equals(owner.place())) { n.anim = "idle"; return; }
        if (!"world".equals(n.place)) {
            // 집에서 같이 나옴: 진행자 옆(문 앞)에 서서 다시 따라온다
            n.place = "world"; n.x = owner.x() + 0.8 * (slot(n) == 0 ? 1 : -1); n.z = owner.z() + 0.6;
            n.trail.add(new double[]{owner.x(), owner.z()}); n.cursor = n.trail.size() - 1; n.room.clear(); n.roam = null;
        }
        double[] last = n.trail.getLast();
        if (Math.hypot(owner.x() - last[0], owner.z() - last[1]) > 0.4) {
            n.trail.add(new double[]{owner.x(), owner.z()});
            int extra = n.trail.size() - TRAIL_MAX;
            if (extra > 0) { n.trail.subList(0, extra).clear(); n.cursor = Math.max(0, n.cursor - extra); }
        }
        var v = island.conversationVehicle(n.owner);
        boolean driving = v != null && v.on() && v.driving();
        n.ownerPublicId = owner.publicId();
        if (n.riding) {
            if (driving) {
                // 진행자 차 좌석에 앉아 같이 간다 (화면이 좌석 자리에 그림). 길은 계속 기억해 둔다
                n.x = owner.x(); n.z = owner.z(); n.anim = "sit"; n.cursor = n.trail.size() - 1;
                return;
            }
            // 진행자가 내림: 같이 내려 진행자 뒤에서 다시 따라온다
            n.riding = false;
            int i = indexBehind(n, 1.5 + slot(n));
            n.x = n.trail.get(i)[0]; n.z = n.trail.get(i)[1]; n.cursor = Math.min(i + 1, n.trail.size() - 1);
        }
        // 2026-11-20 3차: 진행자가 차를 몰면 운전 한 번에 한 번 "타도 될까요?" 동승 카드 (진행자 화면에만). 수락하면 ride()
        if (!driving) n.rideAsked = false;
        else if (!n.rideAsked) {
            n.rideAsked = true;
            island.sendToPlayer(n.owner, Map.of("t", "demo-ride", "code", n.def.code(), "id", n.def.id(), "name", n.def.name(), "ttl", RIDE_ASK_TTL_S));
        }
        double toOwner = Math.hypot(owner.x() - n.x, owner.z() - n.z);
        if (!driving && toOwner > SNAP) {
            // 차에서 내렸는데 멀리 있음: 화면 밖(진행자 뒤 SNAP_BEHIND)에서 옮겨 와 다시 걸어온다
            int i = indexBehind(n, SNAP_BEHIND);
            n.x = n.trail.get(i)[0]; n.z = n.trail.get(i)[1]; n.cursor = Math.min(i + 1, n.trail.size() - 1);
        }
        double gap = GAP + GAP_STEP * slot(n);
        double speed = driving || toOwner > gap + 6 ? RUN : WALK;
        boolean moved = walkTrail(n, speed * dt, gap, true);
        n.anim = moved ? (speed == RUN ? "run" : "walk") : "idle";
        if (!moved && toOwner > 0.1) n.yaw = Math.atan2(owner.x() - n.x, owner.z() - n.z);
    }

    /** 집 안 걷기 속도 · 진행자가 이만큼 가만히 있으면 둘러보기 · 둘러본 점에서 쉬는 시간 */
    static final double ROOM_WALK = 1.6;
    static final long ROAM_AFTER_MS = 2_500, ROAM_PAUSE_MS = 2_500;

    /** 집 안: 진행자가 움직이면 따라가고, 가만히 있으면 진행자가 지나간 자리 중 하나로 천천히 걸어가 둘러본다. */
    private void inside(Npc n, Island.ConversationResident owner, long now, double dt) {
        n.riding = false;
        if (!owner.place().equals(n.place)) {
            // 진행자를 따라 집에 들어옴: 들어온 자리(진행자 옆)에서 시작
            n.place = owner.place(); n.x = owner.x() + 0.7 * (slot(n) == 0 ? 1 : -1); n.z = owner.z() + 0.5;
            n.restartRoom(owner.x(), owner.z()); n.ownerMovedAt = now;
        }
        double[] last = n.room.getLast();
        if (Math.hypot(owner.x() - last[0], owner.z() - last[1]) > 0.4) {
            n.room.add(new double[]{owner.x(), owner.z()});
            if (n.room.size() > 2000) { n.room.removeFirst(); n.roomCursor = Math.max(0, n.roomCursor - 1); }
            n.ownerMovedAt = now;
            if (n.roam != null) n.restartRoom(owner.x(), owner.z()); // 둘러보다가 진행자가 움직이면 다시 진행자 쪽으로
        }
        if (now - n.ownerMovedAt < ROAM_AFTER_MS) {
            double gap = 1.4 + 0.8 * slot(n);
            double[] t = n.room.get(n.roomCursor);
            double togo = Math.hypot(owner.x() - n.x, owner.z() - n.z);
            if (togo <= gap) { n.anim = "idle"; return; }
            double step = Math.min(WALK * dt, togo - gap);
            double dx = t[0] - n.x, dz = t[1] - n.z, d = Math.hypot(dx, dz);
            if (d <= step) { n.x = t[0]; n.z = t[1]; if (n.roomCursor < n.room.size() - 1) n.roomCursor++; }
            else { n.x += dx / d * step; n.z += dz / d * step; }
            if (d > 1e-6) n.yaw = Math.atan2(dx, dz);
            n.anim = "walk";
            return;
        }
        if (n.roam == null) {
            if (now < n.pauseUntil) { n.anim = "idle"; return; }
            n.roam = roamPoint(n);
            if (n.roam == null) { n.anim = "idle"; return; }
        }
        double dx = n.roam[0] - n.x, dz = n.roam[1] - n.z, d = Math.hypot(dx, dz), step = ROOM_WALK * dt;
        if (d <= step) { n.x = n.roam[0]; n.z = n.roam[1]; n.roam = null; n.pauseUntil = now + ROAM_PAUSE_MS; n.anim = "idle"; return; }
        n.x += dx / d * step; n.z += dz / d * step; n.yaw = Math.atan2(dx, dz); n.anim = "walk";
    }

    /** 둘러볼 점: 진행자가 이 집에서 지나간 자리 중 하나 (걸을 수 있는 곳), 지금 자리에서 1.5m 넘게 떨어진 곳 */
    private double[] roamPoint(Npc n) {
        List<double[]> far = n.room.stream().filter(p -> Math.hypot(p[0] - n.x, p[1] - n.z) > 1.5).toList();
        if (far.isEmpty()) return null;
        double[] p = far.get(java.util.concurrent.ThreadLocalRandom.current().nextInt(far.size()));
        // 두 사람이 같은 점에 겹치지 않게 조금 비켜 선다
        return new double[]{p[0] + 0.4 * (slot(n) == 0 ? 1 : -1), p[1]};
    }

    /** 동승 카드가 떠 있는 시간 (초) */
    static final int RIDE_ASK_TTL_S = 15;

    /** 동승 카드 대답. 수락이고, 이 사람을 따라오는 중이고, 진행자가 지금 차를 몰고 있으면 탄다. 탔으면 true */
    public synchronized boolean ride(UUID me, String code, boolean ok) {
        Npc n = code == null ? null : npcs.get(code);
        if (n == null || !ok || n.mode != Mode.FOLLOW || !me.equals(n.owner)) return false;
        var v = island.conversationVehicle(me);
        if (v == null || !v.on() || !v.driving()) return false;
        n.riding = true;
        return true;
    }

    /** 좌석: 나현이 앞자리(1)에 타므로 뒷자리 2 · 3 을 부른 순서대로 */
    private int seat(Npc n) { return n.owner == null ? 2 : Math.min(3, 2 + slot(n)); }

    /** 같은 사람을 따라오는 NPC 중 몇 번째인지 (먼저 부른 순서) */
    private int slot(Npc n) {
        int k = 0;
        for (Npc o : npcs.values())
            if (o != n && o.mode == Mode.FOLLOW && n.owner.equals(o.owner) && (o.since < n.since || o.since == n.since && o.def.code().compareTo(n.def.code()) < 0)) k++;
        return k;
    }

    /** 길 끝(진행자)에서 거꾸로 dist 만큼 떨어진 점의 번호 */
    private static int indexBehind(Npc n, double dist) {
        double left = dist;
        for (int i = n.trail.size() - 1; i > 0; i--) {
            left -= Math.hypot(n.trail.get(i)[0] - n.trail.get(i - 1)[0], n.trail.get(i)[1] - n.trail.get(i - 1)[1]);
            if (left <= 0) return i - 1;
        }
        return 0;
    }

    /** 남은 길 (지금 자리 → cursor → … → 끝) */
    private static double remaining(Npc n) {
        double d = Math.hypot(n.trail.get(n.cursor)[0] - n.x, n.trail.get(n.cursor)[1] - n.z);
        for (int i = n.cursor; i < n.trail.size() - 1; i++)
            d += Math.hypot(n.trail.get(i + 1)[0] - n.trail.get(i)[0], n.trail.get(i + 1)[1] - n.trail.get(i)[1]);
        return d;
    }

    /**
     * 지나온 길을 따라 step 만큼 걷는다. forward: 길 끝(진행자)까지 gap 만큼 남기고 멈춤 · 아니면 거꾸로 길 처음까지.
     * @return 움직였으면 true
     */
    static boolean walkTrail(Npc n, double step, double gap, boolean forward) {
        boolean moved = false;
        if (forward) step = Math.min(step, Math.max(0, remaining(n) - gap));
        while (step > 1e-6) {
            double[] t = n.trail.get(n.cursor);
            double dx = t[0] - n.x, dz = t[1] - n.z, d = Math.hypot(dx, dz);
            if (d <= step) {
                n.x = t[0]; n.z = t[1]; step -= d;
                if (d > 1e-6) { n.yaw = Math.atan2(dx, dz); moved = true; }
                if (forward) { if (n.cursor >= n.trail.size() - 1) break; n.cursor++; }
                else { if (n.cursor <= 0) break; n.cursor--; }
            } else {
                n.x += dx / d * step; n.z += dz / d * step; n.yaw = Math.atan2(dx, dz); moved = true; step = 0;
            }
        }
        return moved;
    }

    private void walkHome(Npc n, long now, double dt, List<Island.ConversationResident> live) {
        boolean atStart = n.cursor <= 0 && Math.hypot(n.trail.getFirst()[0] - n.x, n.trail.getFirst()[1] - n.z) < 0.05;
        if (atStart || now - n.since > RETURN_WALK_MS) {
            // 다 걸어왔거나 너무 오래 걸림: 다 왔으면 평소 자리 · 동작으로. 오래 걸렸으면 눈앞에 사람이 없을 때만 옮겨 선다
            boolean seen = live.stream().anyMatch(r -> "world".equals(r.place()) && Math.hypot(r.x() - n.x, r.z() - n.z) < SEEN);
            if (atStart || !seen) { n.home(); return; }
        }
        n.anim = walkTrail(n, HOME_WALK * dt, 0, false) ? "walk" : "idle";
    }

    static double round(double v) { return Math.round(v * 100) / 100.0; }
}

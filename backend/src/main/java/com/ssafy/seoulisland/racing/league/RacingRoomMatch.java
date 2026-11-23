package com.ssafy.seoulisland.racing.league;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

import com.ssafy.seoulisland.racing.league.RacingLeagueData.Ref;
import com.ssafy.seoulisland.racing.league.RacingLeagueData.TierRule;

/**
 * 레이싱 리그 멀티 방 하나의 정본 상태 (5단계, 모든 호출은 이 객체 잠금 안). 옛 카트 방(racing/multi/KartRoomMatch)을 레이싱 리그 맵 · 티어로 일반화.
 *
 * <ul>
 * <li>대기(waiting) → 방장 출발 → 불러오기(loading: 모두 loaded 또는 {@link #LOAD_MS}) → 출발 신호(countdown {@link #LIGHTS_MS}) → 경주(racing) → 끝(finished)</li>
 * <li>랭크방(RANKED): 같은 티어 회원만 · AI 없음 · 사람 {@link #MIN_RANKED}명 이상. 아케이드방(ARCADE): 모든 클래스 · 아이템 · 빈자리 AI · 맵 · 랩은 방장</li>
 * <li>차 · 스탯은 대기실에서 바꿀 수 있고, 바꾸면 준비가 풀린다.</li>
 * <li>위치는 클라이언트가 20Hz 로 보내지만 서버가 판정: 순서(seq) 역순은 버림, 속도 상한(티어 최고속도 × 최고속도 스탯 배율 × 여유) ·
 * 순간이동(받은 시각 간격 × 상한보다 멀리)이면 받지 않고 마지막 자리로 되돌림(snap)</li>
 * <li>구간 · 랩 · 순위 · 완주 시각은 서버 시계로: 다음 구간 시작점(맵 기준 기록 checkpoints) 반경 안을 지나야 그 구간을 셈 (순서 강제),
 * 맵 기준 구간 × minSectorFactor 보다 빨리 닿은 것은 세지 않음(옆 구간을 스친 것), 랩이 기준 랩 × minLapFactor 보다 빠르면 그 차는 미완주</li>
 * <li>연결이 끊긴 사람은 {@link #RECONNECT_MS} 동안 자리를 지킴. 지나면 미완주. 방장이 나가면 방장 넘김(대기) · AI 는 미완주(경주)</li>
 * </ul>
 * 서버는 도로 모양을 모른다(맵 생성기 · 도로는 브라우저 TS) → 벽 밖 판정은 없음, 구간 순서 · 속도 · 구간 최소 시간으로 막는다.
 */
final class RacingRoomMatch {
    static final long LOAD_MS = 25_000, LIGHTS_MS = 5_000, RECONNECT_MS = 20_000, WAIT_MS = 600_000;
    /** 사람이 다 들어온 뒤 아직 달리는 AI · 서버 선수를 기다리는 시간. */
    static final long BOT_GRACE_MS = 20_000;
    long humansDoneAt;
    static final double LATENCY_S = 0.3, SLACK_M = 3, CAP_MARGIN = 1.3, CAP_EXTRA = 3, CP_RADIUS = 25, GRID_RADIUS = 150;
    static final int MIN_RANKED = 4, MAX_CAPACITY = 8;

    final UUID id = UUID.randomUUID();
    final String code, name, kind, tier;
    /** 방 맵: 방장이 대기 중에 바꿀 수 있음 (setMap). */
    volatile String mapId;
    volatile Ref ref;
    final TierRule rule;
    final int laps, capacity;
    final boolean aiFill;
    /** 빈자리 AI 수 (-1 = 정원까지 다 채움). 방장이 방을 만들 때 정한다. */
    final int aiCount;
    /** 빈자리에 앉을 에이전트 (방을 만들 때 서버가 묶어 둠, 모자라면 이름만 있는 AI) */
    final List<RacingAgentDrivers.AgentDriver> agentPool = new ArrayList<>();
    /** The one resident currently following the host. It is shown in the waiting room before the grid is built. */
    UUID companionId;
    /** 방장이 대기실에서 골라 부른 AI 주민 (agentPool 앞쪽에도 있음). 어느 방이든 출발 때 먼저 앉고, 출발 인원에 센다. */
    final LinkedHashSet<UUID> invited = new LinkedHashSet<>();
    final long created;
    final Map<UUID, Racer> players = new LinkedHashMap<>();
    final List<Racer> ai = new ArrayList<>();
    final List<Racer> finishOrder = new ArrayList<>();
    UUID host;
    String phase = "waiting";
    long loadingAt, startAt, finishedAt;
    int rosterVersion;
    boolean settled;
    /** 정산 결과 (선수 키 → 결과), 끝난 방 보기에 실림. */
    final Map<String, Map<String, Object>> results = new LinkedHashMap<>();

    static final class Racer {
        final UUID id; // AI 는 null (에이전트가 앉은 AI 는 그 플레이어 id)
        final String nickname;
        String carId, carKey;
        Map<String, Integer> stats;
        /** 내 디자인 색 · 무늬 (RacingRoomService.livery 가 검사한 값, null = 기본 색). */
        Map<String, Object> livery;
        /** 섬 캐릭터 외형 (운전석에 앉는 얼굴 · 옷, CustomizationService.lookOf) — 없으면 null (빈 운전석). */
        Object look;
        /** 그린 차(뚜껑 있는 차)에서 운전자 얼굴을 숨김 — 다른 참가자 화면에도 같이. */
        boolean hideDriver;
        final boolean bot;
        double cap; // 속도 상한 (m/s)
        String socket;
        long detachedAt, lastAt;
        boolean ready, loaded, left, finished, dnf, flagged, placed;
        int slot, lastSeq, rank, snaps;
        double x, y, z, steer, finishTime;
        final double[] q = { 0, 0, 0, 1 }, v = new double[3];
        final List<Double> splits = new ArrayList<>();

        Racer(UUID id, String nickname, String carId, String carKey, Map<String, Integer> stats, boolean bot, double cap, long now) {
            this.id = id; this.nickname = nickname; this.carId = carId; this.carKey = carKey; this.stats = stats; this.bot = bot; this.cap = cap;
            detachedAt = now;
        }

        boolean active() { return !left && !dnf && !finished; }

        String key() { return bot ? "ai:" + slot : id.toString(); }
    }

    RacingRoomMatch(String code, String name, String kind, String tier, String mapId, Ref ref, int laps, int capacity, boolean aiFill, long now) {
        this(code, name, kind, tier, mapId, ref, laps, capacity, aiFill, -1, now);
    }

    RacingRoomMatch(String code, String name, String kind, String tier, String mapId, Ref ref, int laps, int capacity, boolean aiFill, int aiCount, long now) {
        this.code = code; this.name = name; this.kind = kind; this.tier = tier; this.mapId = mapId; this.ref = ref;
        this.rule = RacingLeagueData.tier(tier); this.laps = laps; this.capacity = capacity; this.aiFill = aiFill; this.aiCount = aiCount; this.created = now;
    }

    boolean ranked() { return "RANKED".equals(kind); }

    static void require(boolean ok, String message) {
        if (!ok) throw new IllegalArgumentException(message);
    }

    /** 이 티어 · 스탯의 속도 상한 (m/s): 목표 최고속도 × 최고속도 스탯 배율 × 여유(드리프트 부스트 · 슬립스트림 · 내리막) + 여분. */
    static double speedCap(String tier, Map<String, Integer> stats) {
        double top = RacingLeagueData.tier(tier).topSpeedKmh() / 3.6;
        double m = stats == null ? 1 : RacingLeagueData.stats().multiplier(tier, "topSpeed", stats.getOrDefault("topSpeed", 40));
        return top * m * CAP_MARGIN + CAP_EXTRA;
    }

    synchronized Racer join(UUID id, String nickname, String carId, String carKey, Map<String, Integer> stats, long now) {
        Racer existing = players.get(id);
        if (existing != null && !existing.left) return existing;
        require("waiting".equals(phase), "이미 출발한 방이에요");
        require(racers().size() < capacity, "방이 가득 찼어요");
        Racer r = new Racer(id, nickname, carId, carKey, stats, false, speedCap(tier, stats), now);
        r.slot = racers().size();
        players.put(id, r);
        if (host == null) host = id;
        rosterVersion++;
        return r;
    }
    /** A presentation companion takes one visible AI seat and is driven by the host's normal AI simulation. */
    synchronized Racer joinScriptedAgent(UUID id,String nickname,long now){
        Racer existing=players.get(id);if(existing!=null && !existing.left)return existing;
        require("waiting".equals(phase),"이미 출발한 방이에요");require(racers().size()<capacity,"방이 가득 찼어요");
        Racer r=new Racer(id,nickname,null,"default",null,true,speedCap(tier,null),now);r.slot=racers().size();r.ready=true;r.socket="scripted";
        players.put(id,r);rosterVersion++;return r;
    }

    /** 사람 참가자 (나간 사람 제외). */
    List<Racer> racers() { return players.values().stream().filter(p -> !p.left).toList(); }

    /** 경주에 나온 모든 차 (사람 + AI), 출발 자리 순. */
    List<Racer> grid() {
        List<Racer> all = new ArrayList<>(players.values().stream().filter(p -> p.slot >= 0 && (!p.left || !"waiting".equals(phase))).toList());
        all.addAll(ai);
        all.sort(Comparator.comparingInt(r -> r.slot));
        return all;
    }

    Racer member(UUID id) {
        Racer r = players.get(id);
        require(r != null && !r.left, "방에 참가하지 않았어요");
        return r;
    }

    synchronized void attach(UUID id, String socket, long now) {
        Racer r = member(id);
        boolean live = !"waiting".equals(phase) && !"finished".equals(phase);
        require(!live || (!r.dnf && (r.socket != null || now - r.detachedAt <= RECONNECT_MS)), "재접속 시간이 끝났어요");
        r.socket = socket; r.detachedAt = 0;
    }

    synchronized void detach(UUID id, String socket, long now) {
        Racer r = players.get(id);
        if (r != null && Objects.equals(r.socket, socket)) { r.socket = null; r.detachedAt = now; }
    }

    synchronized void ready(UUID id, boolean ready) {
        require("waiting".equals(phase), "대기 중에만 준비할 수 있어요");
        member(id).ready = ready;
        rosterVersion++;
    }

    /** 대기실에서 자기 차·디자인·스탯 변경. 변경하면 다시 준비해야 한다. */
    synchronized void setCar(UUID id, String carId, String carKey, Map<String, Integer> stats, Map<String, Object> livery, boolean hideDriver) {
        require("waiting".equals(phase), "대기 중에만 차를 바꿀 수 있어요");
        Racer r = member(id);
        r.carId = carId; r.carKey = carKey; r.stats = stats; r.livery = livery; r.hideDriver = hideDriver;
        r.cap = speedCap(tier, stats);
        r.ready = false;
        rosterVersion++;
    }

    /** 방장이 대기 중에 맵 바꾸기 → 다른 사람 준비는 풀림 (바뀐 맵을 보고 다시 준비). */
    synchronized void setMap(UUID id, String mapId, Ref ref) {
        require("waiting".equals(phase), "대기 중에만 맵을 바꿀 수 있어요");
        require(id.equals(host), "방장만 맵을 바꿀 수 있어요");
        if (mapId.equals(this.mapId)) return;
        this.mapId = mapId;
        this.ref = ref;
        for (Racer r : players.values()) if (!r.id.equals(host)) r.ready = false;
        rosterVersion++;
    }

    synchronized void start(UUID id, long now) {
        require("waiting".equals(phase), "이미 시작했어요");
        require(id.equals(host), "방장만 출발시킬 수 있어요");
        List<Racer> rs = racers();
        require(rs.size() + invited.size() >= (ranked() ? MIN_RANKED : aiFill ? 1 : 2), ranked() ? "랭크방은 " + MIN_RANKED + "명 이상 모여야 출발해요" : "2명 이상 모여야 출발해요");
        require(rs.stream().allMatch(r -> r.ready || r.id.equals(host)), "모두 준비해야 출발해요");
        int slot = 0;
        for (Racer r : rs) r.slot = slot++;
        for (Racer r : players.values()) if (r.left) r.slot = -1;
        // 서버가 대신 달리는 선수(시연 · 동행 주민)는 불러올 브라우저가 없다: 처음부터 불러옴 — 안 그러면 LOAD_MS(25초)를 다 기다려 출발 (2026-11-22)
        for (Racer r : players.values()) if (r.bot && !r.left) r.loaded = true;
        // 방장이 부른 AI 주민이 먼저 앉는다 (랭크방 포함)
        for (RacingAgentDrivers.AgentDriver agent : agentPool) {
            if (!invited.contains(agent.id()) || slot >= capacity) continue;
            Racer bot = new Racer(agent.id(), agent.name(), null, "default", null, true, speedCap(tier, null), now);
            bot.look = agent.look();
            bot.slot = slot++;
            bot.loaded = true;
            ai.add(bot);
        }
        int last = aiCount < 0 ? capacity : Math.min(capacity, slot + aiCount);
        List<RacingAgentDrivers.AgentDriver> rest = agentPool.stream().filter(a -> !invited.contains(a.id())).toList();
        int seat = 0;
        if (!ranked() && aiFill)
            while (slot < last) {
                // 빈자리 = 에이전트 (이름 · 기록 · 경험치), 모자라면 이름만 있는 AI
                RacingAgentDrivers.AgentDriver agent = seat < rest.size() ? rest.get(seat++) : null;
                Racer bot = new Racer(agent == null ? null : agent.id(), agent == null ? RacingRank.NAMES.get(slot % RacingRank.NAMES.size()) : agent.name(),
                        null, "default", null, true, speedCap(tier, null), now);
                bot.look = agent == null ? null : agent.look();
                bot.slot = slot++;
                bot.loaded = true;
                ai.add(bot);
            }
        phase = "loading";
        loadingAt = now;
        rosterVersion++;
    }

    synchronized void loaded(UUID id, long now) {
        Racer r = member(id);
        if (!"loading".equals(phase) || r.loaded) return;
        r.loaded = true;
        rosterVersion++;
        maybeLights(now);
    }

    private void maybeLights(long now) {
        if (!"loading".equals(phase)) return;
        boolean all = racers().stream().allMatch(r -> r.loaded || r.dnf);
        if (all || now - loadingAt > LOAD_MS) {
            phase = "countdown";
            startAt = now + LIGHTS_MS;
            for (Racer r : grid()) {
                r.lastAt = startAt;
                if (!r.loaded && !r.bot) r.dnf = true; // 못 불러온 사람은 미완주
            }
            rosterVersion++;
        }
    }

    /** 차가 이 브라우저 것인지: 내 차 · 방장은 AI 차도. */
    private Racer owned(UUID sender, int slot) {
        for (Racer r : grid()) {
            if (r.slot != slot) continue;
            if (r.bot) return sender.equals(host) ? r : null;
            return sender.equals(r.id) ? r : null;
        }
        return null;
    }

    /** 경주 중 위치. 반환: null = 받음/무시, 아니면 snap 메시지 내용. */
    synchronized Map<String, Object> position(UUID sender, int slot, int seq, double[] p, double[] q, double[] vel, double steer, long now) {
        Racer r = owned(sender, slot);
        // 결승 뒤에도 위치는 받아 방에 보낸다 (판정만 안 함): 안 그러면 다른 화면에서 결승선 25 m 앞(판정 반경)에 선 차로 남아
        // 뒤차들이 막혀 못 들어왔다
        boolean racing = r != null && r.active();
        boolean cooling = r != null && r.finished && !r.left && !r.dnf;
        if ((!racing && !cooling) || !"racing".equals(phase)) return null;
        if (seq <= r.lastSeq) return null; // 늦게 온 · 같은 순서 메시지
        r.lastSeq = seq;
        if (!finite(p) || !finite(q) || !finite(vel) || !Double.isFinite(steer)) return snap(r);
        double dt = Math.max(0, (now - Math.max(r.lastAt, startAt)) / 1000.0);
        // 첫 위치는 출발선(0번 구간 시작점) 근처 출발 자리여야 함
        if (!r.placed && Math.hypot(p[0] - ref.checkpoints().get(0)[0], p[2] - ref.checkpoints().get(0)[1]) > GRID_RADIUS) return snap(r);
        double moved = r.placed ? Math.hypot(p[0] - r.x, p[2] - r.z) : 0;
        double allowed = r.cap * (dt + LATENCY_S) + SLACK_M;
        if (moved > allowed || Math.hypot(vel[0], vel[2]) > r.cap + 0.5) return snap(r);
        double px = r.x, pz = r.z;
        boolean first = !r.placed;
        r.x = p[0]; r.y = p[1]; r.z = p[2];
        System.arraycopy(q, 0, r.q, 0, 4);
        System.arraycopy(vel, 0, r.v, 0, 3);
        r.steer = steer; r.lastAt = now; r.placed = true;
        if (!first && racing) judge(r, px, pz, now);
        return null;
    }

    private static boolean finite(double[] a) {
        if (a == null) return false;
        for (double d : a) if (!Double.isFinite(d)) return false;
        return true;
    }

    private Map<String, Object> snap(Racer r) {
        r.snaps++;
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("t", "snap"); m.put("slot", r.slot); m.put("seq", r.lastSeq); m.put("placed", r.placed);
        m.put("p", List.of(r.x, r.y, r.z)); m.put("q", List.of(r.q[0], r.q[1], r.q[2], r.q[3]));
        return m;
    }

    /** 다음 구간 시작점을 지났는지 (지난 위치 → 지금 위치 선분이 반경 안). */
    private void judge(Racer r, double px, double pz, long now) {
        int sectors = ref.sectors();
        int passed = r.splits.size();
        int sector = passed % sectors;
        double[] cp = ref.checkpoints().get((sector + 1) % sectors);
        if (distanceToSegment(cp[0], cp[1], px, pz, r.x, r.z) > CP_RADIUS) return;
        double t = (now - startAt) / 1000.0;
        double prev = passed == 0 ? 0 : r.splits.get(passed - 1);
        if (t - prev < ref.sectorMin().get(sector).doubleValue() * rule.minSectorFactor().doubleValue()) return; // 옆 구간을 스침
        r.splits.add(Math.round(t * 1000) / 1000.0);
        if (sector == sectors - 1) {
            double lapStart = passed + 1 == sectors ? 0 : r.splits.get(passed - sectors);
            if (t - lapStart < ref.refLap().doubleValue() * rule.minLapFactor().doubleValue()) r.flagged = true;
        }
        if (r.splits.size() >= laps * sectors) finish(r, t);
    }

    static double distanceToSegment(double x, double z, double ax, double az, double bx, double bz) {
        double dx = bx - ax, dz = bz - az, len = dx * dx + dz * dz;
        double k = len == 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len));
        return Math.hypot(ax + dx * k - x, az + dz * k - z);
    }

    private void finish(Racer r, double t) {
        if (r.flagged) { r.dnf = true; return; }
        r.finished = true; r.finishTime = Math.round(t * 1000) / 1000.0;
        finishOrder.add(r); r.rank = finishOrder.size();
        rosterVersion++; // 결과 화면이 들어온 차를 바로 순위에 (봇을 기다리는 동안에도)
    }

    /** 경주 제한 시간: 맵 기준 랩 × 랩 × 2.5 + 60초. 지나면 남은 차는 미완주. */
    long durationMs() {
        return (long) (ref.refLap().doubleValue() * laps * 2500) + 60_000;
    }

    synchronized void leave(UUID id, long now) {
        Racer r = players.get(id);
        if (r == null) return;
        r.socket = null; r.left = true;
        if ("waiting".equals(phase)) {
            players.remove(id);
            // 사람이 아무도 안 남으면 서버 선수(시연 · 동행 주민)도 내려 방을 닫는다 (안 그러면 봇만 남은 방이 WAIT_MS 동안 목록에 남음, 2026-11-22)
            if (racers().stream().noneMatch(p -> !p.bot)) players.values().removeIf(p -> p.bot);
            if (id.equals(host)) host = racers().stream().filter(p -> !p.bot).map(p -> p.id).findFirst().orElse(null); // 방장 넘김 (서버 선수에게는 안 넘김)
            for (int i = 0; i < racers().size(); i++) racers().get(i).slot = i;
        } else {
            if (!r.finished) r.dnf = true;
            // AI 를 운전하던 방장 브라우저가 나감 (결승 뒤 결과 화면에서 나가도): 남은 봇은 미완주 → 기다리지 않고 끝
            if (id.equals(host)) { for (Racer b : ai) if (b.active()) b.dnf = true; for (Racer b : players.values()) if (b.bot && b.active()) b.dnf = true; }
        }
        rosterVersion++;
        endIfDone(now);
    }

    synchronized void tick(long now) {
        if ("loading".equals(phase)) maybeLights(now);
        if ("countdown".equals(phase) && now >= startAt) { phase = "racing"; rosterVersion++; }
        if ("racing".equals(phase)) {
            for (Racer r : players.values())
                if (r.active() && r.socket == null && r.detachedAt > 0 && now - r.detachedAt > RECONNECT_MS) {
                    r.dnf = true;
                    if (r.id.equals(host)) { for (Racer b : ai) if (b.active()) b.dnf = true; for (Racer b : players.values()) if (b.bot && b.active()) b.dnf = true; }
                }
            if (now - startAt >= durationMs()) for (Racer r : grid()) if (r.active()) r.dnf = true;
            rank();
            endIfDone(now);
        }
    }

    double progress(Racer r) {
        if (r.finished) return 1e9 - r.rank;
        return r.splits.size() * 1e6 - (r.splits.isEmpty() ? 0 : r.splits.get(r.splits.size() - 1));
    }

    private void rank() {
        List<Racer> rs = new ArrayList<>(grid());
        rs.sort(Comparator.comparingDouble((Racer r) -> r.dnf && !r.finished ? 1 : 0).thenComparingDouble(r -> -progress(r)).thenComparingInt(r -> r.slot));
        int i = 1;
        for (Racer r : rs) { if (!r.finished) r.rank = i; i++; }
    }

    private void endIfDone(long now) {
        if ("waiting".equals(phase) || "finished".equals(phase)) return;
        boolean humansDone = players.values().stream().filter(p -> p.slot >= 0 && !p.bot).noneMatch(Racer::active);
        if (!humansDone) { humansDoneAt = 0; return; }
        // 사람이 다 들어와도 아직 달리는 AI · 서버 선수는 BOT_GRACE_MS 까지 기다려 결과(시간 · 순위)에 넣는다 (2026-11-22:
        // 바로 끝내서 결승 몇 초 앞 봇이 모두 미완주로 잘렸음). 방장이 나가면 leave 가 봇을 미완주로 → 바로 끝남
        boolean botsRacing = ai.stream().anyMatch(Racer::active) || players.values().stream().anyMatch(b -> b.bot && b.active());
        if (botsRacing) {
            if (humansDoneAt == 0) humansDoneAt = now;
            if (now - humansDoneAt < BOT_GRACE_MS) return;
        }
        {
            for (Racer b : ai) if (b.active()) b.dnf = true; // 기다려도 못 들어온 AI 는 미완주
            for (Racer b : players.values()) if (b.bot && b.active()) b.dnf = true; // 서버가 대신 달리는 시연 선수도
            rank(); phase = "finished"; finishedAt = now; rosterVersion++;
        }
    }

    synchronized Map<String, Object> summary() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", id); m.put("code", code); m.put("name", name); m.put("kind", kind); m.put("tier", tier); m.put("mapId", mapId);
        boolean waiting="waiting".equals(phase);boolean companion=waiting&&!invited.contains(companionId)&&agentPool.stream().anyMatch(a->a.id().equals(companionId));
        m.put("laps", laps); m.put("players", racers().size()+(companion?1:0)+(waiting?invited.size():0)); m.put("capacity", capacity); m.put("aiFill", aiFill); m.put("aiCount", aiCount); m.put("phase", phase);
        return m;
    }

    synchronized Map<String, Object> view(UUID me, long now) {
        List<Map<String, Object>> ps = new ArrayList<>();
        List<Racer> shown = "waiting".equals(phase) ? racers() : grid();
        for (Racer r : shown) {
            Map<String, Object> p = new LinkedHashMap<>();
            p.put("key", r.key()); p.put("id", r.id); p.put("nickname", r.nickname); p.put("ai", r.bot); p.put("slot", r.slot);
            p.put("carId", r.carId); p.put("carKey", r.carKey); p.put("stats", r.stats); p.put("livery", r.livery);
            p.put("look", r.look); p.put("hideDriver", r.hideDriver);
            p.put("ready", r.ready); p.put("loaded", r.loaded); p.put("connected", r.bot || r.socket != null); p.put("left", r.left);
            p.put("sectors", r.splits.size()); p.put("lap", Math.min(laps, r.splits.size() / ref.sectors() + 1)); p.put("rank", r.rank);
            p.put("finished", r.finished); p.put("finishTime", r.finished ? r.finishTime : null); p.put("dnf", r.dnf); p.put("snaps", r.snaps);
            ps.add(p);
        }
        Map<String, Object> out = new LinkedHashMap<>(summary());
        out.put("host", host); out.put("me", me); out.put("rosterVersion", rosterVersion);
        out.put("serverTime", now); out.put("startAt", startAt);
        out.put("minPlayers", ranked() ? MIN_RANKED : aiFill ? 1 : 2);
        out.put("players", ps);
        if ("waiting".equals(phase)) {
            out.put("companions",agentPool.stream().filter(a->a.id().equals(companionId) && !invited.contains(a.id())).map(a->Map.of("id",a.id(),"nickname",a.name())).toList());
            out.put("invited",agentPool.stream().filter(a->invited.contains(a.id())).map(a->Map.of("id",a.id(),"nickname",a.name())).toList());
        }
        if (settled) out.put("results", List.copyOf(results.values()));
        return out;
    }

    /** 받은 마지막 위치들 (20Hz 로 방 전체에): [slot, x, y, z, qx, qy, qz, qw, vx, vy, vz, steer, 받은 서버 시각 ms]. */
    synchronized List<double[]> states() {
        List<double[]> out = new ArrayList<>();
        for (Racer r : grid()) {
            if (!r.placed) continue;
            out.add(new double[] { r.slot, r.x, r.y, r.z, r.q[0], r.q[1], r.q[2], r.q[3], r.v[0], r.v[1], r.v[2], r.steer, r.lastAt });
        }
        return out;
    }
}

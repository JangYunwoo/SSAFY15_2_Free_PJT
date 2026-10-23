package com.ssafy.seoulisland.racing.multi;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Random;
import java.util.UUID;

/**
 * 실시간 멀티 카트 레이스 방 하나의 정본 상태 (모든 호출은 이 객체 잠금 안).
 *
 * <ul>
 * <li>대기(waiting) → 모두 준비 + 호스트 출발 → 카운트다운 3초(countdown) → 경주(racing) → 끝(finished)</li>
 * <li>경주 중 위치는 클라이언트가 보내지만 서버가 판정한다: 순서(seq) 가 지난 것보다 작거나 같으면 버림(역순 메시지),
 * 받은 시각 간격 × 최고 속도보다 멀리 갔거나 벽 밖이면 받지 않고 마지막 자리로 되돌림(snap)</li>
 * <li>checkpoint · lap · 순위 · 완주 시각은 서버가 서버 시계로 정함. 제한 시간이 지나면 남은 사람은 DNF</li>
 * <li>연결이 끊긴 사람은 재접속 시간(20초) 동안 자리를 지킴. 지나면 DNF. 경주 중 나가면 DNF, 호스트가 나가도 경주는 계속</li>
 * <li>경주가 시작된 뒤 들어온 사람은 관전자(카트 없음)</li>
 * <li>코스는 카트 트랙(순환 · 바퀴)이나 서울섬 도로 코스(출발 → 결승 한 방향 · 같이 달리기 방) — {@link RoomCourse}</li>
 * </ul>
 */
final class KartRoomMatch {
    static final long COUNTDOWN_MS = 3000, DURATION_MS = 150_000, RECONNECT_MS = 20_000, WAIT_MS = 600_000;
    static final double SPEED_CAP = 21, BOOST_TOP = 14 * 1.5, LATENCY_S = 0.25, SLACK_M = 1.0, WALL_MARGIN = 1.0;

    final UUID id = UUID.randomUUID();
    final String name, kind, trackId;
    final int capacity;
    final long created;
    final RoomCourse track;
    final Map<UUID, Racer> players = new LinkedHashMap<>();
    final List<UUID> finishOrder = new ArrayList<>();
    // 19단계 아이템전: 상자는 트랙 길이의 20·45·70·90% 자리. 아이템은 방마다 seed 난수로 셋 중 하나를 같은 확률로
    //  (등급 · 결제 · 순위 · 차 성능은 확률에 들어가지 않음 — ITEM_ODDS 가 정본, 테스트가 고정)
    static final String[] ITEMS = {"BOOST", "SHIELD", "MISSILE"};
    static final double[] ITEM_ODDS = {1 / 3.0, 1 / 3.0, 1 / 3.0};
    static final double[] BOX_AT = {0.2, 0.45, 0.7, 0.9};
    static final long SHIELD_MS = 4000, HIT_MS = 1200;
    final Random random;
    final List<Map<String, Object>> events = new ArrayList<>();
    int eventSeq;
    UUID host;
    String phase = "waiting";
    long startAt, finishedAt;
    int rosterVersion;
    boolean settled;

    static final class Racer {
        final UUID id;
        final String nickname;
        final double factor;
        final boolean spectator;
        String socket;
        long detachedAt, lastAt;
        boolean ready, left, finished, dnf;
        int slot, lastSeq, index = -1, lap, nextGate, checkpoints, rank, snaps;
        boolean started;
        double x, z, h, v, finishTime;
        long lastGateAt, shieldUntil;
        String item;
        final Map<Integer, Integer> boxTaken = new LinkedHashMap<>(); // 상자 번호 → 마지막으로 먹은 바퀴

        Racer(UUID id, String nickname, double factor, boolean spectator, long now) {
            this.id = id; this.nickname = nickname; this.factor = factor; this.spectator = spectator; detachedAt = now;
        }

        boolean active() { return !spectator && !left && !dnf && !finished; }

        double maxSpeed(RoomCourse c) { return c.loop() ? Math.max(SPEED_CAP, BOOST_TOP * factor) : c.speedCap(); }
    }

    KartRoomMatch(String name, String kind, String trackId, int capacity, long now) {
        this(name, kind, trackId, capacity, now, new Random());
    }

    KartRoomMatch(String name, String kind, String trackId, int capacity, long now, Random random) {
        this.name = name; this.kind = kind; this.trackId = trackId; this.capacity = capacity; this.created = now;
        this.track = RoomCourse.get(trackId); this.random = random;
    }

    /** 서울섬 도로 코스 방(같이 달리기)인지 */
    boolean road() { return !track.loop(); }

    KartRoomTrack kart() { return (KartRoomTrack) track; }

    boolean items() { return "ITEM".equals(kind); }

    /** 아이템 하나 뽑기: ITEM_ODDS 만 씀 (뽑는 사람의 등급 · 결제 · 순위와 무관). */
    String roll() { return ITEMS[random.nextInt(ITEMS.length)]; }

    int boxIndex(int b) { return (int) Math.round(BOX_AT[b] * track.n()) % track.n(); }

    private void event(Map<String, Object> e, long now) {
        Map<String, Object> out = new LinkedHashMap<>(e); out.put("id", ++eventSeq); out.put("at", now);
        events.add(out); if (events.size() > 20) events.remove(0);
    }

    static void require(boolean ok, String message) {
        if (!ok) throw new IllegalArgumentException(message);
    }

    synchronized Racer join(UUID id, String nickname, double factor, long now) {
        Racer existing = players.get(id);
        if (existing != null && !existing.left) return existing;
        boolean spectate = !"waiting".equals(phase);
        require(!"finished".equals(phase), "끝난 방이에요");
        require(spectate || racers().size() < capacity, "방이 가득 찼어요");
        Racer r = new Racer(id, nickname, factor, spectate, now);
        r.slot = spectate ? -1 : racers().size();
        players.put(id, r);
        if (host == null && !spectate) host = id;
        rosterVersion++;
        return r;
    }

    List<Racer> racers() { return players.values().stream().filter(p -> !p.spectator && !p.left).toList(); }

    synchronized void attach(UUID id, String socket, long now) {
        Racer r = member(id);
        boolean live = "racing".equals(phase) || "countdown".equals(phase);
        require(!live || r.spectator || (!r.dnf && (r.socket != null || now - r.detachedAt <= RECONNECT_MS)), "재접속 시간이 끝났어요");
        r.socket = socket; r.detachedAt = 0;
    }

    synchronized void detach(UUID id, String socket, long now) {
        Racer r = players.get(id);
        if (r != null && Objects.equals(r.socket, socket)) { r.socket = null; r.detachedAt = now; }
    }

    Racer member(UUID id) {
        Racer r = players.get(id);
        require(r != null && !r.left, "방에 참가하지 않았어요");
        return r;
    }

    synchronized void ready(UUID id, boolean ready) {
        require("waiting".equals(phase), "대기 중에만 준비할 수 있어요");
        Racer r = member(id);
        require(!r.spectator, "관전 중이에요");
        r.ready = ready;
        rosterVersion++;
    }

    synchronized void start(UUID id, long now) {
        require("waiting".equals(phase), "이미 시작했어요");
        require(id.equals(host), "방장만 출발시킬 수 있어요");
        List<Racer> rs = racers();
        require(rs.size() >= 2, "2명 이상 모여야 출발해요");
        require(rs.stream().allMatch(r -> r.ready), "모두 준비해야 출발해요");
        phase = "countdown";
        startAt = now + COUNTDOWN_MS;
        int slot = 0;
        for (Racer r : rs) {
            r.slot = slot++;
            double[] p = track.gridPose(r.slot);
            r.x = p[0]; r.z = p[1]; r.h = p[2]; r.v = 0; r.lastAt = startAt; r.index = (int) track.project(r.x, r.z, -1)[0];
            r.started = road(); // 도로: 출발점에서 바로 출발 (카트는 결승선을 한 번 지나야 출발)
        }
        rosterVersion++;
    }

    /** 경주 중 위치. 반환: null = 받음/무시, 아니면 snap 메시지 내용. */
    synchronized Map<String, Object> position(UUID id, int seq, double x, double z, double h, double v, long now) {
        Racer r = players.get(id);
        if (r == null || !r.active() || !"racing".equals(phase)) return null;
        if (seq <= r.lastSeq) return null; // 늦게 온 · 같은 순서 메시지
        r.lastSeq = seq;
        if (!Double.isFinite(x) || !Double.isFinite(z) || !Double.isFinite(h) || !Double.isFinite(v)) return snap(r); // NaN 속도는 abs 비교를 빠져나가 다른 사람에게 퍼진다
        double dt = Math.max(0, (now - Math.max(r.lastAt, startAt)) / 1000.0);
        double moved = Math.hypot(x - r.x, z - r.z), allowed = r.maxSpeed(track) * (dt + LATENCY_S) + SLACK_M;
        double[] pr = track.project(x, z, r.index);
        if (moved > allowed || pr[1] > track.offTrack() || Math.abs(v) > r.maxSpeed(track) + 0.5) return snap(r);
        double px = r.x, pz = r.z;
        r.x = x; r.z = z; r.h = h; r.v = v; r.lastAt = now; r.index = (int) pr[0];
        judge(r, px, pz, now);
        if (items() && r.item == null && !r.finished) pickBox(r, now);
        return null;
    }

    // 상자 자리 근처(±3 샘플 · 중심선 3.5m 안)를 지나면 아이템 하나. 같은 상자는 한 바퀴에 한 번
    private void pickBox(Racer r, long now) {
        for (int b = 0; b < BOX_AT.length; b++) {
            int di = Math.abs(kart().wrap(r.index - boxIndex(b) + track.n() / 2) - track.n() / 2);
            if (di > 3 || track.project(r.x, r.z, r.index)[1] > 3.5) continue;
            if (Objects.equals(r.boxTaken.get(b), r.lap)) continue;
            r.boxTaken.put(b, r.lap); r.item = roll();
            event(Map.of("type", "got", "who", r.id, "item", r.item), now);
            return;
        }
    }

    /** 아이템 쓰기 (서버 이벤트로만 효과). 부스터 = 내 가속 · 방패 = 4초 막기 · 미사일 = 바로 앞 순위 한 명 1.2초 느려짐 */
    synchronized void useItem(UUID id, long now) {
        require(items(), "아이템전이 아니에요");
        require("racing".equals(phase), "경주 중에만 쓸 수 있어요");
        Racer r = member(id);
        require(r.active() && r.item != null, "가진 아이템이 없어요");
        String item = r.item; r.item = null;
        switch (item) {
            case "BOOST" -> event(Map.of("type", "boost", "who", r.id, "seconds", 1.2), now);
            case "SHIELD" -> { r.shieldUntil = now + SHIELD_MS; event(Map.of("type", "shield", "who", r.id, "seconds", SHIELD_MS / 1000.0), now); }
            default -> {
                Racer target = players.values().stream().filter(p -> p.active() && p.rank == r.rank - 1).findFirst().orElse(null);
                if (target == null) event(Map.of("type", "miss", "who", r.id), now);
                else if (target.shieldUntil > now) { target.shieldUntil = 0; event(Map.of("type", "blocked", "who", r.id, "target", target.id), now); }
                else event(Map.of("type", "hit", "who", r.id, "target", target.id, "seconds", HIT_MS / 1000.0), now);
            }
        }
    }

    private Map<String, Object> snap(Racer r) {
        r.snaps++;
        return Map.of("t", "snap", "x", r.x, "z", r.z, "h", r.h, "seq", r.lastSeq);
    }

    private void judge(Racer r, double px, double pz, long now) {
        int[] gates = track.gates();
        if (road()) { // 체크포인트를 순서대로 · 마지막 체크포인트가 결승
            if (r.nextGate < gates.length && track.crossing(gates[r.nextGate], px, pz, r.x, r.z, r.index) > 0) {
                r.nextGate++; r.checkpoints++; r.lastGateAt = now;
                if (r.nextGate == gates.length) finish(r, now);
            }
            return;
        }
        int fin = track.crossing(0, px, pz, r.x, r.z, r.index);
        if (!r.started) {
            if (fin > 0) { r.started = true; r.lastGateAt = now; }
            return;
        }
        if (r.nextGate < gates.length) {
            if (track.crossing(gates[r.nextGate], px, pz, r.x, r.z, r.index) > 0) { r.nextGate++; r.checkpoints++; r.lastGateAt = now; }
            return;
        }
        if (fin > 0) {
            r.lap++; r.nextGate = 0; r.lastGateAt = now;
            if (r.lap >= track.laps()) finish(r, now);
        }
    }

    private void finish(Racer r, long now) {
        r.finished = true; r.finishTime = Math.round((now - startAt)) / 1000.0;
        finishOrder.add(r.id); r.rank = finishOrder.size();
    }

    double progress(Racer r) {
        if (r.finished) return 1e9 - r.rank;
        if (!r.started) return -1 + (r.index < 0 ? 0 : 0.5);
        if (road()) return r.nextGate + Math.max(0, r.index) / (track.n() + 1.0); // 같은 체크포인트 사이에서는 코스를 더 간 사람이 앞
        return r.lap * (track.gates().length + 1) + r.nextGate;
    }

    synchronized void leave(UUID id, long now) {
        Racer r = players.get(id);
        if (r == null) return;
        r.socket = null; r.left = true;
        if ("waiting".equals(phase)) {
            players.remove(id);
            if (id.equals(host)) host = racers().stream().map(p -> p.id).findFirst().orElse(null); // 방장 넘김
        } else if (!r.finished && !r.spectator) r.dnf = true;
        rosterVersion++;
        endIfDone(now);
    }

    synchronized void tick(long now) {
        if ("countdown".equals(phase) && now >= startAt) phase = "racing";
        if ("racing".equals(phase)) {
            for (Racer r : players.values())
                if (r.active() && r.socket == null && r.detachedAt > 0 && now - r.detachedAt > RECONNECT_MS) r.dnf = true;
            if (now - startAt >= track.durationMs()) for (Racer r : players.values()) if (r.active()) r.dnf = true;
            endIfDone(now);
            rank();
        }
    }

    private void rank() {
        List<Racer> rs = new ArrayList<>(players.values().stream().filter(p -> !p.spectator).toList());
        rs.sort(Comparator.comparingDouble((Racer r) -> -progress(r)).thenComparingLong(r -> r.lastGateAt == 0 ? Long.MAX_VALUE : r.lastGateAt)
                .thenComparingInt(r -> r.slot));
        int i = 1;
        for (Racer r : rs) { if (!r.finished) r.rank = i; i++; }
    }

    private void endIfDone(long now) {
        if (!"racing".equals(phase) && !"countdown".equals(phase)) return;
        if (players.values().stream().noneMatch(Racer::active)) { rank(); phase = "finished"; finishedAt = now; }
    }

    synchronized Map<String, Object> summary() {
        return Map.of("id", id, "name", name, "kind", kind, "track", trackId, "game", road() ? "ROAD" : "KART", "players", racers().size(), "capacity", capacity, "phase", phase);
    }

    synchronized Map<String, Object> view(UUID me, long now) {
        List<Map<String, Object>> ps = new ArrayList<>();
        for (Racer r : players.values()) {
            if (r.left && "waiting".equals(phase)) continue;
            Map<String, Object> p = new LinkedHashMap<>();
            p.put("id", r.id); p.put("nickname", r.nickname); p.put("spectator", r.spectator); p.put("ready", r.ready); p.put("slot", r.slot);
            p.put("factor", r.factor); p.put("connected", r.socket != null); p.put("left", r.left);
            p.put("x", r.x); p.put("z", r.z); p.put("h", r.h); p.put("v", r.v);
            p.put("lap", r.lap); p.put("checkpoints", r.checkpoints); p.put("rank", r.rank);
            p.put("finished", r.finished); p.put("finishTime", r.finishTime); p.put("dnf", r.dnf);
            if (items()) { p.put("item", r.id.equals(me) ? r.item : (r.item == null ? null : "?")); p.put("shield", r.shieldUntil > now); }
            ps.add(p);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", id); out.put("name", name); out.put("kind", kind); out.put("track", trackId); out.put("game", road() ? "ROAD" : "KART"); out.put("capacity", capacity);
        out.put("phase", phase); out.put("host", host); out.put("me", me); out.put("rosterVersion", rosterVersion);
        out.put("serverTime", now); out.put("startAt", startAt);
        out.put("countdown", "countdown".equals(phase) ? Math.max(0, startAt - now) / 1000.0 : 0);
        out.put("elapsed", "racing".equals(phase) || "finished".equals(phase) ? Math.max(0, (("finished".equals(phase) ? finishedAt : now) - startAt)) / 1000.0 : 0);
        out.put("players", ps);
        if (items()) { out.put("events", List.copyOf(events)); List<Integer> boxes = new ArrayList<>(); for (int b = 0; b < BOX_AT.length; b++) boxes.add(boxIndex(b)); out.put("boxes", boxes); }
        return out;
    }
}

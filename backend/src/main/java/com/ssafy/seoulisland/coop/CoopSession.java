package com.ssafy.seoulisland.coop;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.ssafy.seoulisland.coop.CoopSettings.Point;
import com.ssafy.seoulisland.coop.CoopSettings.Site;
import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 공사 현장 한 판 (docs/designs/coop-build-quest.md).
 *
 * <pre>
 * WAITING ⇄ READY → PLAYING → FINISHED
 *    ↘                          (CANCELLED: 대기 중 모두 나감 · 오래 방치)
 * </pre>
 *
 * <p>모든 메서드는 이 객체로 잠근다. 서버 틱 · REST · 섬 소켓이 동시에 불러도 상태는 한 칸씩만 움직이고,
 * PLAYING → FINISHED 는 {@link #finish} 하나만 성공하므로 결과 · 보상 계산은 한 번만 일어난다.
 *
 * <p><b>잠금 규칙:</b> 이 객체를 잠근 채로 Island 를 부르지 않는다 (Island 는 자기 잠금을 쥔 채 여기를 부른다).
 * 보낼 메시지는 {@link #drain} 으로 꺼내서 잠금 밖에서 보낸다.
 *
 * <p>시각은 모두 호출자가 넘긴 서버 시각(ms)이다. 테스트가 시간을 직접 정할 수 있다.
 */
final class CoopSession {

    enum Status {
        WAITING, READY, PLAYING, FINISHED, CANCELLED;

        boolean open() { return this == WAITING || this == READY; }
        boolean active() { return this == WAITING || this == READY || this == PLAYING; }
    }

    /** 판 중간에 빠진 이유. 스스로 나가면 보상이 없고, 연결이 끊긴 채 유예가 지나면 그때까지 기여는 인정한다 */
    enum Left { NONE, VOLUNTARY, GRACE }

    enum Outcome { SUCCESS, TIMEOUT, ALL_LEFT }

    enum Pay { NONE, PENDING, PAID }

    /** 완공도 반영 상태 */
    enum SiteApply { NONE, PENDING, APPLIED }

    static final class Member {
        final UUID playerId;
        final String nickname;
        boolean ready;
        boolean online;
        long offlineSince;
        Left left = Left.NONE;
        int carry;
        int delivered;
        int assembled;
        double x;
        double z;
        boolean located;

        Member(UUID playerId, String nickname, long now) {
            this.playerId = playerId;
            this.nickname = nickname;
            this.offlineSince = now;
        }

        int score() { return delivered + assembled * 2; }
        boolean playing() { return left == Left.NONE; }
    }

    record Result(UUID playerId, String nickname, int score, Left left, int amount) {}

    /** 보낼 메시지. {@code to} 가 null 이면 이 판의 (나가지 않은) 모두에게 */
    record Out(UUID to, Map<String, Object> msg) {}

    private static final class Slot {
        UUID by;
        long since;
    }

    final UUID id = UUID.randomUUID();
    final Site site;
    private final CoopSettings settings;
    private final Map<UUID, Member> members = new LinkedHashMap<>();
    private final List<Out> outbox = new ArrayList<>();
    private Status status = Status.WAITING;
    private boolean dirty;
    private long touchedAt;
    private long startAt;
    private long endsAt;
    private long closedAt;
    private int startPlayers;
    private int goal;
    private int assembled;
    private int stock;
    private int nextMaterial = 1;
    /** 자재 자리마다 지금 놓인 자재 id (0 이면 빈자리) 와 다시 생길 시각 */
    private int[] spawnMaterial = new int[0];
    private long[] respawnAt = new long[0];
    private Slot[] slots = new Slot[0];
    private Outcome outcome;
    private final Map<UUID, Pay> pay = new LinkedHashMap<>();
    private List<Result> results = List.of();
    private SiteApply siteApply = SiteApply.NONE;

    CoopSession(Site site, CoopSettings settings, long now) {
        this.site = site;
        this.settings = settings;
        this.touchedAt = now;
    }

    // ---------- 조회 ----------

    synchronized Status status() { return status; }

    /** 이 사람이 아직 이 판의 (나가지 않은) 참가자인지 */
    synchronized boolean holds(UUID playerId) {
        Member m = members.get(playerId);
        return status.active() && m != null && m.playing();
    }

    synchronized boolean finishedUnsettled() {
        return status == Status.FINISHED && (pay.containsValue(Pay.PENDING) || siteApply == SiteApply.PENDING);
    }

    synchronized int delta() { return assembled; }

    synchronized SiteApply siteApply() { return siteApply; }

    /** 아직 못 준 보상 */
    synchronized List<Result> unpaid() {
        return results.stream().filter(r -> pay.get(r.playerId()) == Pay.PENDING).toList();
    }

    // ---------- 참가 · 퇴장 · 준비 ----------

    synchronized void join(UUID playerId, String nickname, boolean online, double x, double z, long now) {
        if (!status.open()) {
            throw new ApiProblem(409, "SESSION_NOT_JOINABLE", "공사가 이미 시작했어요. 끝나면 다시 참여할 수 있어요.");
        }
        if (members.containsKey(playerId)) {
            return; // 같은 사람이 E 를 두 번 누름
        }
        if (members.size() >= settings.maxPlayers()) {
            throw new ApiProblem(409, "ROOM_FULL", "일꾼이 꽉 찼어요 (" + settings.maxPlayers() + "/" + settings.maxPlayers() + ").");
        }
        Member m = new Member(playerId, nickname, now);
        m.online = online;
        m.x = x;
        m.z = z;
        m.located = true;
        members.put(playerId, m);
        touchedAt = now;
        if (status == Status.READY) {
            status = Status.WAITING; // 새 사람은 아직 준비 전
        }
        dirty = true;
    }

    /** 스스로 나가기 ({@link Left#VOLUNTARY}) 또는 연결이 끊긴 채 유예가 지남 ({@link Left#GRACE}) */
    synchronized void leave(UUID playerId, Left why, long now) {
        Member m = members.get(playerId);
        if (m == null || !m.playing()) {
            return;
        }
        touchedAt = now;
        dirty = true;
        if (status.open()) {
            members.remove(playerId);
            if (members.isEmpty()) {
                cancel(now);
                return;
            }
            if (status == Status.READY) {
                status = Status.WAITING;
            }
            checkAllReady(now);
        } else if (status == Status.PLAYING) {
            m.left = why;
            releaseHold(m);
            stock += m.carry; // 들고 있던 자재는 납품함으로 (기여 점수는 없음)
            m.carry = 0;
            if (members.values().stream().noneMatch(Member::playing)) {
                finish(Outcome.ALL_LEFT, now);
            }
        } else {
            m.left = why; // 끝난 판: 결과 화면을 닫고 나감
        }
    }

    synchronized void setReady(UUID playerId, boolean ready, long now) {
        Member m = members.get(playerId);
        if (m == null) {
            throw new ApiProblem(404, "NOT_IN_SESSION", "이 공사에 참여하고 있지 않아요.");
        }
        if (!status.open()) {
            throw new ApiProblem(409, "SESSION_NOT_WAITING", "대기 중에만 준비할 수 있어요.");
        }
        m.ready = ready;
        touchedAt = now;
        if (!ready && status == Status.READY) {
            status = Status.WAITING;
        }
        checkAllReady(now);
        dirty = true;
    }

    /** 시작은 서버만 정한다: 최소 인원 이상 · 전원 준비(끊긴 사람도 준비 상태면 포함) → 카운트다운 */
    private void checkAllReady(long now) {
        if (status == Status.WAITING && members.size() >= settings.minPlayers()
                && members.values().stream().allMatch(x -> x.ready)) {
            status = Status.READY;
            startAt = now + settings.countdownMs();
        }
    }

    // ---------- 섬 소켓 (접속 · 끊김 · 위치) ----------

    synchronized void online(UUID playerId, boolean online, long now) {
        Member m = members.get(playerId);
        if (m == null || m.online == online) {
            return;
        }
        m.online = online;
        if (!online) {
            m.offlineSince = now;
            releaseHold(m);
        }
        dirty = true;
    }

    synchronized void move(UUID playerId, double x, double z) {
        Member m = members.get(playerId);
        if (m == null) {
            return;
        }
        m.x = x;
        m.z = z;
        m.located = true;
        checkHolds();
    }

    // ---------- 판 안의 행동 ----------

    synchronized void pick(UUID playerId, int materialId, long now) {
        Member m = actor(playerId);
        if (m == null) {
            return;
        }
        if (m.carry >= settings.carryMax()) {
            deny(m, "FULL_HANDS", "손이 꽉 찼어요. 납품함에 먼저 넣어 주세요.");
            return;
        }
        int spot = -1;
        for (int i = 0; i < spawnMaterial.length; i++) {
            if (spawnMaterial[i] == materialId && materialId != 0) {
                spot = i;
            }
        }
        if (spot < 0) {
            deny(m, "TAKEN", "이미 누가 가져갔어요.");
            return;
        }
        Point p = site.spawns().get(spot);
        if (!near(m, site.x() + p.x(), site.z() + p.z())) {
            deny(m, "TOO_FAR", "조금 더 가까이 가 주세요.");
            return;
        }
        spawnMaterial[spot] = 0;
        respawnAt[spot] = now + settings.respawnMs();
        m.carry++;
        dirty = true;
    }

    synchronized void deliver(UUID playerId) {
        Member m = actor(playerId);
        if (m == null || m.carry == 0) {
            return;
        }
        if (!near(m, site.binX(), site.binZ())) {
            deny(m, "TOO_FAR", "납품함 가까이 가 주세요.");
            return;
        }
        stock += m.carry;
        m.delivered += m.carry;
        m.carry = 0;
        dirty = true;
    }

    synchronized void assembleStart(UUID playerId, int slot, long now) {
        Member m = actor(playerId);
        if (m == null) {
            return;
        }
        if (slot < 0 || slot >= slots.length) {
            return;
        }
        for (Slot s : slots) {
            if (playerId.equals(s.by)) {
                return; // 이미 다른 슬롯을 잡고 있음
            }
        }
        if (slots[slot].by != null) {
            deny(m, "SLOT_BUSY", "다른 슬롯을 써 주세요.");
            return;
        }
        Point p = site.slots().get(slot);
        if (!near(m, site.x() + p.x(), site.z() + p.z())) {
            deny(m, "TOO_FAR", "조립대 가까이 가 주세요.");
            return;
        }
        if (stock < settings.costPerAssembly()) {
            deny(m, "NO_STOCK", "자재가 부족해요. 납품함을 먼저 채워 주세요.");
            return;
        }
        stock -= settings.costPerAssembly(); // 예약: 취소하면 돌려줌
        slots[slot].by = playerId;
        slots[slot].since = now;
        dirty = true;
    }

    synchronized void assembleCancel(UUID playerId) {
        Member m = members.get(playerId);
        if (m != null) {
            releaseHold(m);
        }
    }

    // ---------- 서버 틱 · 정리 ----------

    /**
     * 0.1초마다: 카운트다운 끝 → 시작, 자재 다시 놓기, 조립 완료 판정, 목표 달성 · 시간 초과 → 끝.
     *
     * @return 이번 호출로 판이 끝났으면 true (정산해야 함)
     */
    synchronized boolean tick(long now) {
        if (status == Status.READY && now >= startAt) {
            begin(now);
        }
        if (status != Status.PLAYING) {
            return false;
        }
        for (int i = 0; i < spawnMaterial.length; i++) {
            if (spawnMaterial[i] == 0 && now >= respawnAt[i]) {
                spawnMaterial[i] = nextMaterial++;
                dirty = true;
            }
        }
        checkHolds();
        for (Slot s : slots) {
            if (s.by != null && now - s.since >= settings.holdMs()) {
                Member m = members.get(s.by);
                s.by = null;
                assembled++;
                if (m != null) {
                    m.assembled++;
                }
                dirty = true;
            }
        }
        if (assembled >= goal) {
            return finish(Outcome.SUCCESS, now);
        }
        if (now >= endsAt) {
            return finish(Outcome.TIMEOUT, now);
        }
        return false;
    }

    enum Sweep { KEEP, REMOVE }

    /**
     * 끊긴 채 유예가 지난 사람은 나간 것으로, 오래 방치된 대기 세션은 취소,
     * 끝난 판은 결과 표시 시간이 지나고 보상 · 완공도 반영이 끝나면 지운다.
     *
     * @return 이번 정리로 판이 끝났으면 (전원 이탈) 정산이 필요하므로 {@link #finishedUnsettled} 로 확인
     */
    synchronized Sweep sweep(long now) {
        if (status.active()) {
            for (Member m : List.copyOf(members.values())) {
                if (m.playing() && !m.online && now - m.offlineSince > settings.graceMs()) {
                    leave(m.playerId, Left.GRACE, now);
                    if (!status.active()) {
                        break;
                    }
                }
            }
        }
        if (status.open() && now - touchedAt > settings.idleTtlMs()) {
            cancel(now);
        }
        boolean closed = status == Status.FINISHED || status == Status.CANCELLED;
        if (closed && now - closedAt > settings.resultTtlMs() && !finishedUnsettled()) {
            return Sweep.REMOVE;
        }
        return Sweep.KEEP;
    }

    // ---------- 정산 표시 ----------

    synchronized void paid(UUID playerId, long coinBalance) {
        Result r = results.stream().filter(x -> x.playerId().equals(playerId)).findFirst().orElseThrow();
        paid(playerId, r.amount(), coinBalance);
    }

    /** granted = 실제로 준 코인 (하루 게임 보상 한도로 계산값보다 적을 수 있음). 결과 화면 · 알림 모두 이 값을 보여 준다 */
    synchronized void paid(UUID playerId, int granted, long coinBalance) {
        if (pay.get(playerId) != Pay.PENDING) {
            return;
        }
        pay.put(playerId, Pay.PAID);
        results = results.stream()
                .map(x -> x.playerId().equals(playerId) ? new Result(x.playerId(), x.nickname(), x.score(), x.left(), granted) : x)
                .toList();
        outbox.add(new Out(playerId, Map.of("t", "coop.reward", "amount", granted, "coinBalance", coinBalance)));
        dirty = true;
    }

    synchronized void siteApplied() {
        if (siteApply == SiteApply.PENDING) {
            siteApply = SiteApply.APPLIED;
        }
    }

    // ---------- 메시지 ----------

    /** 잠금 안에서 쌓인 메시지를 꺼낸다. 바뀐 게 있으면 모두에게 새 상황판 한 장 */
    synchronized List<Out> drain(long now) {
        List<Out> out = new ArrayList<>(outbox);
        outbox.clear();
        if (dirty) {
            dirty = false;
            out.add(new Out(null, Map.of("t", "coop", "session", view(now))));
        }
        return out;
    }

    /** 메시지를 받을 사람: 나가지 않은 참가자 (끝난 판은 결과를 보는 사람 모두) */
    synchronized List<UUID> audience() {
        return members.values().stream().filter(Member::playing).map(m -> m.playerId).toList();
    }

    synchronized Map<String, Object> view(long now) {
        Map<String, Object> v = new LinkedHashMap<>();
        v.put("sessionId", id);
        v.put("siteId", site.id());
        v.put("status", status.name());
        v.put("serverNow", now);
        v.put("minPlayers", settings.minPlayers());
        v.put("maxPlayers", settings.maxPlayers());
        if (status == Status.READY) {
            v.put("startAt", startAt);
        }
        List<Map<String, Object>> players = new ArrayList<>();
        for (Member m : members.values()) {
            Map<String, Object> p = new LinkedHashMap<>();
            p.put("playerId", m.playerId);
            p.put("nickname", m.nickname);
            p.put("ready", m.ready);
            p.put("online", m.online);
            p.put("left", m.left.name());
            p.put("carry", m.carry);
            p.put("score", m.score());
            if (!m.online && m.playing() && status.active()) {
                p.put("graceEndsAt", m.offlineSince + settings.graceMs());
            }
            players.add(p);
        }
        v.put("players", players);
        if (status == Status.PLAYING || status == Status.FINISHED) {
            v.put("endsAt", endsAt);
            v.put("goal", goal);
            v.put("assembled", assembled);
            v.put("stock", stock);
        }
        if (status == Status.PLAYING) {
            List<Map<String, Object>> mats = new ArrayList<>();
            for (int i = 0; i < spawnMaterial.length; i++) {
                if (spawnMaterial[i] != 0) {
                    Point p = site.spawns().get(i);
                    mats.add(Map.of("id", spawnMaterial[i], "x", site.x() + p.x(), "z", site.z() + p.z()));
                }
            }
            v.put("materials", mats);
            List<Map<String, Object>> sv = new ArrayList<>();
            for (int i = 0; i < slots.length; i++) {
                Map<String, Object> s = new LinkedHashMap<>();
                s.put("slot", i);
                s.put("by", slots[i].by);
                s.put("since", slots[i].by == null ? null : slots[i].since);
                s.put("holdMs", settings.holdMs());
                sv.add(s);
            }
            v.put("slots", sv);
        }
        if (status == Status.FINISHED) {
            v.put("outcome", outcome.name());
            v.put("delta", assembled);
            v.put("results", results.stream().map(r -> {
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("playerId", r.playerId());
                m.put("nickname", r.nickname());
                m.put("score", r.score());
                m.put("left", r.left().name());
                m.put("amount", r.amount());
                m.put("pay", pay.get(r.playerId()).name());
                return m;
            }).toList());
        }
        return v;
    }

    // ---------- 안쪽 ----------

    private void begin(long now) {
        status = Status.PLAYING;
        touchedAt = now;
        startPlayers = members.size();
        goal = settings.perPlayerGoal() * startPlayers;
        endsAt = now + settings.durationMs();
        int spots = Math.min(site.spawns().size(), 3 * startPlayers);
        spawnMaterial = new int[spots];
        respawnAt = new long[spots];
        for (int i = 0; i < spots; i++) {
            spawnMaterial[i] = nextMaterial++;
        }
        slots = new Slot[site.slots().size()];
        for (int i = 0; i < slots.length; i++) {
            slots[i] = new Slot();
        }
        dirty = true;
    }

    /** PLAYING → FINISHED. 이미 끝났으면 아무것도 안 하고 false */
    private boolean finish(Outcome why, long now) {
        if (status != Status.PLAYING) {
            return false;
        }
        for (Member m : members.values()) {
            releaseHold(m);
        }
        status = Status.FINISHED;
        outcome = why;
        closedAt = now;
        touchedAt = now;
        results = settle(why);
        for (Result r : results) {
            pay.put(r.playerId(), r.amount() > 0 ? Pay.PENDING : Pay.NONE);
        }
        siteApply = assembled > 0 ? SiteApply.PENDING : SiteApply.NONE;
        dirty = true;
        return true;
    }

    /**
     * 보상: 기여(납품 1 · 조립 2)가 있고 스스로 나가지 않은 사람에게 기본 + 기여 비율 보너스.
     * 분모는 보상 대상자 점수 합, 소수점 버림, 상한을 넘은 몫은 버린다. 실패하면 보너스 절반만.
     */
    private List<Result> settle(Outcome why) {
        List<Member> eligible = members.values().stream()
                .filter(m -> m.left != Left.VOLUNTARY && m.score() > 0).toList();
        long total = eligible.stream().mapToLong(Member::score).sum();
        List<Result> out = new ArrayList<>();
        for (Member m : members.values()) {
            int amount = 0;
            if (eligible.contains(m)) {
                amount = reward(why == Outcome.SUCCESS, m.score(), total, settings);
            }
            out.add(new Result(m.playerId, m.nickname, m.score(), m.left, amount));
        }
        return List.copyOf(out);
    }

    static int reward(boolean success, int score, long total, CoopSettings s) {
        if (score <= 0 || total <= 0) {
            return 0;
        }
        int bonus = (int) Math.min((long) s.bonusPool() * score / total, s.bonusCap());
        return success ? s.baseReward() + bonus : bonus / 2;
    }

    private void cancel(long now) {
        status = Status.CANCELLED;
        closedAt = now;
        dirty = true;
    }

    private Member actor(UUID playerId) {
        Member m = members.get(playerId);
        return status == Status.PLAYING && m != null && m.playing() ? m : null;
    }

    private boolean near(Member m, double x, double z) {
        return m.located && Math.hypot(m.x - x, m.z - z) <= settings.reach() + settings.slack();
    }

    /** 조립 중인 사람이 슬롯에서 벗어나면 취소 (클라이언트가 취소를 안 보내도) */
    private void checkHolds() {
        for (int i = 0; i < slots.length; i++) {
            Slot s = slots[i];
            if (s.by == null) {
                continue;
            }
            Member m = members.get(s.by);
            Point p = site.slots().get(i);
            if (m == null || !near(m, site.x() + p.x(), site.z() + p.z())) {
                free(s);
            }
        }
    }

    private void releaseHold(Member m) {
        for (Slot s : slots) {
            if (m.playerId.equals(s.by)) {
                free(s);
            }
        }
    }

    private void free(Slot s) {
        s.by = null;
        stock += settings.costPerAssembly();
        dirty = true;
    }

    private void deny(Member m, String code, String message) {
        outbox.add(new Out(m.playerId, Map.of("t", "coop.denied", "code", code, "message", message)));
    }
}

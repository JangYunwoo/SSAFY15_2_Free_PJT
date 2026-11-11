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

    enum Outcome { SUCCESS, TIMEOUT, ALL_LEFT, SHIFT_COMPLETE }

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
        int picked;
        int perfect;
        int good;
        int misses;
        int boostUsed;
        int completedUnits;
        long leftAt;
        double x;
        double z;
        boolean located;
        double yaw;
        long movedAt;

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
        long holdMs;
        long timingMs;
        boolean hit;
        int point;
        int task;
        int stock;
        final Map<UUID,Integer> deliveries=new LinkedHashMap<>();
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
    private int combo;
    private long comboExpiresAt;
    private boolean roofPhase;
    private double roofWorkMs;
    private long roofTickAt;
    private int boostCharges;
    private long boostSince;
    private long boostUntil;
    private static final long ROOF_LIFT_MS = 6_000;
    private static final long COMBO_WINDOW_MS = 25_000;
    private int shiftMinutes;
    private int completedRounds;
    private long completedAt;
    private long wageBroadcastAt;
    private int nextMaterial = 1;
    /** 자재 자리마다 지금 놓인 자재 id (0 이면 빈자리) 와 다시 생길 시각 */
    private int[] spawnMaterial = new int[0];
    private long[] respawnAt = new long[0];
    private Slot[] slots = new Slot[0];
    private Outcome outcome;
    private final Map<UUID, Pay> pay = new LinkedHashMap<>();
    private List<Result> results = List.of();
    private SiteApply siteApply = SiteApply.NONE;

    private final boolean team;
    private final boolean labGame;
    private CoopConstructionLab lab;
    private static final List<String> TEAM_STAGES=List.of("기초 공사","하부 철골","상부 철골","유리 외벽","지붕 조립","지붕 설치");

    CoopSession(Site site, CoopSettings settings, long now) {
        this(site,settings,now,false);
    }

    CoopSession(Site site, CoopSettings settings, long now,boolean team) {
        this(site,settings,now,team,false);
    }
    CoopSession(Site site, CoopSettings settings, long now, boolean team, boolean labGame) {
        this.site = site;
        this.settings = settings;
        this.touchedAt = now;
        this.team=team;
        this.labGame=team&&labGame;
    }
    synchronized boolean team(){return team;}
    synchronized boolean labGame(){return labGame;}
    synchronized void labInput(UUID player, tools.jackson.databind.JsonNode input, long now) {
        Member m=actor(player);
        if(!labGame||lab==null||m==null)return;
        if(lab.input(player,input,now)&&!input.path("action").asText("").isEmpty())dirty=true;
    }
    private void labCredit(CoopConstructionLab.Credit credit) {
        Member m=members.get(credit.player());if(m==null)return;
        switch(credit.kind()){
            case "picked" -> m.picked+=credit.amount();
            case "delivered" -> {m.delivered+=credit.amount();m.completedUnits+=credit.amount();}
            case "assembled" -> {m.assembled+=credit.amount();m.completedUnits+=credit.amount()*2;}
            case "perfect" -> m.perfect+=credit.amount();
            case "good" -> m.good+=credit.amount();
            case "miss" -> m.misses+=credit.amount();
            default -> { }
        }
    }
    private int minimumPlayers(){return team?Math.max(2,settings.minPlayers()):settings.minPlayers();}
    private List<String> stageNames(){return team?TEAM_STAGES:CoopShifts.stages(shiftMinutes);}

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

    /** 한 판의 건설 모습. 누적 기여 원장과 분리하고 종료 6초 뒤에는 빈 터로 돌린다. */
    synchronized Map<String, Object> construction(long now) {
        boolean visible = status == Status.PLAYING || status == Status.FINISHED
                && (outcome == Outcome.SUCCESS || outcome == Outcome.SHIFT_COMPLETE && completedRounds>0) && now < closedAt + 6_000;
        Map<String, Object> v = new LinkedHashMap<>();
        v.put("sessionId", id);
        v.put("serverNow", now);
        v.put("status", visible ? status.name() : "IDLE");
        v.put("assembled", visible ? assembled : 0);
        v.put("goal", visible ? goal : 0);
        v.put("resetAt", status == Status.FINISHED ? closedAt + 6_000 : completedAt>0?completedAt+6_000:0L);
        v.put("slots", status == Status.PLAYING ? view(now).get("slots") : List.of());
        v.put("skillGame",settings.skillGame());v.put("phase",phase());
        v.put("roofProgress",Math.min(1,roofWorkMs/roofTarget()));
        v.put("boostUntil",boostUntil);
        if(team){v.put("team",true);v.put("buildStage",stageView());v.put("buildStages",stageNames());}
        return v;
    }

    synchronized SiteApply siteApply() { return siteApply; }

    /** 공통 숙련 경험치를 이미 넘긴 참가자 (재시도 때 다시 부르지 않게. DB UNIQUE 가 최종 방어) */
    private final java.util.Set<UUID> xpDone = new java.util.HashSet<>();

    /** 결과가 나왔지만 아직 경험치를 넘기지 않은 참가자 */
    synchronized List<Result> xpPending() {
        return results.stream().filter(r -> !xpDone.contains(r.playerId())).toList();
    }

    synchronized void xpDone(UUID playerId) {
        xpDone.add(playerId);
    }

    private boolean ledgerDone;

    /** 개인 기여 원장(coop_session_results)에 아직 안 남긴 판 결과. 판이 끝나기 전에는 비어 있다 */
    synchronized List<Result> ledgerPending() {
        return ledgerDone || outcome == null ? List.of() : results;
    }

    synchronized void ledgerDone() {
        ledgerDone = true;
    }

    /** 판 결과 (아직 안 끝났으면 null — 교대 중 먼저 나간 사람은 TIMEOUT 처럼 패배로 본다) */
    synchronized Outcome outcome() {
        return outcome;
    }

    /** 실제로 일한 시간(초): 시작 ~ 나간 때 또는 끝난 때 */
    synchronized Double playedSeconds(UUID playerId) {
        Member m = members.get(playerId);
        if (m == null || startAt <= 0) return null;
        long end = m.leftAt > 0 ? m.leftAt : closedAt > 0 ? closedAt : 0;
        return end > startAt ? (end - startAt) / 1000.0 : null;
    }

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
        m.x = site.x();
        m.z = site.z() + 2.8;
        m.movedAt = now;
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
        if(lab!=null)lab.online(playerId,false);
        Member m = members.get(playerId);
        if (m == null || !m.playing()) {
            return;
        }
        if(status==Status.PLAYING&&shiftMinutes>0&&now>=endsAt){finishShift();return;}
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
            m.leftAt=why==Left.GRACE?m.offlineSince:now;
            releaseHold(m);
            // 운반 중 이탈한 자재는 스폰 자리에서 다시 보충된다. 원격 납품으로 인정하지 않는다.
            m.carry = 0;
            if(shiftMinutes>0){
                int amount=shiftPay(m,now,false).total();
                List<Result> next=new ArrayList<>(results);next.add(new Result(m.playerId,m.nickname,m.score(),m.left,amount));results=List.copyOf(next);
                pay.putIfAbsent(m.playerId,amount>0?Pay.PENDING:Pay.NONE);
            }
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

    synchronized void selectShift(UUID playerId,int minutes,long now){
        if(team)throw new ApiProblem(409,"TEAM_FIXED_STAGES","협동 공사는 6단계 완공 방식으로 진행해요.");
        CoopShifts.validate(minutes);
        if(!status.open())throw new ApiProblem(409,"SHIFT_ALREADY_STARTED","근무가 시작된 뒤에는 시간을 바꿀 수 없어요.");
        if(members.isEmpty()||!members.keySet().iterator().next().equals(playerId))throw new ApiProblem(403,"HOST_ONLY","방장만 근무 시간을 선택할 수 있어요.");
        if(shiftMinutes==minutes)return;
        shiftMinutes=minutes;members.values().forEach(m->m.ready=false);status=Status.WAITING;startAt=0;touchedAt=now;dirty=true;
    }

    /** 시작은 서버만 정한다: 최소 인원 이상 · 전원 준비(끊긴 사람도 준비 상태면 포함) → 카운트다운 */
    private void checkAllReady(long now) {
        if (status == Status.WAITING && members.size() >= minimumPlayers()
                && members.values().stream().allMatch(x -> x.ready)) {
            status = Status.READY;
            startAt = now + settings.countdownMs();
        }
    }

    // ---------- 섬 소켓 (접속 · 끊김 · 위치) ----------

    synchronized void online(UUID playerId, boolean online, long now) {
        if(lab!=null)lab.online(playerId,online);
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

    /** 작업장 전용 위치. 섬의 위치 패킷과 분리하고 범위·이동 속도를 검사한다. */
    synchronized Map<String, Object> workshopMove(UUID playerId, double x, double z, double yaw, long now) {
        if(labGame)return null;
        Member m = members.get(playerId);
        if (m == null || !m.online || !m.playing() || !status.active()
                || (completedAt>0 && now<completedAt+6_000)
                || (shiftMinutes>0 && status==Status.PLAYING && now>=endsAt)
                || !Double.isFinite(x) || !Double.isFinite(z) || !Double.isFinite(yaw)
                || Math.abs(x-site.x()) > 5 || Math.abs(z-site.z()) > 4.5) return null;
        double seconds = Math.max(0, Math.min(2, (now-m.movedAt)/1000.0));
        if (Math.hypot(x-m.x,z-m.z) > seconds*2.5+.35) return null;
        move(playerId,x,z);m.yaw=yaw;m.movedAt=now;
        return Map.of("t","coop.pose","sessionId",id,"playerId",playerId,"x",x,"z",z,"yaw",yaw);
    }

    // ---------- 판 안의 행동 ----------

    synchronized void pick(UUID playerId, int materialId, long now) {
        if(labGame)return;
        if(shiftMinutes>0&&now>=endsAt)return;
        if(roofPhase)return;
        Member m = actor(playerId);
        if (m == null) {
            return;
        }
        if (m.carry >= settings.carryMax()) {
            deny(m, "FULL_HANDS", "손이 꽉 찼어요. 필요한 작업 지점으로 가져가 주세요.");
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
        m.picked++;
        dirty = true;
    }

    synchronized void deliver(UUID playerId, int slot, int task) {
        if(labGame)return;
        if (roofPhase) return;
        Member m = actor(playerId);
        if (m == null || m.carry == 0) {
            return;
        }
        if (slot < 0 || slot >= slots.length) return;
        Slot target=slots[slot];
        if (task != target.task) { deny(m,"TASK_CHANGED","다음 작업 위치로 이동해 주세요.");return; }
        Point point=site.slots().get(target.point);
        if (!near(m,site.x()+point.x(),site.z()+point.z())) {
            deny(m, "TOO_FAR", "자재가 필요한 작업 지점으로 가져가 주세요.");
            return;
        }
        if(target.by!=null) { deny(m,"SLOT_BUSY","지금 조립 중인 작업 지점이에요.");return; }
        int count=Math.min(m.carry,settings.costPerAssembly()-target.stock);
        if(count<=0) { deny(m,"STOCK_FULL","이 작업 지점의 자재는 충분해요.");return; }
        target.stock += count;
        target.deliveries.merge(playerId,count,Integer::sum);
        m.delivered += count;
        m.carry -= count;
        dirty = true;
    }

    synchronized void assembleStart(UUID playerId, int slot, long now) {
        assembleStart(playerId, slot, slot >= 0 && slot < slots.length ? slots[slot].task : -1, now);
    }

    synchronized void assembleStart(UUID playerId, int slot, int task, long now) {
        if(labGame)return;
        if(shiftMinutes>0&&now>=endsAt)return;
        Member m = actor(playerId);
        if (m == null) {
            return;
        }
        if (slot < 0 || slot >= slots.length) {
            return;
        }
        if ((movingTasks()||settings.skillGame()) && task != slots[slot].task) {
            deny(m, "TASK_CHANGED", "다음 작업 위치로 이동해 주세요.");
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
        Point p = slotPoint(slots[slot]);
        if (!near(m, site.x() + p.x(), site.z() + p.z())) {
            deny(m, "TOO_FAR", "조립대 가까이 가 주세요.");
            return;
        }
        if (slots[slot].stock < required()) {
            deny(m, "NO_STOCK", "이 작업 지점으로 자재를 먼저 가져와 주세요.");
            return;
        }
        slots[slot].stock -= required(); // 같은 작업 지점에 예약: 취소하면 반환
        slots[slot].by = playerId;
        slots[slot].since = now;
        // 시작 시 확정한다. 다른 일꾼이 완료하거나 콤보가 끝나도 진행 중 게이지는 바뀌지 않는다.
        int chain = now < comboExpiresAt ? combo : 0;
        slots[slot].holdMs = Math.max(1, Math.round(settings.holdMs() * (1 - Math.min(3, chain) * .1)));
        slots[slot].timingMs=slots[slot].holdMs;
        slots[slot].hit=false;
        dirty = true;
    }

    /** 판정 시각과 작업 토큰은 서버가 검증한다. 중복 타격은 한 번만 반영한다. */
    synchronized void assembleHit(UUID playerId,int slot,int task,long now) {
        if(labGame)return;
        if(shiftMinutes>0&&now>=endsAt)return;
        Member m=actor(playerId);
        if(m==null||!settings.skillGame()||roofPhase||slot<0||slot>=slots.length)return;
        Slot s=slots[slot];
        if(!playerId.equals(s.by)||s.task!=task||s.hit)return;
        checkHolds();if(!playerId.equals(s.by))return;
        double progress=(double)(now-s.since)/s.timingMs;
        String grade=progress>=.38&&progress<=.62?"PERFECT":progress>=.2&&progress<=.8?"GOOD":"MISS";
        if("MISS".equals(grade)){m.misses++;free(s);combo=0;comboExpiresAt=0;}
        else{
            if("PERFECT".equals(grade)){m.perfect++;boostCharges=Math.min(2,boostCharges+1);}else m.good++;
            s.hit=true;s.holdMs=now-s.since+("PERFECT".equals(grade)?250:800);dirty=true;
        }
        outbox.add(new Out(playerId,Map.of("t","coop.timing","grade",grade)));
    }

    synchronized void assembleCancel(UUID playerId) {
        Member m = members.get(playerId);
        if (m != null) {
            releaseHold(m);
        }
    }

    /** 지붕 작업 중인 일꾼만 팀 공용 지원을 쓸 수 있다. 중복 요청은 활성 구간에서 무시한다. */
    synchronized void boost(UUID playerId,long now){
        if(labGame)return;
        if(shiftMinutes>0&&now>=endsAt)return;
        Member member=actor(playerId);
        if(member==null||!roofPhase||boostCharges<=0||now<boostUntil)return;
        checkHolds();
        if(java.util.Arrays.stream(slots).noneMatch(s->playerId.equals(s.by)))return;
        advanceRoof(now); // 이전 지원 구간의 남은 시간도 새 지원으로 덮기 전에 반영한다.
        if(roofWorkMs>=roofTarget())return;
        boostCharges--;member.boostUsed++;boostSince=now;boostUntil=now+2000;dirty=true;
        outbox.add(new Out(null,Map.of("t","coop.boosted")));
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
        if(labGame&&lab!=null){
            if(lab.tick(now))dirty=true;
            assembled=lab.total();
            if(lab.done())return finish(Outcome.SUCCESS,now);
            if(now>=endsAt)return finish(Outcome.TIMEOUT,now);
            return false;
        }
        if(shiftMinutes>0&&now>=endsAt)return finishShift();
        if(shiftMinutes>0&&now-wageBroadcastAt>=1000){wageBroadcastAt=now;dirty=true;}
        if(completedAt>0)return false; // 한 근무는 한 건물만: 완공 상태를 유지하고 만기에 정산한다.
        for (int i = 0; i < spawnMaterial.length; i++) {
            if (spawnMaterial[i] == 0 && now >= respawnAt[i]) {
                spawnMaterial[i] = nextMaterial++;
                dirty = true;
            }
        }
        checkHolds();
        if (roofPhase) {
            advanceRoof(now);
            if(roofWorkMs>=roofTarget()){
                completeBuilding(now);
                if(shiftMinutes>0)return false;
                return finish(Outcome.SUCCESS,now);
            }
            if(now>=endsAt)return finish(Outcome.TIMEOUT,now);
            return false;
        }
        if (combo > 0 && now >= comboExpiresAt) {
            combo = 0;
            comboExpiresAt = 0;
            dirty = true;
        }
        for (Slot s : slots) {
            if (s.by != null && now - s.since >= s.holdMs) {
                if(settings.skillGame()&&!s.hit){
                    UUID who=s.by;Member worker=members.get(who);if(worker!=null)worker.misses++;
                    free(s);combo=0;comboExpiresAt=0;
                    outbox.add(new Out(who,Map.of("t","coop.timing","grade","MISS")));continue;
                }
                int previousStage=stageIndex();
                Member m = members.get(s.by);
                s.by = null;
                assembled++;
                combo = Math.min(4, combo + 1);
                comboExpiresAt = now + COMBO_WINDOW_MS;
                if (movingTasks()) {
                    Point previous = site.slots().get(s.point);
                    int next = (s.point + 3) % site.slots().size();
                    for (int j = 0; j < site.slots().size(); j++) {
                        final int candidate = next;
                        boolean used = java.util.Arrays.stream(slots).anyMatch(other -> other != s && other.point == candidate);
                        Point target = site.slots().get(next);
                        if (!used && Math.hypot(target.x() - previous.x(), target.z() - previous.z()) > settings.reach() + settings.slack() + .2) break;
                        next = (next + 1) % site.slots().size();
                    }
                    s.point = next;
                    s.task++;
                }
                if (m != null) {
                    m.assembled++;
                    m.completedUnits+=2;
                }
                for(var contribution:s.deliveries.entrySet()){
                    Member courier=members.get(contribution.getKey());
                    if(courier!=null&&courier.playing())courier.completedUnits+=contribution.getValue();
                }
                s.deliveries.clear();
                dirty = true;
                if(settings.skillGame()&&assembled>=goal-1){beginRoof(now);break;}
                if((team||shiftMinutes>0)&&stageIndex()!=previousStage){advanceStage();break;}
            }
        }
        if (assembled >= goal) {
            if(shiftMinutes>0){
                completeBuilding(now);return false;
            }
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
        v.put("siteX",site.x());v.put("siteZ",site.z());
        v.put("workshopScale",4);v.put("reach",settings.reach());
        v.put("carryMax",settings.carryMax());v.put("costPerAssembly",settings.costPerAssembly());
        v.put("status", status.name());
        v.put("skillGame",settings.skillGame());v.put("phase",phase());
        v.put("shiftMinutes",shiftMinutes);v.put("shiftPlans",CoopShifts.plans());v.put("completedRounds",completedRounds);
        if(!members.isEmpty())v.put("hostId",members.keySet().iterator().next());
        if(completedAt>0){v.put("resetAt",completedAt+6000);v.put("tourEndsAt",completedAt+6000);}
        v.put("team",team);v.put("labGame",labGame);
        if(lab!=null){
            v.put("lab",lab.view());
            v.put("buildStage",Map.of("index",lab.teamStage(),"count",6,"name",TEAM_STAGES.get(lab.teamStage()),"completed",lab.total(),"total",13,"progress",lab.total()/13.0));
        }
        if(team||shiftMinutes>0){v.put("buildStages",stageNames());if(lab==null)v.put("buildStage",stageView());}
        v.put("roofProgress",Math.min(1,roofWorkMs/roofTarget()));
        v.put("roofTargetMs",roofTarget());
        v.put("boostCharges",boostCharges);v.put("boostUntil",boostUntil);
        v.put("serverNow", now);
        v.put("minPlayers", minimumPlayers());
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
            p.put("picked",m.picked);p.put("delivered",m.delivered);p.put("assembled",m.assembled);
            p.put("perfect",m.perfect);p.put("good",m.good);p.put("misses",m.misses);p.put("boostUsed",m.boostUsed);
            p.put("completedUnits",m.completedUnits);
            if(shiftMinutes>0){
                CoopShifts.Pay wage=shiftPay(m,status==Status.FINISHED?closedAt:now,status==Status.FINISHED&&outcome==Outcome.SHIFT_COMPLETE&&m.left==Left.NONE);
                p.put("earnedBase",wage.base());p.put("estimatedPay",wage.total());
                p.put("projectedPay",shiftPay(m,endsAt,true).total());
            }
            p.put("x",m.x);p.put("z",m.z);p.put("yaw",m.yaw);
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
            v.put("combo", combo);
            v.put("comboExpiresAt", comboExpiresAt);
            v.put("stock", java.util.Arrays.stream(slots).mapToInt(s -> s.stock).sum());
        }
        if(status==Status.PLAYING&&completedAt>0){v.put("materials",List.of());v.put("slots",List.of());}
        if (status == Status.PLAYING && completedAt==0 && lab==null) {
            List<Map<String, Object>> mats = new ArrayList<>();
            for (int i = 0; i < spawnMaterial.length; i++) {
                if (spawnMaterial[i] != 0 && !roofPhase) {
                    Point p = site.spawns().get(i);
                    mats.add(Map.of("id", spawnMaterial[i], "x", site.x() + p.x(), "z", site.z() + p.z()));
                }
            }
            v.put("materials", mats);
            List<Map<String, Object>> sv = new ArrayList<>();
            for (int i = 0; i < slots.length; i++) {
                Map<String, Object> s = new LinkedHashMap<>();
                s.put("slot", i);
                Point point = slotPoint(slots[i]);
                s.put("x", site.x() + point.x());
                s.put("z", site.z() + point.z());
                s.put("task", slots[i].task);
                s.put("stock", slots[i].stock);
                s.put("required",required());
                s.put("by", slots[i].by);
                s.put("since", slots[i].by == null ? null : slots[i].since);
                s.put("holdMs", slots[i].by == null ? settings.holdMs() : slots[i].holdMs);
                s.put("timingMs",slots[i].timingMs);s.put("hit",slots[i].hit);
                sv.add(s);
            }
            v.put("slots", sv);
        }
        if (status == Status.FINISHED) {
            v.put("resetAt", outcome == Outcome.SUCCESS || completedRounds>0 ? closedAt + 6_000 : 0L);
            v.put("outcome", outcome.name());
            v.put("delta", delta());
        }
        if(!results.isEmpty()){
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
        if(settings.skillGame())goal=Math.max(3,Math.min(6,goal));
        if(shiftMinutes>0)goal=CoopShifts.workGoal(shiftMinutes,startPlayers,site.slots().size())+(settings.skillGame()?1:0);
        if(team)goal=5*Math.max(2,startPlayers)+(settings.skillGame()?1:0);
        endsAt = now + (shiftMinutes>0?shiftMinutes*60_000L:settings.durationMs());
        if(team)endsAt=now+Math.max(600_000L,settings.durationMs());
        startAt=now;
        initializeWork(now);
        if(labGame){goal=13;lab=new CoopConstructionLab(new ArrayList<>(members.values()),now,id.getMostSignificantBits(),this::labCredit);}
        dirty=true;
    }

    private void initializeWork(long now){
        boostCharges=0;boostUntil=0;combo=0;comboExpiresAt=0;
        int spots = Math.min(site.spawns().size(), Math.max(6, 3 * startPlayers));
        spawnMaterial = new int[spots];
        respawnAt = new long[spots];
        for (int i = 0; i < spots; i++) {
            spawnMaterial[i] = nextMaterial++;
        }
        slots = new Slot[Math.min(2, site.slots().size())];
        for (int i = 0; i < slots.length; i++) {
            slots[i] = new Slot();
            slots[i].point = movingTasks() ? i * site.slots().size() / slots.length : i;
            if(shiftMinutes>0)slots[i].task=(completedRounds+1)*10_000+i;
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
            pay.putIfAbsent(r.playerId(), r.amount() > 0 ? Pay.PENDING : Pay.NONE);
        }
        siteApply = delta() > 0 ? SiteApply.PENDING : SiteApply.NONE;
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
            Result earlier=results.stream().filter(r->r.playerId().equals(m.playerId)).findFirst().orElse(null);
            if(shiftMinutes>0){
                amount=earlier!=null?earlier.amount():shiftPay(m,closedAt,why==Outcome.SHIFT_COMPLETE&&m.left==Left.NONE).total();
            }else if (eligible.contains(m)) {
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
        return status == Status.PLAYING && completedAt==0 && m != null && m.online && m.playing() ? m : null;
    }

    private String phase(){return completedAt>0?"CELEBRATE":roofPhase?"ROOF":"BUILD";}
    private long roofTarget(){return ROOF_LIFT_MS*Math.max(1,shiftMinutes);}
    private int normalGoal(){return Math.max(1,goal-(settings.skillGame()?1:0));}
    private int stageIndex(){
        if(!team&&shiftMinutes<=0)return 0;
        int count=stageNames().size();
        if(roofPhase||completedAt>0)return count-1;
        int building=count-(settings.skillGame()?1:0);
        return Math.min(building-1,assembled*building/normalGoal());
    }
    private Map<String,Object> stageView(){
        List<String> names=stageNames();int index=stageIndex();
        int building=names.size()-(settings.skillGame()?1:0);
        int start=(int)Math.ceil(index*(double)normalGoal()/building),end=(int)Math.ceil((index+1.0)*normalGoal()/building);
        boolean roof=roofPhase||completedAt>0;
        return Map.of("index",index,"count",names.size(),"name",names.get(index),"completed",roof?(completedAt>0?1:0):Math.max(0,assembled-start),"total",roof?1:end-start,
                "progress",completedAt>0?1.0:roofPhase?Math.min(1,roofWorkMs/roofTarget()):(double)Math.max(0,assembled-start)/Math.max(1,end-start));
    }
    private void advanceStage(){
        // 새 공정에서도 기존 건물·기여·운반 자재·크레인 지원은 유지한다.
        for(Member member:members.values())releaseHold(member);
        for(Slot slot:slots){slot.task+=10_000;if(movingTasks())slot.point=(slot.point+1)%site.slots().size();}
        dirty=true;
    }
    private void completeBuilding(long now){
        if(completedAt>0)return;
        if(roofPhase)for(Slot slot:slots)if(slot.by!=null){Member worker=members.get(slot.by);if(worker!=null){worker.assembled++;worker.completedUnits+=2;}}
        assembled=goal;completedRounds=1;completedAt=now;
        for(Member member:members.values())releaseHold(member);
        dirty=true;
    }
    private boolean finishShift(){
        if(roofPhase&&completedAt==0){checkHolds();advanceRoof(endsAt);if(roofWorkMs>=roofTarget())completeBuilding(endsAt);}
        return finish(Outcome.SHIFT_COMPLETE,endsAt);
    }
    private CoopShifts.Pay shiftPay(Member m,long now,boolean full){
        if(startAt<=0||status.open())return new CoopShifts.Pay(0,0,0);
        long end=m.leftAt>0?Math.min(now,m.leftAt):!m.online&&m.offlineSince>startAt?Math.min(now,m.offlineSince):now;
        return CoopShifts.pay(shiftMinutes,end-startAt,m.completedUnits,m.perfect,full&&m.leftAt==0&&m.online);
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
            Point p = slotPoint(s);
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

    private boolean movingTasks() { return site.slots().size() > 2; }

    private int required(){return roofPhase?0:settings.costPerAssembly();}
    private void advanceRoof(long now){
        double work=java.util.Arrays.stream(slots).filter(s->s.by!=null).mapToDouble(s->{
            long start=Math.max(roofTickAt,s.since);
            long elapsed=Math.max(0,now-start);
            long supported=Math.max(0,Math.min(now,boostUntil)-Math.max(start,boostSince));
            return elapsed+supported*.75;
        }).sum();
        roofTickAt=now;
        if(work>0){roofWorkMs=Math.min(roofTarget(),roofWorkMs+work);dirty=true;}
    }
    private Point slotPoint(Slot s){return roofPhase?new Point((s.point-(slots.length-1)*.5)*1.2,2.65):site.slots().get(s.point);}
    private void beginRoof(long now){
        for(Member m:members.values())releaseHold(m);
        roofPhase=true;roofTickAt=now;roofWorkMs=0;
        slots=new Slot[startPlayers];
        for(int i=0;i<slots.length;i++){slots[i]=new Slot();slots[i].point=i;slots[i].task=1_000_000+completedRounds*10_000+i;}
        dirty=true;
    }

    private void free(Slot s) {
        s.by = null;
        s.stock += required();
        dirty = true;
    }

    private void deny(Member m, String code, String message) {
        outbox.add(new Out(m.playerId, Map.of("t", "coop.denied", "code", code, "message", message)));
    }
}

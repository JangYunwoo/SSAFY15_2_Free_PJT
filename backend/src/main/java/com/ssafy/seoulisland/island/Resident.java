package com.ssafy.seoulisland.island;

import java.util.LinkedHashMap;
import java.util.Map;

import org.springframework.web.socket.WebSocketSession;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/** 섬에 접속한 주민 한 명 (WebSocket 접속 하나) */
final class Resident {

    /**
     * 섬 공개 번호 (hello 때 정함, {@link IslandIds}). 회원은 언제나 같고, 손님은 resumeToken 으로 이어진다.
     * 다시 붙어도(퇴장 유예 안 · 배포 전환 뒤) 같은 번호라 다른 사람 화면에서 같은 주민으로 이어진다.
     */
    String id = "";
    /** 지금 붙어 있는 접속. 다시 붙으면(resume) 새 접속으로 바뀐다 */
    WebSocketSession session;
    /** 지금 접속의 보낼 줄. 소켓이 끊겨 유예 중이면 null */
    volatile IslandOutbox outbox; // 동승자 빠른 길(S2)이 잠금 없이 읽음
    /** 통계(IslandActivity)용 접속 키: 처음 들어온 접속 id. 다시 붙어도 그대로 (세션 기록이 하나로 이어짐) */
    String activityKey;

    /** 소켓이 끊겨 퇴장 유예 중 (설계 A-2). 이 시각부터 leave-grace 가 지나면 그때 퇴장 */
    long detachedAt;
    /** 탭이 뒤로 감 (자리 비움 💤, 설계 A-3). 이 시각부터 away-cleanup 이 지나면 조용히 정리 */
    boolean away;
    /** 면허시험 노란 연습차를 타는 중 (다른 주민 화면도 노란 경차로) */
    boolean rental;
    /** 머리 위 상태 표시 (면허 교육 · 시험 · 불합격 · 재도전 · 합격). Island.STATUSES 안의 값만 · 없으면 null */
    String status;
    /** 차에 탄 내 캐릭터를 숨길지 (차량과 이름표는 계속 보임) */
    boolean riderHidden;
    /** hello.skip 에 "fishing": 다른 사람 낚시 단계 중계를 받지 않는 접속 (쓰지 않는 시민 실행기 · 메시지 수를 줄여 압축 해제 부담을 던다) */
    boolean skipFishing;
    /** 마지막으로 알린 낚시 단계와 그 시각 (AI 동행이 옆에서 같이 낚시하는지 판단, AgentInteractions.runner) */
    volatile String fishingPhase = "off";
    volatile long fishingAt;
    /** hello.skip 에 "roster": 먼 주민 대강 자리(roster)를 받지 않는 접속 (쓰지 않는 시민 실행기) */
    boolean skipRoster;
    /** hello.skip 에 "tram": 열차를 기다리거나 타고 있을 때만 열차 자리(tram)를 받는 접속 (시민 실행기는 그때만 씀) */
    boolean skipTram;
    /**
     * 위치 state 를 몇 tick 마다 보낼지 (hello.stateMs: 200 → 2, 없거나 다른 값 → 1 = 예전처럼 0.1초마다). 시민 실행기만 2.
     * 건너뛴 tick 에는 묶음을 만들지 않고(보낸 값 · 보낸 tick 그대로), 다음 차례에 그동안 바뀐 칸이 모인다.
     */
    int stateEvery = 1;
    long awaySince;
    /** 마지막으로 WS ping 을 보낸 시각 */
    long lastPing;

    /** hello 를 받은 뒤부터 섬에 있는 것으로 침 */
    boolean joined;
    /** 처음 섬에 들어온 시각 (다시 붙어도 그대로, 관리자 "접속 시간") */
    long joinedAt;
    /** 마지막 { t:name } 처리 시각 (Island.refreshName 연타 막기) */
    long nameCheckedAt;
    /** 로그인 세션으로 들어온 회원 (WebSocket 을 열 때 세션에서 꺼냄, 보낸 값은 안 믿음). 손님이면 null · 닉네임을 바꾸면 Island.renamed 가 새 이름으로 갈아 끼움 */
    PlayerPrincipal member;
    /** 같은 회원의 다른 탭과 이 탭의 재접속을 구별하는 페이지별 표 */
    String tabId = "";
    String name = "";
    Map<String, Object> look = new LinkedHashMap<>();

    double x;
    double y;
    double z;
    /** 배낚시 정박 판정 (Island.trackSpeed): 마지막으로 속도를 잰 시각 · 그때 위치 · 속도 (월드 단위/초) */
    long poseAt;
    double speedX;
    double speedZ;
    double speed;
    double yaw;
    /** idle · walk · run · air · sit */
    String anim = "idle";
    /** world · boat · train · tour · shop:가게 · mini:게임 */
    String place = "world";
    Island.SpaceAuthorization spaceAuthorization;

    /** 서버가 확인한 내 AI 차. null 이면 기본 차 */
    IslandVehicles.Card vehicle;
    long lastVehicle;
    /** 서버 DB 의 소환 선택으로 확인한 그린 탈것. null 이면 없음 (있으면 보는 쪽은 AI 차 · 기본 차 대신 이것을 그림) */
    com.ssafy.seoulisland.drawnvehicle.DrawnVehicleService.Shared drawn;
    /** 섬에 세워 두었거나 타고 있는 차 자리. carOn=false 면 차가 안 보임 */
    boolean carOn;
    double carX;
    double carZ;
    double carHeading;
    boolean carDriving;
    long walkingRevision;

    /** 같이 타기: 내가 동승 중이면 그 운전자 (위치는 서버가 운전자 차 자리로 정함) */
    Resident seatOf;
    /** 같이 타기: 내 좌석 번호. 0 = 운전석 또는 안 탐, 1~3 = 동승 (서버가 {@link IslandRides#answer} 때 정함, 브라우저 값은 안 받음) */
    int seat;
    /** 같이 타기: 내 차에 탄 주민들 (좌석 수 {@link IslandRides#seatsOf} 까지, 탄 순서) */
    final java.util.Set<Resident> riders = new java.util.LinkedHashSet<>();
    /** riders 의 읽기 전용 복사 (실시간 동기화 S2): 섬 잠금 안에서 riders 가 바뀔 때마다 새 배열로 바꿈 → 소켓 스레드가 잠금 없이 읽음 */
    volatile Resident[] ridersSnapshot = NO_RIDERS;
    static final Resident[] NO_RIDERS = new Resident[0];

    /**
     * 운전 바꾸기 (car-ride-along.md 2단계 · 14번 T2): 남의 차를 운전 중이면 그 주인 (이때 {@link #vehicle} = 주인 카드,
     * 차 자리 carX · carZ = 주인 차). 주인이 그 차에 같이 타 있을 때만 생긴다 (주인 없는 대여 없음). 아니면 null
     */
    Resident lentBy;
    /** 넘겨받기 전 내 카드 · 내 차 · 그린 탈것 (돌려줄 때 그대로 복원) */
    IslandVehicles.Card ownVehicle;
    SavedCar ownCar;
    com.ssafy.seoulisland.drawnvehicle.DrawnVehicleService.Shared ownDrawn;
    /** hello 의 swap:true — 운전 바꾸기 메시지(ride.car · ride.own)를 아는 화면. 예전 화면은 운전을 넘기거나 넘겨받지 않음 */
    boolean swaps;
    /**
     * 운전대가 막 넘어옴 (swap · returnCar): 화면이 ride.car · ride.own 을 받기 전에 보낸 move(동승 중 · 차 없음)가 늦게 와도
     * 서버 차를 지우지 않게, 이 시각부터 {@link IslandRides#HANDOFF_MS} 동안은 넘어온 상태와 맞는 move 부터 받는다
     */
    long handoffAt;
    /** handoffAt 동안 기다리는 화면 상태 ({@link IslandRides#HANDOFF_DRIVE} · PARK · WALK), 0 = 없음 */
    int handoff;

    /** 넘겨받기 전 내 차 자리 */
    record SavedCar(boolean on, double x, double z, double h) {}

    /** 위치가 바뀌어서 다음 틱에 다른 사람들에게 보내야 함 */
    volatile boolean dirty;

    // ---------- 거리로 거르기 (S5, 설계 B-1) — 섬 잠금 안에서만 씀 ----------
    /** 지금 위치 JSON (바뀐 tick 에 한 번 만듦) · 중간 거리용(끝에 "hz":2) */
    String stateJson;
    String stateJsonMid;
    /** 위치가 마지막으로 바뀐 tick 번호 */
    long changedTick;
    /** 받는 쪽으로서: 지금 내 가까움 · 중간 안의 주민 → 그 주민 위치를 마지막으로 넣은 tick */
    java.util.Map<Resident, Long> aoiSent = new java.util.IdentityHashMap<>();
    /** 다음 tick AOI 기록용. 두 map을 교대로 써서 접속자마다 매 tick map/table을 할당하지 않는다. */
    java.util.Map<Resident, Long> aoiNext = new java.util.IdentityHashMap<>();
    /** 받는 쪽으로서: 중간 거리 차례 (0~4, 접속마다 흩어 5 tick 째에 몰리지 않게) · 다음 roster tick */
    int aoiPhase;
    long nextRosterTick;
    /** 못 보낸 state 를 덮어씀 → 다음 tick 에 내 범위 전원을 다시 보냄 */
    boolean aoiResync;
    // ---------- 바이너리 v2 (S6, 설계 B-2 · B-3) — 섬 잠금 안에서만 씀 ----------
    /** hello 에 v:2 (기능 플래그 app.island.proto-v2 가 켜져 있을 때만): state 를 바이너리로 받고 move 를 바이너리로 보낼 수 있음 */
    boolean v2;
    /** hello 에 v:3 (실시간 동기화 S1): v2 에 더해 state 에 주민마다 보낸 시각 ts 를 받음 */
    volatile boolean v3; // 동승자 빠른 길(S2)이 잠금 없이 읽음
    // ---------- 순번 · 이동 판정 (14번 T4) ----------
    /** hello 에 v:4: 바이너리 move 끝에 순번 q 2B */
    boolean v4;
    /** 마지막으로 받아들인 move 순번 (u16). −1 = 아직 없음 (hello · resume 때 비움). 섬 잠금 안 */
    int lastSeq = -1;
    /** 동승자 빠른 길(rc)로 마지막에 넘긴 순번. 소켓 스레드가 잠금 없이 */
    volatile int lastFastSeq = -1;
    /** 마지막으로 받아들인 화면 지표 {t:stat} 시각 (ms, 14번 T8). 1분에 한 번만. 섬 잠금 안 */
    long statAt;
    /** 이동 판정이 마지막으로 자세를 받아들인 시각 (ms). 0 = 다음 move 는 재지 않음 (hello · resume 첫 move) */
    long guardAt;
    /** 마지막 warp 시각 · 이 시각까지 순간이동 한 번 허용 (warp · 트램 내림) */
    long warpAt;
    long freeUntil;
    /** 트램에서 막 내림 (서버가 아는 순간이동): 다음 한 번은 재지 않음 */
    boolean tramFree;
    /** 마지막 pose.fix 를 보낸 시각 (enforce, 1초에 한 번) */
    long fixAt;
    /** 이 주민의 걷기 · 차 상한 (월드 m/s). 차 카드가 바뀌면 다시. 빠른 길이 잠금 없이 읽음 */
    volatile double walkLimit = Double.NaN;
    volatile double carLimit = Double.NaN;
    /** rc enforce: 서버가 받아들인 직전 차 자리 · 시각 (소켓 스레드가 잠금 없이 읽음). fastAt 0 = 모름 */
    volatile double fastX;
    volatile double fastZ;
    volatile long fastAt;
    /** 마지막 move 의 보낸 시각 (보낸 쪽 performance.now() ms 를 u16 으로, 해석하지 않고 그대로 전함). 모르면 −1 */
    int ts = IslandWire.NO_TS;
    /** stateJson · wire 를 만들 때의 ts (그 자세와 짝) */
    int wireTs = IslandWire.NO_TS;
    /** 섬 안 짧은 번호 1~65535 (join · welcome 의 s). 다시 붙어도 그대로 */
    int sid;
    /** 지금 자세의 양자화 값 (stateJson 과 같은 때 만듦) */
    IslandWire.Pose wire;
    /** 받는 쪽(v2)으로서: 주민마다 마지막으로 보낸 값 — 같은 칸은 뺀다 */
    java.util.Map<Resident, IslandWire.Known> wireKnown = new java.util.IdentityHashMap<>();
    volatile long lastSeen = System.currentTimeMillis();
    long lastChat;
    /** 도배 막기용 최근 채팅 (정규화 해시 · 시각만, 원문 없음) */
    final ChatSpamGuard.State chatSpam = new ChatSpamGuard.State();
    long lastEmote;
    long lastFishShow;
    /** 손님 브라우저가 처음 만든 무작위 키 (통계용 · IP 와 무관). 회원이면 null */
    java.util.UUID guestKey;
    /** 섬에서 나간 이유 (통계): CLOSE · TIMEOUT · KICK */
    String endReason = "CLOSE";

    Resident(WebSocketSession session, IslandOutbox outbox, PlayerPrincipal member) {
        this.session = session;
        this.outbox = outbox;
        this.activityKey = session.getId();
        this.member = member;
    }

    /** 소켓이 끊겨 유예 중 (다른 사람에게는 그 자리에 그대로 보임) */
    boolean detached() {
        return outbox == null;
    }

    /** 다른 사람에게 보여 줄 모습 (들어올 때 · 새로 들어온 사람에게) */
    Map<String, Object> profile() {
        Map<String, Object> p = state();
        p.put("name", name);
        p.put("look", look);
        // 로그인 회원이면 전체 닉네임 (name 은 8자로 잘림) → 폰에서 친구 신청 · 친구 찾아가기. 손님이면 null
        p.put("m", member == null ? null : member.nickname());
        // 로그인 회원의 안정 id (player:<uuid> · 협동 공사장에서 생김새 찾기). 접속마다 바뀌는 id 와 다름. 손님이면 null
        p.put("vk", member == null ? null : "player:" + member.playerId());
        if (away) {
            p.put("aw", true); // 자리 비움 💤 (새로 들어온 사람도 보게)
        }
        if (riderHidden) {
            p.put("rh", true);
        }
        return p;
    }

    /** 위치만 (틱마다) */
    Map<String, Object> state() {
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("id", id);
        p.put("x", round(x));
        p.put("y", round(y));
        p.put("z", round(z));
        p.put("yaw", round(yaw));
        p.put("a", anim);
        p.put("pl", place);
        p.put("car", carOn ? car() : null);
        p.put("on", seatOf == null ? null : seatOf.id); // 동승 중이면 운전자 id (보는 쪽은 그 차에 붙여 그림)
        if (seatOf != null) {
            p.put("st", seat); // 좌석 번호 1~3 (동승 중일 때만 — 예전 화면은 모르는 칸이라 무시)
        }
        return p;
    }

    private Map<String, Object> car() {
        Map<String, Object> c = new LinkedHashMap<>();
        c.put("x", round(carX));
        c.put("z", round(carZ));
        c.put("h", round(carHeading));
        c.put("d", carDriving);
        return c;
    }

    private static double round(double v) {
        return Math.round(v * 100) / 100.0;
    }
}

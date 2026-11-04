package com.ssafy.seoulisland.story;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.island.IslandPositions;
import com.ssafy.seoulisland.customization.CustomizationStore;
import com.ssafy.seoulisland.economy.IncomeSource;
import com.ssafy.seoulisland.mail.MailService;

@Service
@org.springframework.boot.context.properties.EnableConfigurationProperties(StoryPacingProperties.class)
public class StoryProgressionService {
    private static final String HASH = "0000000000000000000000000000000000000000000000000000000000000000";
    private static final long FARM_STARTER_FUND = 520;
    /** 생활 정착 지원금 메일의 dedupe_key (서울시청 민원실에서 받기 전까지 지갑에 안 들어간다 · MailService.CITY_HALL_KEYS). */
    static final String FARM_STARTER_FUND_MAIL = MailService.STARTER_FUND_KEY;
    private static final long SEOUL_ARRIVAL_BONUS = 1_000;
    private static final Set<String> SUBWAY_STATIONS = Set.of("cityhall", "hongdae", "sindorim", "sadang", "gangnam", "jamsil", "wangsimni");
    /** 1막 마무리 단계: 서로 다른 수입 원장 3종 + 순수입 목표 (2번작업 4단계). */
    static final String ACT1_INCOME_STEP = "EARN_ACT1_INCOME";
    /** 2단계 첫 자동차: 면허 → 정면 · 측면 첫 자동차 → 일반전 (두 발 레이스 · 아이템전은 뺐다 · 머문 계정은 다음 단계로). */
    public static final String CREATE_STARTER_VEHICLE = "CREATE_STARTER_VEHICLE";
    /** 2단계(예전 순서로 3단계 운전에 있던 진행자는 3단계)의 운전 단계. 같은 전이 코드를 쓴다. */
    private static final Set<String> DRIVING_STEPS = Set.of("WALKING_CHALLENGE", "GET_DRIVING_LICENSE", CREATE_STARTER_VEHICLE,
            "COMPLETE_FIRST_RACE", "COMPLETE_ITEM_RACE", "RECEIVE_FIRST_VEHICLE", "SAVE_FOR_FIRST_CAR", "CREATE_FIRST_VEHICLE", "EQUIP_FIRST_VEHICLE");
    /** 3단계 먹고살기: 보리 → 배달 → 유나 → 미니게임 → 첫 생활비. 낚시 · 농사는 메인에서 뺐다 (선택 콘텐츠). */
    private static final Set<String> LIVELIHOOD_STEPS = Set.of("RIDE_TO_BORI", "EARN_FIRST_BELL", "TRY_DELIVERY", "MEET_YUNA",
            "TRY_MINIGAME", "TRY_FISHING", "TRY_FARMING", "FARM_HARVEST", "SELL_AT_BOOTH", ACT1_INCOME_STEP);
    /** 메인에서 뺀 낚시 · 농사 단계 → 첫 생활비 단계로 (완료 기록 · 보상은 그대로). */
    static final List<String> REMOVED_LIVELIHOOD_STEPS = List.of("TRY_FISHING", "TRY_FARMING", "FARM_HARVEST", "SELL_AT_BOOTH");
    /** 첫 생활비: 배달 · 미니게임 등 서로 다른 수입 원장 2종 + 순수입 목표 (낚시 · 농사가 빠져 3종 → 2종). */
    static final int ACT1_INCOME_SOURCES = 2;
    /** 2막 첫 차 저축: 첫 레이스 뒤 직접 번 순수입 목표 (2번작업 5단계). 차값 일부를 직접 벌어야 첫 차로 넘어간다. */
    static final String SAVE_FOR_FIRST_CAR = "SAVE_FOR_FIRST_CAR";
    /** 2막 마무리: 집 · 차 주간 유지비를 내고도 잔액을 남긴다 (2번작업 5단계, UpkeepService). */
    static final String SETTLE_UPKEEP = "SETTLE_UPKEEP";
    /** 없어진 1장 왕복 단계 → 이어 갈 단계 (RETURN_WITH_DISCOVERY 는 finishChapterOne 이 끝낸다). */
    private static final Map<String, String> LEGACY_RETURN_STEPS = Map.of(
            "RETURN_AFTER_TOUR", "OPEN_MAP", "RETURN_AFTER_MAP", "TALK_TO_LOCAL", "RETURN_AFTER_LOCAL", "DISCOVER_FIRST_PLACE",
            "FIRST_DOODLE", "DISCOVER_FIRST_PLACE",
            // 1101 #5: 레미를 만난 뒤 시청 → 홍대 2호선 단계는 없어졌다 (지하철은 2장 보리에게 갈 때)
            "SUBWAY_RIDE", "DISCOVER_FIRST_PLACE");
    /**
     * 1장 걸어서 홍대 · 홍대 둘러보기 (docs/1101todo리스트.md #5). 프런트 hongdaeTour.js 와 코드 · 자리가 같다.
     * 홍대 거리 = 놀이터 · 코인노래방 · 인형뽑기가 한 줄 (z 12~15), 앞 잔디 z 16~17 · 홍대입구역 출구 (-39.5, 4.3).
     */
    static final double HONGDAE_X = -38, HONGDAE_Z = 12, HONGDAE_RADIUS = 14;
    static final List<WalkingCheckpoint> HONGDAE_SPOTS = List.of(
            new WalkingCheckpoint("HONGDAE_SPOT_PARK", -44.5, 17.3, 3.4, "홍대 놀이터 앞 노란 원에 들어가 주세요.", "hongdaePark"),
            new WalkingCheckpoint("HONGDAE_SPOT_CLAW", -31.5, 17.3, 3.4, "홍대 인형뽑기 가게 앞 노란 원에 들어가 주세요.", "clawshop"),
            new WalkingCheckpoint("HONGDAE_SPOT_STATION", -39.5, 4.5, 3.4, "홍대입구역 출구 앞 노란 원에 들어가 주세요.", "hongdae"));
    /** 2장 첫 이동 (1101 #6): 보리(경동시장 농부의마켓)와 가장 가까운 2호선 역 */
    static final String BORI_STATION = "wangsimni";
    /** 필수에서 뺀 4장 단계(집 초대 · 김싸피 AI 대화) → 주민 부탁. AI 장애가 스토리를 막지 않는다. */
    static final List<String> REMOVED_PHASE_FOUR_STEPS = List.of("INVITE_NPC_HOME", "TALK_WITH_AI_NPC");
    /** 필수에서 뺀 5장 창작 단계(2D 그림 · AI 3D 변환 · 작품 사용) → 주민 의뢰. 창작은 선택 콘텐츠로만 안내한다. */
    static final List<String> REMOVED_PHASE_FIVE_STEPS = List.of("CREATE_2D_DESIGN", "AI_3D_TRANSFORM", "USE_CREATION");
    /** 필수에서 뺀 3장 첫 차 그리기 · 장착 → 면허 시험. 그림 자동차는 선택 콘텐츠로만 안내한다. */
    static final List<String> REMOVED_PHASE_THREE_STEPS = List.of("CREATE_FIRST_VEHICLE", "EQUIP_FIRST_VEHICLE");
    /** 차수 완료 스토리 체험 보상 (메인스토리.MD "냥 보상"). C < B < A 상대 크기를 유지한다. */
    static final String ACT1_C_EXPERIENCE = "ACT1_C_EXPERIENCE";
    static final String ACT2_B_EXPERIENCE = "ACT2_B_EXPERIENCE";
    static final String ACT3_A_CORE_LOOP = "ACT3_A_CORE_LOOP";
    static final long ACT1_C_EXPERIENCE_BELLS = 100;
    static final long ACT2_B_EXPERIENCE_BELLS = 300;
    static final long ACT3_A_CORE_LOOP_BELLS = 1_000;
    /**
     * 3장 두 발 레이스 (docs/1101todo리스트.md #11): 서울 7개 스팟을 시계방향(동 → 남 → 서 → 북)으로 돌고 자동차 매장 길음점에서 끝.
     * 프런트 walkingChallenge.js 와 코드 · 자리 · 반경이 같다. 자리는 각 명소 앞 잔디 (SeoulMap 타일로 확인).
     */
    static final List<WalkingCheckpoint> WALKING_CHALLENGE = List.of(
            new WalkingCheckpoint("WALKING_ROSEPARK", 101, -50, 8, "중랑장미공원 체크포인트에서 출발해 주세요.", "rosepark"),
            new WalkingCheckpoint("WALKING_GWANGJIN", 94.5, 25, 8, "천호대교 · 광진(어린이대공원) 체크포인트까지 직접 달려가 주세요.", "childrenpark"),
            new WalkingCheckpoint("WALKING_SEONGSU", 74, 25, 8, "성수대교(서울숲) 체크포인트까지 직접 달려가 주세요.", "seoulforest"),
            new WalkingCheckpoint("WALKING_YONGSAN", 22.5, 29, 8, "용산(이태원) 체크포인트까지 직접 달려가 주세요.", "itaewon"),
            new WalkingCheckpoint("WALKING_MAPO", -44.5, 18, 8, "마포(홍대 놀이터) 체크포인트까지 직접 달려가 주세요.", "hongdaePark"),
            new WalkingCheckpoint("WALKING_WORLDCUP", -47, -32, 8, "서울월드컵경기장 · 은평 체크포인트까지 직접 달려가 주세요.", "worldcup"),
            new WalkingCheckpoint("WALKING_NORTH_GREEN", 1, -48, 8, "강북 남쪽 녹지(경복궁 북쪽 잔디) 체크포인트까지 직접 달려가 주세요.", "gyeongbok"),
            new WalkingCheckpoint("COMPLETE_WALKING_CHALLENGE", 57.6, -86.3, 6, "부릉부릉 자동차 매장 길음점 결승점까지 직접 달려가 주세요.", "car-dealer"));
    /**
     * 두 발 레이스 원 가장자리 여유: 프런트는 노란 큰 원(반경 r)에 발이 닿는 순간 체크인을 부르는데
     * 서버 위치는 0.1초 단위로 늦게 오므로, 원에 막 들어온 순간도 통과로 보도록 서버만 조금 넓게 본다.
     */
    static final double WALKING_EDGE_SLACK = 3;
    /** 예전 · 지금 두 발 레이스 체크포인트 코드 (다시 시작할 때 지우는 대상) */
    static final List<String> WALKING_CODES = List.of("WALKING_START", "WALKING_WORLDCUP", "WALKING_EUNPYEONG", "WALKING_GYEONGBOK",
            "WALKING_GYEONGDONG", "WALKING_ROSEPARK", "WALKING_GWANGJIN", "WALKING_SEONGSU", "WALKING_YONGSAN", "WALKING_MAPO",
            "WALKING_NORTH_GREEN");
    /** 3장 아이템전 한 판 (1101 #13): 차를 산 뒤 일반전 한 판 다음 */
    static final String COMPLETE_ITEM_RACE = "COMPLETE_ITEM_RACE";
    /**
     * 경복궁 시계방향 한 바퀴 (docs/1101todo리스트.md #3): 궁궐 담장 바로 바깥 잔디 고리 · 광장과 다리로 나가지 않는다.
     * 프론트 gyeongbokLap.js 와 코드 · 자리가 같다. 반경은 위치 저장 지연만큼 프론트(2.4 ~ 2.6)보다 조금 넓다.
     */
    static final List<WalkingCheckpoint> GYEONGBOK_LAP = List.of(
            new WalkingCheckpoint("GYEONGBOK_LAP_GATE_WEST", -4.5, -22.6, 3.2, "광화문 왼쪽 출발점부터 시작해 주세요.", "gyeongbok"),
            new WalkingCheckpoint("GYEONGBOK_LAP_WEST_WALL", -12.3, -35, 3.4, "화살표를 따라 경복궁 서쪽 담을 걸어 주세요.", "gyeongbok"),
            new WalkingCheckpoint("GYEONGBOK_LAP_NORTHWEST", -12.3, -48.2, 3.4, "경복궁 북서쪽 모서리까지 시계방향으로 걸어 주세요.", "gyeongbok"),
            new WalkingCheckpoint("GYEONGBOK_LAP_NORTHEAST", 14.3, -48.2, 3.4, "경복궁 북쪽 담을 따라 북동쪽 모서리까지 걸어 주세요.", "gyeongbok"),
            new WalkingCheckpoint("GYEONGBOK_LAP_EAST_WALL", 14.3, -35, 3.4, "경복궁 동쪽 담까지 시계방향으로 걸어 주세요.", "gyeongbok"),
            new WalkingCheckpoint("GYEONGBOK_LAP_GATE_EAST", 6.5, -22.6, 3.2, "광화문 오른쪽 도착점으로 돌아와 주세요.", "gyeongbok"));
    static final String GYEONGBOK_LAP_FINISH = "GYEONGBOK_LAP_GATE_EAST";
    private final JdbcClient db;
    private final IslandPositions positions;
    private final StoryFeatureProperties features;
    private final CustomizationStore customization;
    private final MailService mail;
    private final long act1NetIncomeTarget;
    private final long firstCarSavingsTarget;
    private final long upkeepKeepBalance;
    private final StoryActGates gates;
    /** 첫 집 상환 비율 · 최소 대출 (app.story.*, 11번 4-c. 기본값 = 예전 동작) */
    private final StoryPacingProperties pacing;

    public StoryProgressionService(JdbcClient db, IslandPositions positions, StoryFeatureProperties features,
            CustomizationStore customization, MailService mail,
            @Value("${app.story.act1-net-income:2000}") long act1NetIncomeTarget,
            @Value("${app.story.first-car-savings:2000}") long firstCarSavingsTarget,
            @Value("${app.story.upkeep-keep-balance:300}") long upkeepKeepBalance, StoryActGates gates, StoryPacingProperties pacing) {
        this.gates = gates;
        this.pacing = pacing;
        this.db = db; this.positions = positions; this.features = features; this.customization = customization; this.mail = mail;
        this.act1NetIncomeTarget = act1NetIncomeTarget;
        this.firstCarSavingsTarget = firstCarSavingsTarget;
        this.upkeepKeepBalance = upkeepKeepBalance;
    }

    @Transactional
    public void talkedToKimssafy(UUID playerId) {
        requireActive(playerId);
        requireKimssafyTutorial();
        Progress p = progress(playerId);
        if (p == null || p.chapter() != 1) return;
        switch (p.step()) {
            case "ARRIVE_GWANGHWAMUN" -> {
                completeStep(playerId, 1, "MEET_KIMSSAFY", Map.of("npc", "rangi"));
                // 재회 대화(REUNION_TALK, 고정 대사 · 냥 보상 없음)로 이어진다. 이미 재회 대화를 마친 계정은 건너뛴다.
                if (reunionDone(playerId)) {
                    completeStep(playerId, 1, "REUNION_TALK", Map.of("via", "earlier"));
                    setStepIf(playerId, "ARRIVE_GWANGHWAMUN", "TOUR_GWANGHWAMUN");
                } else {
                    setStepIf(playerId, "ARRIVE_GWANGHWAMUN", "REUNION_TALK");
                }
            }
            // 옛 왕복 단계(RETURN_*)에 머문 계정: 김싸피에게 말을 걸어도 reconcile 과 같은 이전을 한다.
            case "RETURN_AFTER_TOUR", "RETURN_AFTER_MAP", "RETURN_AFTER_LOCAL", "RETURN_WITH_DISCOVERY" -> reconcile(playerId);
            default -> { /* 수행 중인 과제는 대화만 보여 주고 상태를 건너뛰지 않는다. */ }
        }
    }

    /**
     * 재회 대화를 마쳤다 (건너뛰기 포함, 프로필은 StoryProfileService 가 먼저 저장한다).
     * REUNION_TALK 에 있는 활성 계정만 광화문 산책으로 넘긴다. 이미 1장 시작을 지난 계정의 단계는 바꾸지 않는다.
     */
    @Transactional
    public void completedReunion(UUID playerId, boolean skipped) {
        if (!features.mainStory()) return;
        Progress p = progress(playerId);
        if (p == null || !"ACTIVE".equals(p.status()) || p.chapter() != 1 || !"REUNION_TALK".equals(p.step())) return;
        completeStep(playerId, 1, "REUNION_TALK", Map.of("skipped", skipped));
        setStepIf(playerId, "REUNION_TALK", "TOUR_GWANGHWAMUN");
    }

    /** 이전 클라이언트 호환용 별칭. */
    @Transactional
    public void metKimssafy(UUID playerId) { talkedToKimssafy(playerId); }

    @Transactional
    public void completedGwanghwamunTour(UUID playerId) {
        advanceGyeongbokLap(playerId, GYEONGBOK_LAP_FINISH);
    }

    @Transactional
    public void advanceGyeongbokLap(UUID playerId, String checkpointCode) {
        requireActive(playerId);
        requireKimssafyTutorial();
        if (chapter(playerId) != 1 || !"TOUR_GWANGHWAMUN".equals(step(playerId))) return;
        if (checkpointCode == null) throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, "경복궁 산책 지점을 확인할 수 없습니다.");
        if (hasStep(playerId, checkpointCode)) return;
        WalkingCheckpoint expected = GYEONGBOK_LAP.stream()
                .filter(checkpoint -> !hasStep(playerId, checkpoint.code())).findFirst().orElse(null);
        if (expected == null || !expected.code().equals(checkpointCode)) {
            throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION,
                    expected == null ? "경복궁 한 바퀴를 이미 완료했습니다." : expected.message());
        }
        requireCheckpoint(playerId, expected);
        completeStep(playerId, 1, expected.code(), Map.of("verifiedBy", "server_position", "place", expected.place()));
        if (GYEONGBOK_LAP_FINISH.equals(expected.code())) {
            completeStep(playerId, 1, "TOUR_GWANGHWAMUN", Map.of("verifiedBy", "server_checkpoint_lap", "direction", "clockwise"));
            setStepIf(playerId, "TOUR_GWANGHWAMUN", "OPEN_MAP");
        }
    }

    @Transactional
    public void openedMap(UUID playerId) {
        requireActive(playerId);
        requireKimssafyTutorial();
        if (chapter(playerId) != 1 || !"OPEN_MAP".equals(step(playerId))) return;
        completeStep(playerId, 1, "OPEN_MAP", Map.of("source", "CLIENT_UI_EVENT"));
        setStepIf(playerId, "OPEN_MAP", "WALK_TO_HONGDAE");
        // 이미 홍대에 와 있으면 이동 단계는 건너뛴다 (1101 #5)
        if (inHongdae(playerId)) arriveHongdae(playerId, "already_there");
    }

    /** 1장 걸어서 홍대: 서버가 아는 자리가 홍대 거리 안이면 도착 (어떻게 왔는지는 묻지 않는다). */
    @Transactional
    public void arrivedHongdae(UUID playerId) {
        requireActive(playerId);
        requireKimssafyTutorial();
        if (chapter(playerId) != 1 || !"WALK_TO_HONGDAE".equals(step(playerId))) return;
        requireNear(playerId, HONGDAE_X, HONGDAE_Z, HONGDAE_RADIUS, "홍대 거리에 도착하면 다시 알려 주세요.");
        arriveHongdae(playerId, "server_position");
    }

    private boolean inHongdae(UUID playerId) {
        double[] at = positions.outdoorPositionOf(playerId);
        return at != null && Math.hypot(at[0] - HONGDAE_X, at[1] - HONGDAE_Z) <= HONGDAE_RADIUS;
    }

    private void arriveHongdae(UUID playerId, String verifiedBy) {
        completeStep(playerId, 1, "WALK_TO_HONGDAE", Map.of("verifiedBy", verifiedBy));
        setStepIf(playerId, "WALK_TO_HONGDAE", "EXPLORE_HONGDAE");
    }

    /** 1장 홍대 둘러보기: 세 자리를 아무 순서로 밟으면 레미에게 (서버 위치로 확인). */
    @Transactional
    public void visitHongdaeSpot(UUID playerId, String spotCode) {
        requireActive(playerId);
        requireKimssafyTutorial();
        if (chapter(playerId) != 1 || !"EXPLORE_HONGDAE".equals(step(playerId))) return;
        WalkingCheckpoint spot = HONGDAE_SPOTS.stream().filter(s -> s.code().equals(spotCode)).findFirst()
                .orElseThrow(() -> ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, "홍대 둘러보기 자리가 아니에요."));
        if (!hasStep(playerId, spot.code())) {
            requireNear(playerId, spot.x(), spot.z(), spot.radius(), spot.message());
            completeStep(playerId, 1, spot.code(), Map.of("verifiedBy", "server_position", "place", spot.place()));
        }
        if (HONGDAE_SPOTS.stream().allMatch(s -> hasStep(playerId, s.code()))) {
            completeStep(playerId, 1, "EXPLORE_HONGDAE", Map.of("verifiedBy", "server_checkpoints"));
            setStepIf(playerId, "EXPLORE_HONGDAE", "TALK_TO_LOCAL");
        }
    }

    @Transactional
    public void talkedToLocalNpc(UUID playerId) {
        requireActive(playerId);
        requireKimssafyTutorial();
        if (chapter(playerId) != 1) return;
        // 이동 단계는 방법을 따지지 않는다: 걸어오는 중에 레미와 이야기하면 도착으로 친다 (1101 #7 원칙)
        if ("WALK_TO_HONGDAE".equals(step(playerId))) { arriveHongdae(playerId, "npc_dialog"); return; }
    }

    @Transactional
    public boolean completedRemiConversation(UUID playerId) {
        if (!features.mainStory()) return false;
        requireKimssafyTutorial();
        Progress p = progress(playerId);
        if (p == null || !"ACTIVE".equals(p.status()) || p.chapter() != 1 || !"TALK_TO_LOCAL".equals(p.step())) return false;
        completeStep(playerId, 1, "TALK_TO_LOCAL", Map.of("source", "REMI_CONVERSATION"));
        // 홍대는 이미 걸어서 둘러봤으니 '첫 장소 발견' 단계 없이 레미 대화로 1단계를 끝낸다.
        finishChapterOne(playerId, "TALK_TO_LOCAL");
        return true;
    }

    public void lockProgress(UUID playerId) { progress(playerId); }

    @Transactional
    public void discoveredPlace(UUID playerId, String code) {
        if (!features.mainStory() || "gwanghwamun".equals(code)) return;
        Progress p = progress(playerId);
        if (p == null || !"ACTIVE".equals(p.status()) || p.chapter() != 1 || !"DISCOVER_FIRST_PLACE".equals(p.step())) return;
        completeStep(playerId, 1, "DISCOVER_FIRST_PLACE", Map.of("source", "VISIT", "verifiedBy", "server_position", "place", code));
        finishChapterOne(playerId, "DISCOVER_FIRST_PLACE");
    }

    /** 2장 보리에게 가는 길: 지하철이 아니어도 보리와 이야기하면 도착으로 친다 (1101 #6). */
    @Transactional
    public void metBori(UUID playerId) {
        requireActive(playerId);
        if (chapter(playerId) != 3 || !"RIDE_TO_BORI".equals(step(playerId))) return;
        arriveBori(playerId, Map.of("verifiedBy", "npc_dialog"));
    }

    private void arriveBori(UUID playerId, Map<String, ?> evidence) {
        completeStep(playerId, 3, "RIDE_TO_BORI", evidence);
        setStepIf(playerId, 3, "RIDE_TO_BORI", "TRY_DELIVERY");
    }

    /** 2단계 첫 자동차는 정면 · 측면 원본을 모두 저장해야 한다. */
    public boolean requiresStarterVehicleTwoViews(UUID playerId) {
        if (!features.mainStory()) return false;
        Progress p = progress(playerId);
        return p != null && "ACTIVE".equals(p.status()) && p.chapter() == 2 && CREATE_STARTER_VEHICLE.equals(p.step());
    }

    /** 두 시점으로 저장된 첫 자동차를 서버 증빙으로 남기고 자동 길안내를 연 뒤 일반전으로 (이미 달렸으면 2단계 끝). */
    @EventListener
    @Transactional
    public void completedStarterVehicle(StarterVehicleCreated event) {
        if (!requiresStarterVehicleTwoViews(event.playerId())) return;
        completeStep(event.playerId(), 2, CREATE_STARTER_VEHICLE,
                Map.of("verifiedBy", "drawn_vehicle_two_view", "drawnVehicleId", event.drawnVehicleId()));
        afterStarterVehicle(event.playerId());
    }

    private void afterStarterVehicle(UUID playerId) {
        setStepIf(playerId, 2, CREATE_STARTER_VEHICLE, "COMPLETE_FIRST_RACE");
        if (hasStep(playerId, "COMPLETE_FIRST_RACE")) finishChapterTwo(playerId);
    }

    /**
     * 2장 강남 유나 (1101 #7): 어떻게 왔든 유나와 이야기하면 통과. 예전에는 강남역 장소 발견만 봐서
     * 유나 앞에서 대화해도 발견 반경 밖이면 넘어가지 않았다.
     */
    @Transactional
    public void metYuna(UUID playerId) {
        requireActive(playerId);
        if (chapter(playerId) != 3 || !"MEET_YUNA".equals(step(playerId))) return;
        completeStep(playerId, 3, "MEET_YUNA", Map.of("verifiedBy", "npc_dialog"));
        setStepIf(playerId, 3, "MEET_YUNA", "TRY_MINIGAME");
    }

    /** 실제 순환 열차의 도착 이벤트. 중복·늦은 전송은 아무 효과가 없다. */
    @Transactional
    public void completedSubwayRide(UUID playerId, String from, String to) {
        if (from == null || to == null || !SUBWAY_STATIONS.contains(from) || !SUBWAY_STATIONS.contains(to) || from.equals(to)) return;
        db.sql("""
                INSERT INTO player_passport_entries(player_id,item_code,evidence_type,evidence_id)
                VALUES (?,'MOVE_SUBWAY','SUBWAY_RIDE',?) ON CONFLICT (player_id,item_code) DO NOTHING
                """).params(playerId, from + ":" + to).update();
        Progress p = features.mainStory() ? progress(playerId) : null;
        if (p == null || !"ACTIVE".equals(p.status())) return;
        if (!features.kimssafyTutorial()) return;
        // 3장 보리에게: 어느 역에서 타든 왕십리역에서 내리면 도착 (1101 #6)
        if (chapter(playerId) == 3 && "RIDE_TO_BORI".equals(step(playerId))) {
            if (BORI_STATION.equals(to)) arriveBori(playerId, Map.of("source", "subway", "from", safeEvidence(from), "to", safeEvidence(to)));
            return;
        }
        if (chapter(playerId) != 1 || !"SUBWAY_RIDE".equals(step(playerId))) return;
        if (!"cityhall".equals(from) || !"hongdae".equals(to)) return;
        completeStep(playerId, 1, "SUBWAY_RIDE", Map.of(
                "source", "CLIENT_UI_EVENT", "from", safeEvidence(from), "to", safeEvidence(to)));
        setStepIf(playerId, "SUBWAY_RIDE", "DISCOVER_FIRST_PLACE");
    }

    @Transactional
    public void completedTutorial(UUID playerId) {
        requireActive(playerId);
        requireKimssafyTutorial();
        completeStep(playerId, 1, "LEARN_CONTROLS", Map.of("movement", true, "dialog", true, "map", true));
        if ("LEARN_CONTROLS".equals(step(playerId))) setStepIf(playerId, "LEARN_CONTROLS", "TOUR_GWANGHWAMUN");
    }

    /** 운전면허 장내기능시험 마당 (frontend licenseYard.js YARD 에 출발 안내판 · 입구까지 여유를 둠) */
    static final double LICENSE_YARD_X0 = 27, LICENSE_YARD_X1 = 55.5, LICENSE_YARD_Z0 = -129.5, LICENSE_YARD_Z1 = -89;
    /** 정지 · 신호 · 주차를 지키며 한 바퀴 도는 데 걸리는 최소 시간 (터보로 달려도 이보다 빠를 수 없음) · 판 유효 시간 */
    static final int LICENSE_TEST_MIN_SECONDS = 15, LICENSE_TEST_TTL_SECONDS = 600;

    public record LicenseTest(UUID attemptId, String startedAt) {}

    /** 장내기능시험 시작: 시험장 마당 안에서만 · 아직 안 끝낸 판은 ABANDONED 로 닫고 새 판(서버 시각)을 연다. 메인 스토리가 없어도 볼 수 있다. */
    @Transactional
    public LicenseTest startLicenseTest(UUID playerId) {
        requireInLicenseYard(playerId, "운전면허시험장 출발선 앞에서 시험을 시작해 주세요.");
        db.sql("UPDATE driving_license_tests SET status='ABANDONED',finished_at=now() WHERE player_id=? AND status='OPEN'").param(playerId).update();
        UUID id = UUID.randomUUID();
        Timestamp at = db.sql("INSERT INTO driving_license_tests(id,player_id,started_at) VALUES (?,?,clock_timestamp()) RETURNING started_at")
                .params(id, playerId).query(Timestamp.class).single();
        return new LicenseTest(id, at.toInstant().toString());
    }

    /**
     * 장내기능시험 합격 신고 → 면허 발급 (메인 스토리 GET_DRIVING_LICENSE 단계면 그 단계도 완료).
     * 서버 확인: 내 판 · OPEN · 최소 시간 · 유효 시간 · 지금 시험장 마당 안 · 직접 운전 중. 걸린 판은 REJECTED 로 남기고 오류로 답한다.
     * 이 프로세스가 지금 위치를 모르면(섬 소켓이 다른 프로세스 · 다시 붙는 중) 판은 OPEN 으로 두고 details.retry=island_position 으로 답한다.
     */
    @Transactional(noRollbackFor = ApiV1Exception.class)
    public void passLicenseTest(UUID playerId, UUID attemptId) {
        if (attemptId == null) throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, "운전면허시험장 코스를 완주해야 면허를 받을 수 있어요.");
        record Attempt(UUID player, String status, double elapsed) {}
        Attempt a = db.sql("SELECT player_id,status,EXTRACT(EPOCH FROM clock_timestamp()-started_at) FROM driving_license_tests WHERE id=? FOR UPDATE")
                .param(attemptId).query((rs, n) -> new Attempt(rs.getObject(1, UUID.class), rs.getString(2), rs.getDouble(3))).optional().orElse(null);
        if (a == null || !a.player().equals(playerId))
            throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, "시험 기록을 찾지 못했어요. 출발선에서 다시 시작해 주세요.");
        if ("PASSED".equals(a.status())) return; // 응답을 못 받고 다시 보낸 합격 신고
        if (!"OPEN".equals(a.status())) throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, "이미 끝난 시험이에요. 출발선에서 다시 시작해 주세요.");
        double[] at = positions.outdoorPositionOf(playerId);
        // 이 프로세스가 지금 위치를 모름 (배포 전환 직후: REST 는 새 색, 섬 소켓은 아직 옛 색 · 잠깐 끊겨 다시 붙는 중).
        // "코스 밖" 이 아니라 "모름" 이다 → 판은 OPEN 그대로 두고, 화면이 섬에 다시 붙은 뒤 같은 판으로 다시 신고한다.
        if (at == null && a.elapsed() <= LICENSE_TEST_TTL_SECONDS)
            throw ApiV1Exception.detailed(ErrorCode.INVALID_STATE_TRANSITION, "섬 연결을 확인하고 있어요. 잠시 뒤 다시 채점할게요.", "retry", "island_position");
        String reason = a.elapsed() > LICENSE_TEST_TTL_SECONDS ? "expired"
                : a.elapsed() < LICENSE_TEST_MIN_SECONDS ? "too_fast"
                : !inLicenseYard(at) ? "away"
                : !positions.drivingOf(playerId) ? "not_driving"
                : null;
        if (reason != null) {
            db.sql("UPDATE driving_license_tests SET status='REJECTED',finished_at=now(),reject_reason=? WHERE id=?").params(reason, attemptId).update();
            throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, switch (reason) {
                case "expired" -> "시험을 시작한 지 너무 오래됐어요. 출발선에서 다시 시작해 주세요.";
                case "too_fast" -> "코스를 확인하지 못했어요. 처음부터 다시 달려 주세요.";
                case "away" -> "운전면허시험장 코스 안에서 시험을 마쳐야 해요.";
                default -> "차를 직접 운전해서 코스를 완주해야 해요.";
            });
        }
        db.sql("UPDATE driving_license_tests SET status='PASSED',finished_at=now() WHERE id=?").param(attemptId).update();
        db.sql("INSERT INTO player_driving_licenses(player_id) VALUES (?) ON CONFLICT(player_id) DO NOTHING")
                .param(playerId).update();
        reconcile(playerId); // 면허 단계면 완료 → 첫 레이스
    }

    private static boolean inLicenseYard(double[] at) {
        return at != null && at[0] >= LICENSE_YARD_X0 && at[0] <= LICENSE_YARD_X1 && at[1] >= LICENSE_YARD_Z0 && at[1] <= LICENSE_YARD_Z1;
    }
    private void requireInLicenseYard(UUID id, String message) {
        if (!inLicenseYard(positions.outdoorPositionOf(id))) throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, message);
    }
    /** 메인 스토리 면허 단계는 장내기능시험 합격 판이 있어야 인정 (예전 방식으로 받아 둔 면허만으로는 넘어가지 않음) */
    private boolean passedLicenseTest(UUID id) {
        return db.sql("SELECT EXISTS(SELECT 1 FROM driving_license_tests WHERE player_id=? AND status='PASSED')").param(id).query(Boolean.class).single();
    }

    @Transactional
    public void recordFailure(UUID playerId) {
        requireActive(playerId);
        incrementFailure(playerId);
    }

    public void recordFailureIfActive(UUID playerId) {
        if (!features.mainStory()) return;
        Boolean active = db.sql("SELECT EXISTS(SELECT 1 FROM main_story_progress WHERE player_id=? AND status='ACTIVE')")
                .param(playerId).query(Boolean.class).single();
        if (active) incrementFailure(playerId);
    }

    @Transactional
    public void combineClues(UUID playerId) {
        requireActive(playerId);
        reconcile(playerId);
        if (chapter(playerId) != 6) {
            throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, "다섯 개의 보물을 먼저 모아야 합니다.");
        }
        long treasures = db.sql("SELECT count(*) FROM player_treasures WHERE player_id=? AND story_chapter BETWEEN 1 AND 5")
                .param(playerId).query(Long.class).single();
        if (treasures < 5) {
            throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, "다섯 개의 보물을 먼저 모아야 합니다.");
        }
        completeStep(playerId, 6, "COMBINE_CLUES", Map.of("treasureCount", treasures));
        setStep(playerId, 6, "CLUE_JAMSIL");
    }

    /** 마지막 단서는 복잡한 수집 루프 없이 석촌호수의 러버덕을 직접 보고 끝낸다. */
    @Transactional
    public void viewedRubberDuck(UUID playerId) {
        requireActive(playerId);
        if (chapter(playerId) != 6 || !List.of("CLUE_JAMSIL", "EXPLORE_FINAL_LANDMARK").contains(step(playerId))) return;
        completeStep(playerId, 6, "CLUE_JAMSIL", Map.of("verifiedBy", "RUBBER_DUCK_INTERACTION", "place", "seokchon"));
        completeStep(playerId, 6, "EXPLORE_FINAL_LANDMARK", Map.of("verifiedBy", "RUBBER_DUCK_INTERACTION"));
        rewardTreasure(playerId, 6, "SEOUL_TREASURE_6");
        completeStep(playerId, 6, "UNLOCK_SECRET_STUDIO", Map.of("unlocks", "SECRET_STUDIO,DEMO_DAY"));
        db.sql("UPDATE main_story_progress SET status='COMPLETED',current_step='COMPLETED',completed_at=now(),updated_at=now() WHERE player_id=? AND current_chapter=6 AND current_step IN ('CLUE_JAMSIL','EXPLORE_FINAL_LANDMARK') AND status='ACTIVE'")
                .param(playerId).update();
        rewardCoins(playerId, ACT3_A_CORE_LOOP, ACT3_A_CORE_LOOP_BELLS);
    }

    @Transactional
    public void advanceWalkingChallenge(UUID playerId) {
        requireActive(playerId);
        int chapter = chapter(playerId);
        if ((chapter != 2 && chapter != 3) || !"WALKING_CHALLENGE".equals(step(playerId))) {
            throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, "도보 레이스 단계가 아닙니다.");
        }
        if (positions.drivingOf(playerId)) {
            throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, "자동차에서 내린 뒤 두 발로 체크인해 주세요.");
        }
        for (int index = 0; index < WALKING_CHALLENGE.size(); index++) {
            WalkingCheckpoint checkpoint = WALKING_CHALLENGE.get(index);
            if (hasStep(playerId, checkpoint.code())) continue;
            if (index > 0 && !walkingJourneyIsValid(playerId, WALKING_CHALLENGE.get(index - 1).code())) {
                resetWalkingChallenge(playerId);
                return;
            }
            requireNear(playerId, checkpoint.x(), checkpoint.z(), checkpoint.radius() + WALKING_EDGE_SLACK, checkpoint.message());
            if ("COMPLETE_WALKING_CHALLENGE".equals(checkpoint.code())) {
                completeStep(playerId, chapter, checkpoint.code(), Map.of("finish", checkpoint.place()));
                setStepIf(playerId, chapter, "WALKING_CHALLENGE", "GET_DRIVING_LICENSE");
            } else {
                completeStep(playerId, chapter, checkpoint.code(), Map.of(
                        "place", checkpoint.place(), "movementRevision", positions.walkingRevisionOf(playerId)));
            }
            return;
        }
    }

    private boolean walkingJourneyIsValid(UUID playerId, String checkpoint) {
        Long recorded = db.sql("""
                SELECT (evidence_json->>'movementRevision')::bigint
                  FROM main_story_step_completions
                 WHERE player_id=? AND story_version=1 AND step_code=?
                """).params(playerId, checkpoint).query(Long.class).optional().orElse(null);
        return recorded != null && recorded == positions.walkingRevisionOf(playerId);
    }

    private void resetWalkingChallenge(UUID playerId) {
        db.sql("""
                DELETE FROM main_story_step_completions
                 WHERE player_id=? AND story_version=1 AND step_code = ANY(?)
                """).params(playerId, WALKING_CODES.toArray(String[]::new)).update();
    }

    record WalkingCheckpoint(String code, double x, double z, double radius, String message, String place) {}

    private void incrementFailure(UUID playerId) {
        db.sql("""
                UPDATE main_story_progress SET consecutive_failures=LEAST(32767,consecutive_failures+1),
                  assist_level=CASE WHEN consecutive_failures+1>=3 THEN 2 WHEN consecutive_failures+1>=2 THEN 1 ELSE 0 END,
                  updated_at=now() WHERE player_id=? AND status='ACTIVE'
                """).param(playerId).update();
    }

    /**
     * Called only after the racing service has persisted a server-validated non-DNF result.
     * 일반전(기록 · 랭크) 한 판을 완주하면 2단계 첫 자동차가 끝난다 (아이템전 단계는 뺐다).
     * 예전 순서로 아이템전 단계에 머문 계정은 아이템전 완주로도 끝낸다.
     */
    @Transactional
    public void completedValidatedRace(UUID playerId, UUID raceId) {
        if (!features.mainStory()) return;
        Progress at = db.sql("""
                SELECT p.current_chapter, p.current_step
                  FROM main_story_progress p
                  JOIN player_driving_licenses l USING(player_id)
                  JOIN racing_results r ON r.player_id=p.player_id AND r.race_id=?
                 WHERE p.player_id=? AND p.status='ACTIVE' AND p.current_chapter IN (2,3) AND NOT r.dnf
                   AND ((p.current_step='COMPLETE_FIRST_RACE' AND r.mode NOT IN ('arcade','room_arcade'))
                     OR (p.current_step=? AND r.mode IN ('arcade','room_arcade')))
                """).params(raceId, playerId, COMPLETE_ITEM_RACE)
                .query((rs, n) -> new Progress(rs.getInt(1), rs.getString(2), "ACTIVE", null)).optional().orElse(null);
        if (at == null) return;
        int chapter = at.chapter();
        if ("COMPLETE_FIRST_RACE".equals(at.step())) {
            completeStep(playerId, chapter, "COMPLETE_FIRST_RACE", Map.of("raceId", raceId.toString(), "kind", "normal"));
        } else {
            completeStep(playerId, chapter, COMPLETE_ITEM_RACE, Map.of("raceId", raceId.toString(), "kind", "item"));
        }
        // 2단계 첫 자동차를 마치면 3단계 먹고살기로. 예전 순서로 3단계 운전에 있던 진행자는 4단계로.
        if (chapter == 2) finishChapterTwo(playerId);
        else finishChapterThree(playerId);
    }

    /** 부릉부릉 자동차 매장에서 첫 레이스 선물을 실제로 확인할 때 지급한다. */
    @Transactional
    public void receiveFirstVehicle(UUID playerId) {
        if (!features.mainStory()) return;
        Progress p = progress(playerId);
        if (p == null || !"ACTIVE".equals(p.status()) || p.chapter() != 3 || !"RECEIVE_FIRST_VEHICLE".equals(p.step())) {
            if (p != null && p.chapter() >= 3 && hasStep(playerId, "RECEIVE_FIRST_VEHICLE")) return;
            throw new IllegalStateException("첫 차를 살 단계가 아닙니다.");
        }
        // 1101 #11: 무료 기본 차는 없다. 면허를 딴 뒤 냥을 내고 산 차(AI 차 저장 · 차종 구매)만 인정한다
        UUID purchase = vehiclePurchase(playerId, stepCompletedAt(playerId, "GET_DRIVING_LICENSE", p.startedAt()));
        if (purchase == null) throw new IllegalStateException("냥을 내고 차를 사야 첫 차가 돼요. 차고 그리기에서 차를 만들어 저장해 주세요.");
        boughtFirstVehicle(playerId, purchase);
    }

    /** 첫 차 구매 인정 → 일반전 한 판 (이미 달렸으면 아이템전) */
    private void boughtFirstVehicle(UUID playerId, UUID coinTransactionId) {
        completeStep(playerId, 3, "RECEIVE_FIRST_VEHICLE", Map.of("verifiedBy", "paid_vehicle", "coinTransactionId", coinTransactionId.toString()));
        setStepIf(playerId, 3, "RECEIVE_FIRST_VEHICLE", hasStep(playerId, "COMPLETE_FIRST_RACE") ? COMPLETE_ITEM_RACE : "COMPLETE_FIRST_RACE");
    }

    /** 첫 차 + 일반전 + 아이템전까지 마치면 3장을 끝낸다. */
    private void finishChapterThree(UUID playerId) {
        rewardTreasure(playerId, 3, "SEOUL_TREASURE_3");
        db.sql("""
                UPDATE main_story_progress SET current_chapter=4,max_reached_chapter=GREATEST(max_reached_chapter,4),current_step='CONSULT_REALTOR',
                  consecutive_failures=0,assist_level=0,updated_at=now() WHERE player_id=? AND current_chapter=3
                """).param(playerId).update();
    }

    @Transactional
    public void reconcile(UUID playerId) {
        if (!features.mainStory()) return;
        Progress p = progress(playerId);
        if (p == null || !"ACTIVE".equals(p.status())) return;
        // 초기 베타에서 조작 연습에 머문 계정도 자유 탐험의 첫 단계부터 이어 간다.
        if (p.chapter() == 1 && "LEARN_CONTROLS".equals(p.step())) {
            setStepIf(playerId, "LEARN_CONTROLS", "TOUR_GWANGHWAMUN");
            p = progress(playerId);
        }
        // 멈춘 동안 재회 대화를 마친 계정(설정 · 옛 모달)도 다음 과제로 넘긴다.
        if (p != null && p.chapter() == 1 && "REUNION_TALK".equals(p.step()) && reunionDone(playerId)) {
            completeStep(playerId, 1, "REUNION_TALK", Map.of("via", "profile"));
            setStepIf(playerId, "REUNION_TALK", "TOUR_GWANGHWAMUN");
            p = progress(playerId);
        }
        // 1장 김싸피 왕복(RETURN_*)은 없어졌다. 그 단계에 머문 계정은 다음 과제로 옮기고, 발견까지 마친 계정은 폰 보고로 1장을 끝낸다.
        if (p != null && p.chapter() == 1 && LEGACY_RETURN_STEPS.containsKey(p.step())) {
            setStepIf(playerId, p.step(), LEGACY_RETURN_STEPS.get(p.step()));
            p = progress(playerId);
        }
        if (p != null && p.chapter() == 1 && "WALK_TO_HONGDAE".equals(p.step()) && inHongdae(playerId)) {
            arriveHongdae(playerId, "server_position");
            p = progress(playerId);
        }
        if (p != null && p.chapter() == 1 && "RETURN_WITH_DISCOVERY".equals(p.step())) {
            finishChapterOne(playerId, "RETURN_WITH_DISCOVERY");
            p = progress(playerId);
        }
        // '첫 장소 발견' 단계는 없어졌다. 그 단계에 머문 계정은 바로 1단계를 끝낸다.
        if (p != null && p.chapter() == 1 && "DISCOVER_FIRST_PLACE".equals(p.step())) {
            finishChapterOne(playerId, "DISCOVER_FIRST_PLACE");
            p = progress(playerId);
        }
        if (p != null && p.chapter() == 1 && "TALK_TO_LOCAL".equals(p.step()) && hasStep(playerId, "TALK_TO_LOCAL")) {
            finishChapterOne(playerId, "TALK_TO_LOCAL");
            p = progress(playerId);
        }
        if (p != null && p.chapter() == 2 && CREATE_STARTER_VEHICLE.equals(p.step())) {
            if (hasStep(playerId, CREATE_STARTER_VEHICLE)) afterStarterVehicle(playerId);
            // 2·3단계 하위 퀘스트 교체 전 '첫 자동차'에 바로 들어온 진행자: 면허부터 (아직 차를 안 만들었다)
            else if (!hasStep(playerId, "GET_DRIVING_LICENSE"))
                setStepIf(playerId, 2, CREATE_STARTER_VEHICLE, "GET_DRIVING_LICENSE");
            p = progress(playerId);
        }
        if (p != null && p.chapter() == 3 && LIVELIHOOD_STEPS.contains(p.step())) {
            // 배포 중 EARN_FIRST_BELL에 머문 계정도 새 순차 체험의 첫 단계부터 이어 간다.
            if ("EARN_FIRST_BELL".equals(p.step())) {
                setStepIf(playerId, 3, "EARN_FIRST_BELL", "TRY_DELIVERY");
                p = progress(playerId);
            }
            Instant since = phaseStartedAt(playerId, 2, p.startedAt());
            // 보리에게 가는 길: 이번 장에서 이미 배달까지 했으면 도착으로 친다 (보리와 대화 · 왕십리 하차는 이벤트로).
            // 장소 발견은 시각을 보지 않아 다시 시작한 장에서 예전 발견이 통과시키므로 쓰지 않는다.
            if ("RIDE_TO_BORI".equals(p.step()) && earnedDeliveryBell(playerId, since)) {
                arriveBori(playerId, Map.of("verifiedBy", "fruit_delivery_reward"));
                p = progress(playerId);
            }
            if ("TRY_DELIVERY".equals(p.step()) && earnedDeliveryBell(playerId, since)) {
                completeStep(playerId, 3, "TRY_DELIVERY", Map.of("verifiedBy", "fruit_delivery_reward"));
                setStepIf(playerId, 3, "TRY_DELIVERY", "MEET_YUNA");
                p = progress(playerId);
            }
            // MEET_YUNA 는 유나와 이야기해야만 통과 (metYuna). 강남역 장소 발견(지나가기)으로는 넘기지 않는다 (1102)
            if ("TRY_MINIGAME".equals(p.step()) && earnedMinigameBell(playerId, stepCompletedAt(playerId, "TRY_DELIVERY", since))) {
                completeStep(playerId, 3, "TRY_MINIGAME", Map.of("verifiedBy", "camera_game_reward"));
                completeStep(playerId, 3, "EARN_FIRST_BELL", Map.of("verifiedBy", "delivery_and_minigame"));
                // 생활 정착 지원금 520냥: 예전엔 낚시를 마치면 줬다. 낚시가 빠져 미니게임을 마칠 때 (시청 민원실에서 받음)
                grantFarmStarterFund(playerId);
                completeStep(playerId, 3, "FARM_STARTER_FUND", Map.of("coins", FARM_STARTER_FUND));
                setStepIf(playerId, 3, "TRY_MINIGAME", ACT1_INCOME_STEP);
                p = progress(playerId);
            }
            // 낚시 · 농사는 메인에서 뺐다: 그 단계에 머문 진행자는 첫 생활비 모으기로 (완료 기록 · 지원금은 그대로)
            if (REMOVED_LIVELIHOOD_STEPS.contains(p.step())) {
                grantFarmStarterFund(playerId); // 낚시 단계에 있어 아직 못 받은 진행자도 한 번 (이미 받았으면 그대로)
                setStepIf(playerId, 3, p.step(), ACT1_INCOME_STEP);
                p = progress(playerId);
            }
            // 3단계 마무리: 3단계 시작 뒤 서로 다른 수입 원장 2종 + 누적 순수입 목표. 지원금 · 관리자 지급 · 카지노는 세지 않는다.
            if (ACT1_INCOME_STEP.equals(p.step())) {
                Act1Income income = act1Income(playerId, since);
                if (act1NetIncomeTarget <= 0 || income.met(act1NetIncomeTarget)) {
                    completeStep(playerId, 3, ACT1_INCOME_STEP, Map.of("verifiedBy", "income_ledgers",
                            "netIncome", income.net(), "sources", income.sources()));
                    finishLivelihoodOnboarding(playerId);
                    p = progress(playerId);
                }
            }
        }
        // 운전 단계: 지금은 2단계. 예전 순서로 3단계 운전에 있던 진행자도 같은 전이를 쓴다.
        if (p != null && (p.chapter() == 2 || p.chapter() == 3) && DRIVING_STEPS.contains(p.step())) {
            int chapter = p.chapter();
            Instant since = phaseStartedAt(playerId, chapter - 1, p.startedAt());
            // 첫 차 그리기 · 장착은 필수에서 뺐음: 머물던 계정은 면허 시험부터 (완료 기록 · 보상은 그대로).
            // 두 발 레이스는 메인에서 뺐다: 그 단계에 머문 계정은 면허 시험으로 (체크포인트 기록은 그대로)
            if (REMOVED_PHASE_THREE_STEPS.contains(p.step()) || "WALKING_CHALLENGE".equals(p.step())) {
                setStepIf(playerId, chapter, p.step(), "GET_DRIVING_LICENSE");
                p = progress(playerId);
            }
            // 장내기능시험 미니게임에 합격해야 면허 단계 완료 (단계 전에 미리 합격한 판도 인정 · 시험 없이 받은 예전 면허는 불인정)
            if ("GET_DRIVING_LICENSE".equals(p.step()) && passedLicenseTest(playerId)) {
                completeStep(playerId, chapter, "GET_DRIVING_LICENSE", Map.of("licenseType", "SEOUL_BASIC", "verifiedBy", "driving_license_test"));
                // 2단계: 면허 → 정면 · 측면 첫 자동차. 예전 3단계 진행자는 차를 이미 만들었으니 바로 일반전.
                setStepIf(playerId, chapter, "GET_DRIVING_LICENSE",
                        chapter == 2 && !hasStep(playerId, CREATE_STARTER_VEHICLE) ? CREATE_STARTER_VEHICLE : "COMPLETE_FIRST_RACE");
                p = progress(playerId);
            }
            // 아이템전 단계는 뺐다: 거기 머문 계정(일반전은 이미 완주)은 바로 단계를 끝낸다
            if (COMPLETE_ITEM_RACE.equals(p.step()) || "COMPLETE_FIRST_RACE".equals(p.step()) && hasStep(playerId, "COMPLETE_FIRST_RACE")) {
                if (chapter == 2) finishChapterTwo(playerId);
                else finishChapterThree(playerId);
                p = progress(playerId);
            }
            // 1101 #11: 첫 차 저축 단계는 없어졌다 (1막 목표를 2,000냥으로 올려 그 돈으로 산다) → 차 사기로
            if (SAVE_FOR_FIRST_CAR.equals(p.step())) {
                setStepIf(playerId, 3, SAVE_FOR_FIRST_CAR, "RECEIVE_FIRST_VEHICLE");
                p = progress(playerId);
            }
            // 첫 차: 면허를 딴 뒤 냥을 내고 산 차(AI 차 저장 · 차종 구매)를 인정한다 (무료 초급 차는 없음)
            UUID purchase = "RECEIVE_FIRST_VEHICLE".equals(p.step())
                    ? vehiclePurchase(playerId, stepCompletedAt(playerId, "GET_DRIVING_LICENSE", since)) : null;
            if (purchase != null) {
                boughtFirstVehicle(playerId, purchase);
                p = progress(playerId);
            }
        }
        if (p != null && p.chapter() == 4) {
            Instant since = phaseStartedAt(playerId, 3, p.startedAt());
            // S6 이전 4장 진행자는 현금으로 산 집을 다시 사지 않는다. 이미 완료된 BUY 기록을 표식으로 삼아
            // 현재 4장 안에서만 보유 집 담보 100냥 대출 경로로 돌린다. 5장 이후 계정은 절대 되돌리지 않는다.
            if (legacyPhaseFourWithoutStoryLoan(playerId, since)
                    && List.of("PLACE_FIRST_FURNITURE", "INVITE_NPC_HOME", "TALK_WITH_AI_NPC", "BUILD_NPC_AFFECTION").contains(p.step())) {
                setStep(playerId, 4, "BUY_FIRST_HOME");
                p = progress(playerId);
            }
            // 집 초대 · 김싸피 AI 대화는 필수에서 뺐음: 그 단계에 머물던 계정은 주민 부탁으로 넘긴다 (보상은 그대로).
            // 상환 전에 그 단계로 온 예전 계정은 대출 상환부터 한다.
            if (REMOVED_PHASE_FOUR_STEPS.contains(p.step())) {
                setStepIf(playerId, 4, p.step(), hasStep(playerId, "REPAY_STORY_LOAN") ? "TRY_TEAM_SPORT" : "REPAY_STORY_LOAN");
                p = progress(playerId);
            }
            // 가구 배치도 필수에서 뺐음 (집 꾸미기는 완료 조건이 아니다, 2번작업 5단계): 상환 전이면 상환, 끝났으면 유지비 정산으로.
            if ("PLACE_FIRST_FURNITURE".equals(p.step())) {
                setStepIf(playerId, 4, p.step(), hasStep(playerId, "REPAY_STORY_LOAN") ? afterRepay() : "REPAY_STORY_LOAN");
                p = progress(playerId);
            }
            StoryLoan storyLoan = storyLoan(playerId, since);
            if ("BUY_FIRST_HOME".equals(p.step()) && storyLoan != null) {
                completeStep(playerId, 4, "BUY_FIRST_HOME", Map.of(
                        "verifiedBy", storyLoan.path(), "loanId", storyLoan.loanId(), "propertyId", storyLoan.propertyId()));
                setStepIf(playerId, 4, "BUY_FIRST_HOME", "REPAY_STORY_LOAN");
                p = progress(playerId);
            }
            // 상환 판정은 설정을 켠 시점부터 이 단계에 머문 계정에만 적용된다 (이미 지난 계정은 되돌리지 않는다, 11번 4-c).
            StoryLoanRepayment repaid = "REPAY_STORY_LOAN".equals(p.step()) && storyLoan != null ? repayment(playerId, storyLoan.loanId()) : null;
            if (repaid != null && repaid.met()) {
                completeStep(playerId, 4, "REPAY_STORY_LOAN", Map.of(
                        "verifiedBy", "LOAN_REPAY", "loanId", storyLoan.loanId(),
                        "principalRepaid", repaid.principalRepaid(), "repayBps", pacing.firstHomeRepayBps()));
                setStepIf(playerId, 4, "REPAY_STORY_LOAN", afterRepay());
                p = progress(playerId);
            }
            // 유지비 정산 (2번작업 5단계): 4장 시작 뒤 주간 유지비를 한 번 내고, 지갑에 목표 잔액 이상을 남긴다. 음수면 관문을 끈다(롤백).
            //  순서는 묻지 않는다 (1102): 낸 순간 잔액이 모자랐어도 그 뒤 지갑이 목표 이상이 되면 완료 — 예전엔 다음 주까지 막혔다
            if (SETTLE_UPKEEP.equals(p.step())) {
                UpkeepPaid paid = upkeepPaid(playerId, since);
                UpkeepPaid later = paid == null && upkeepKeepBalance >= 0 ? upkeepThenBalance(playerId, since) : null;
                if (upkeepKeepBalance < 0 || paid != null || later != null) {
                    completeStep(playerId, 4, SETTLE_UPKEEP, paid != null
                            ? Map.of("verifiedBy", "upkeep_settlements", "settlementId", paid.id().toString(), "balanceAfter", paid.balanceAfter())
                            : later != null ? Map.of("verifiedBy", "upkeep_then_balance", "settlementId", later.id().toString(), "balanceNow", later.balanceAfter())
                            : Map.of("gateDisabled", true));
                    setStepIf(playerId, 4, SETTLE_UPKEEP, "TRY_TEAM_SPORT");
                    p = progress(playerId);
                }
            }
            // 4장 주민 부탁은 뺐음 (5장 '주민이랑 친해지기'와 같은 일, 1102): 그 단계에 머물던 계정은 오리배로 넘긴다.
            if ("BUILD_NPC_AFFECTION".equals(p.step())) {
                setStepIf(playerId, 4, "BUILD_NPC_AFFECTION", "TRY_TEAM_SPORT");
                p = progress(playerId);
            }
            // 오리배는 4장에서 마지막으로 끝낸 단계 뒤부터 센다
            if ("TRY_TEAM_SPORT".equals(p.step())
                    && completedDuckboat(playerId, phaseStartedAt(playerId, 4, since))) {
                completeStep(playerId, 4, "TRY_TEAM_SPORT", Map.of("verifiedBy", "duckboat_result"));
            }
            if (hasStep(playerId, "TRY_TEAM_SPORT") && gates.allowsEntry("ACT3")) {
                rewardTreasure(playerId, 4, "SEOUL_TREASURE_4");
                db.sql("UPDATE main_story_progress SET current_chapter=5,max_reached_chapter=GREATEST(max_reached_chapter,5),current_step='FULFILL_NPC_COMMISSION',updated_at=now() WHERE player_id=? AND current_chapter=4")
                        .param(playerId).update();
                // 2차 메인 완료: B급 전체 해금 + 스토리 체험 보상
                rewardCoins(playerId, ACT2_B_EXPERIENCE, ACT2_B_EXPERIENCE_BELLS);
                p = progress(playerId);
            }
        }
        if (p != null && p.chapter() == 5) {
            Instant since = phaseStartedAt(playerId, 4, p.startedAt());
            // 2D 그림 · AI 3D 변환 · 작품 사용은 필수에서 뺐음: 머물던 계정은 주민 의뢰부터 이어 간다 (보상은 그대로).
            if (REMOVED_PHASE_FIVE_STEPS.contains(p.step())) {
                setStepIf(playerId, 5, p.step(), "FULFILL_NPC_COMMISSION");
                p = progress(playerId);
            }
            // 주민이랑 친해지기: 오리배 뒤 아무 주민 부탁이나 하나 (종류 상관없음, 4장 주민 부탁을 여기로 옮김 1102)
            if ("FULFILL_NPC_COMMISSION".equals(p.step()) && completedNpcRequest(playerId, since)) {
                completeStep(playerId, 5, "FULFILL_NPC_COMMISSION", Map.of("verifiedBy", "npc_requests"));
            }
            if (hasStep(playerId, "FULFILL_NPC_COMMISSION")) {
                rewardTreasure(playerId, 5, "SEOUL_TREASURE_5");
                db.sql("UPDATE main_story_progress SET current_chapter=6,max_reached_chapter=GREATEST(max_reached_chapter,6),current_step='COMBINE_CLUES',updated_at=now() WHERE player_id=? AND current_chapter=5")
                        .param(playerId).update();
                p = progress(playerId);
            }
        }
    }

    /** 몽실 고정 상담 선택을 서버 프로필에 저장한 트랜잭션에서만 4장 첫 단계를 끝낸다. */
    @Transactional
    public void completedRealtorConsultation(UUID playerId, String reason) {
        if (!features.mainStory()) return;
        Progress p = progress(playerId);
        if (p == null || !"ACTIVE".equals(p.status()) || p.chapter() != 4 || !"CONSULT_REALTOR".equals(p.step())) return;
        completeStep(playerId, 4, "CONSULT_REALTOR", Map.of("npc", "mongsil", "reason", safeEvidence(reason)));
        setStepIf(playerId, 4, "CONSULT_REALTOR", "BUY_FIRST_HOME");
    }

    /** 1장 끝 폰 보고: 김싸피에게 돌아가지 않아도 발견하자마자 정착 보상 · 첫 보물을 주고 2장으로 넘긴다. */
    private void finishChapterOne(UUID playerId, String fromStep) {
        if (!gates.allowsEntry("ACT1")) return; // 1막 신규 진입을 껐으면 지금 단계에 머문다 (켜면 다음 정리에서 이어 감)
        completeStep(playerId, 1, "REPORT_FIRST_DISCOVERY", Map.of("via", "phone"));
        cityHallCoins(playerId, "SEOUL_ARRIVAL_BONUS", SEOUL_ARRIVAL_BONUS, "🏛️ 서울 정착 지원금 1,000냥",
                "서울섬 첫날을 무사히 마친 주민에게 주는 정착 지원금이에요. 김싸피가 시청에 말해 두었어요. "
                        + "광화문광장 옆 서울시청 민원실에 가서 1,000냥을 받아 가세요.");
        rewardTreasure(playerId, 1, "SEOUL_TREASURE_1");
        db.sql("""
                UPDATE main_story_progress SET current_chapter=2,max_reached_chapter=GREATEST(max_reached_chapter,2),current_step='GET_DRIVING_LICENSE',
                  consecutive_failures=0,assist_level=0,updated_at=now()
                 WHERE player_id=? AND current_chapter=1 AND current_step=?
                """).params(playerId, fromStep).update();
    }

    @Transactional
    public void reconcileSideMissions(UUID playerId, boolean casinoEnabled) {
        if (!casinoEnabled || !features.mainStory()) return;
        Progress p = progress(playerId);
        if (p == null || p.chapter() < 3 || hasStep(playerId, "SIDE_CASINO_FIRST_SPIN")) return;
        Instant unlockedAt = phaseStartedAt(playerId, 2, p.startedAt());
        Boolean played = db.sql("""
                SELECT EXISTS(SELECT 1 FROM casino_spins WHERE player_id=? AND created_at>=?)
                    OR EXISTS(SELECT 1 FROM casino_chip_spins WHERE player_id=? AND created_at>=?)
                """).params(playerId, Timestamp.from(unlockedAt),playerId,Timestamp.from(unlockedAt)).query(Boolean.class).single();
        if (!played) return;
        completeStep(playerId, p.chapter(), "SIDE_CASINO_FIRST_SPIN", Map.of("verifiedBy", "casino_spins_or_chip_spins"));
        rewardCoins(playerId, "SIDE_CASINO_BONUS", 250);
    }

    /** 세 생활 체험을 끝낸 신규 주민이 텃밭 1칸(500)과 가장 싼 씨앗(20)을 마련할 수 있는 일회성 지원금 (서울시청 민원실에서 받음). */
    private void grantFarmStarterFund(UUID playerId) {
        cityHallCoins(playerId, "FARM_STARTER_FUND", FARM_STARTER_FUND, "🌱 생활 정착 지원금 520냥",
                "김싸피가 신청해 둔 생활 정착 지원금이에요. 광화문광장 옆 서울시청 민원실에 가서 520냥을 받아 가세요. "
                        + "받은 돈으로 부동산에서 농장 땅(텃밭)을 사고, 농장 상점에서 씨앗을 사서 첫 농사를 지어 보세요.");
    }

    /**
     * 서울시청 민원실에서 받는 일회성 스토리 지원금. 지갑에 바로 넣지 않고 냥 첨부 메일(dedupe_key "story:" + rewardCode,
     * MailService.CITY_HALL_KEYS)로 알린다 — 회원이 민원실에 가서 받아야 들어간다 (MailService.claimAtCityHall).
     * main_story_reward_claims 는 메일을 보낼 때 한 번 남긴다 (한 사람에게 한 통). 받은 뒤에는 냥 내역이 같은 작업으로 묶여 금액이 보인다.
     */
    private void cityHallCoins(UUID playerId, String rewardCode, long amount, String title, String body) {
        if (db.sql("SELECT EXISTS(SELECT 1 FROM main_story_reward_claims WHERE player_id=? AND reward_code=?)")
                .params(playerId, rewardCode).query(Boolean.class).single()) return;
        UUID operation = operation(playerId, rewardCode);
        mail.sendCoins(playerId, MailService.Kind.STORY_REWARD, title, body,
                Map.of("type", "STORY_REWARD", "rewardCode", rewardCode, "amount", amount),
                "story:" + rewardCode, amount, "MAIN_STORY_REWARD", operation);
        db.sql("""
                INSERT INTO main_story_reward_claims(player_id,reward_code,reward_type,business_operation_id)
                VALUES (?,?,'COIN',?)
                """).params(playerId, rewardCode, operation).update();
        commit(operation, Map.of("coins", amount, "delivery", "MAIL"));
    }

    private void rewardCoins(UUID playerId, String rewardCode, long amount) {
        if (db.sql("SELECT EXISTS(SELECT 1 FROM main_story_reward_claims WHERE player_id=? AND reward_code=?)")
                .params(playerId, rewardCode).query(Boolean.class).single()) return;
        UUID operation = operation(playerId, rewardCode);
        long balance = db.sql("UPDATE players SET coin_balance=coin_balance+?,row_version=row_version+1,updated_at=now() WHERE id=? RETURNING coin_balance")
                .params(amount, playerId).query(Long.class).single();
        db.sql("""
                INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id)
                VALUES (?,?,?,?,'MAIN_STORY_REWARD',?,?)
                """).params(UUID.randomUUID(), playerId, amount, balance, operation, operation).update();
        db.sql("""
                INSERT INTO main_story_reward_claims(player_id,reward_code,reward_type,business_operation_id)
                VALUES (?,?,'COIN',?)
                """).params(playerId, rewardCode, operation).update();
        commit(operation, Map.of("coins", amount, "coinBalance", balance));
    }

    /** 관리자가 차수를 건너뛰어 켰을 때: 깬 차수(1..cleared)의 보물만 채움 (냥 보상은 없음 · 이미 있으면 그대로) → 6장 단서 조합이 막히지 않게 */
    @Transactional
    public void grantStoryTreasuresThrough(UUID playerId, int cleared) {
        for (int c = 1; c <= Math.min(cleared, 6); c++) rewardTreasure(playerId, c, "SEOUL_TREASURE_" + c);
    }

    private void rewardTreasure(UUID playerId, int chapter, String code) {
        if (!features.treasureCollection()) return;
        if (db.sql("SELECT EXISTS(SELECT 1 FROM player_treasures WHERE player_id=? AND treasure_code=?)")
                .params(playerId, code).query(Boolean.class).single()) return;
        UUID operation = operation(playerId, code);
        db.sql("INSERT INTO player_treasures(player_id,treasure_code,story_chapter,business_operation_id) VALUES (?,?,?,?) ON CONFLICT DO NOTHING")
                .params(playerId, code, chapter, operation).update();
        db.sql("INSERT INTO main_story_reward_claims(player_id,reward_code,reward_type,business_operation_id) VALUES (?,?,'TREASURE',?) ON CONFLICT(player_id,reward_code) DO NOTHING")
                .params(playerId, code, operation).update();
        commit(operation, Map.of("treasureCode", code));
    }

    private UUID operation(UUID playerId, String key) {
        UUID existing = db.sql("SELECT id FROM business_operations WHERE actor_player_id=? AND operation_type='MAIN_STORY_REWARD' AND idempotency_key=?")
                .params(playerId, key).query(UUID.class).optional().orElse(null);
        if (existing != null) return existing;
        UUID id = UUID.randomUUID();
        db.sql("INSERT INTO business_operations(id,actor_player_id,operation_type,idempotency_key,request_hash) VALUES (?,?,'MAIN_STORY_REWARD',?,?)")
                .params(id, playerId, key, HASH).update();
        return id;
    }

    private void commit(UUID operation, Map<String, ?> body) {
        String json = body.entrySet().stream().map(e -> "\"" + e.getKey() + "\":\"" + e.getValue() + "\"")
                .reduce((a, b) -> a + "," + b).map(s -> "{" + s + "}").orElse("{}");
        db.sql("UPDATE business_operations SET status='COMMITTED',response_status=200,response_body_json=CAST(? AS jsonb),completed_at=now() WHERE id=?")
                .params(json, operation).update();
    }

    private void completeStep(UUID playerId, int chapter, String code, Map<String, ?> evidence) {
        String json = evidence.entrySet().stream().map(e -> "\"" + e.getKey() + "\":\"" + e.getValue() + "\"")
                .reduce((a, b) -> a + "," + b).map(s -> "{" + s + "}").orElse("{}");
        db.sql("""
                INSERT INTO main_story_step_completions(player_id,story_version,chapter,step_code,evidence_json)
                VALUES (?,1,?,?,CAST(? AS jsonb)) ON CONFLICT(player_id,story_version,step_code) DO NOTHING
                """).params(playerId, chapter, code, json).update();
    }

    private void setStep(UUID playerId, int chapter, String step) {
        db.sql("UPDATE main_story_progress SET current_chapter=?,max_reached_chapter=GREATEST(max_reached_chapter,?),current_step=?,consecutive_failures=0,assist_level=0,updated_at=now() WHERE player_id=? AND current_chapter<=?")
                .params(chapter, chapter, step, playerId, chapter).update();
    }
    private void setStepIf(UUID playerId, String expected, String next) {
        db.sql("UPDATE main_story_progress SET current_step=?,consecutive_failures=0,assist_level=0,updated_at=now() WHERE player_id=? AND current_chapter=1 AND current_step=?")
                .params(next, playerId, expected).update();
    }
    private void setStepIf(UUID playerId, int chapter, String expected, String next) {
        db.sql("UPDATE main_story_progress SET current_step=?,consecutive_failures=0,assist_level=0,updated_at=now() WHERE player_id=? AND current_chapter=? AND current_step=?")
                .params(next, playerId, chapter, expected).update();
    }
    private String step(UUID id) { return db.sql("SELECT current_step FROM main_story_progress WHERE player_id=?").param(id).query(String.class).single(); }
    private void requireKimssafyTutorial() {
        if (!features.kimssafyTutorial()) throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, "김싸피 튜토리얼이 비활성화되어 있습니다.");
    }
    private void requireCheckpoint(UUID id, WalkingCheckpoint checkpoint) {
        double[] at = positions.outdoorPositionOf(id);
        double distance = at == null ? Double.MAX_VALUE : Math.hypot(at[0] - checkpoint.x(), at[1] - checkpoint.z());
        if (distance > checkpoint.radius()) {
            throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, checkpoint.message());
        }
    }
    private boolean reunionDone(UUID id) { return db.sql("SELECT COALESCE((story->>'reunionDone')::boolean,false) FROM player_profiles WHERE player_id=?").param(id).query(Boolean.class).optional().orElse(false); }
    private boolean hasStep(UUID id, String step) { return db.sql("SELECT EXISTS(SELECT 1 FROM main_story_step_completions WHERE player_id=? AND step_code=?)").params(id, step).query(Boolean.class).single(); }
    /** 1막 수입 현황: 서로 다른 수입 원장 수 · 순수입 (수입 − 농사 비용). */
    public record Act1Income(int sources, long net) {
        boolean met(long target) { return sources >= ACT1_INCOME_SOURCES && net >= target; }
    }

    /** 2단계 완료: 면허 · 첫 자동차 · 일반전을 마치면 3단계 먹고살기로. */
    private void finishChapterTwo(UUID playerId) {
        if (!gates.allowsEntry("ACT2")) return;
        rewardTreasure(playerId, 2, "SEOUL_TREASURE_2");
        db.sql("UPDATE main_story_progress SET current_chapter=3,max_reached_chapter=GREATEST(max_reached_chapter,3),current_step='RIDE_TO_BORI',updated_at=now() WHERE player_id=? AND current_chapter=2 AND current_step IN ('COMPLETE_FIRST_RACE',?)")
                .params(playerId, COMPLETE_ITEM_RACE).update();
    }

    /** 3단계 먹고살기를 마치면 체험 보상과 함께 4단계로. */
    private void finishLivelihoodOnboarding(UUID playerId) {
        rewardCoins(playerId, ACT1_C_EXPERIENCE, ACT1_C_EXPERIENCE_BELLS);
        finishChapterThree(playerId);
    }

    /** 1막 시작(since) 뒤의 실제 수입 원장만 센다. 수입원 목록은 IncomeSource 표 (카지노 제외). */
    public Act1Income act1Income(UUID playerId, Instant since) {
        List<String> reasons = IncomeSource.incomeReasons();
        var row = db.sql("""
                SELECT COUNT(DISTINCT reason_type) FILTER (WHERE amount>0 AND reason_type IN (:reasons)) AS sources,
                       COALESCE(SUM(amount) FILTER (WHERE amount>0 AND reason_type IN (:reasons)),0)
                     + COALESCE(SUM(amount) FILTER (WHERE reason_type IN ('FARM_SEED_BUY','FARM_FERTILIZER_BUY')),0) AS net
                FROM coin_transactions WHERE player_id=:p AND created_at>=:since
                """).param("reasons", reasons).param("p", playerId).param("since", Timestamp.from(since))
                .query().singleRow();
        return new Act1Income(((Number) row.get("sources")).intValue(), ((Number) row.get("net")).longValue());
    }

    /** 상환 다음 단계: 유지비 관문이 켜져 있으면 유지비 정산, 아니면 오리배. */
    private String afterRepay() {
        return upkeepKeepBalance < 0 ? "TRY_TEAM_SPORT" : SETTLE_UPKEEP;
    }

    public record UpkeepPaid(UUID id, long balanceAfter) {}

    /** since 뒤 유지비 정산 중 낸 뒤 잔액이 목표 이상인 첫 건 (없으면 null). */
    public UpkeepPaid upkeepPaid(UUID playerId, Instant since) {
        return db.sql("""
                SELECT id,balance_after FROM upkeep_settlements WHERE player_id=? AND created_at>=? AND balance_after>=?
                 ORDER BY created_at LIMIT 1
                """).params(playerId, Timestamp.from(since), Math.max(0, upkeepKeepBalance))
                .query((rs, i) -> new UpkeepPaid(rs.getObject(1, UUID.class), rs.getLong(2))).optional().orElse(null);
    }

    /** since 뒤 유지비를 한 번이라도 냈고 지금 지갑이 목표 이상이면 그 첫 정산 + 지금 잔액 (없으면 null). */
    private UpkeepPaid upkeepThenBalance(UUID playerId, Instant since) {
        return db.sql("""
                SELECT s.id, p.coin_balance FROM upkeep_settlements s JOIN players p ON p.id=s.player_id
                 WHERE s.player_id=? AND s.created_at>=? AND p.coin_balance>=?
                 ORDER BY s.created_at LIMIT 1
                """).params(playerId, Timestamp.from(since), upkeepKeepBalance)
                .query((rs, i) -> new UpkeepPaid(rs.getObject(1, UUID.class), rs.getLong(2))).optional().orElse(null);
    }

    /** 첫 차 저축 목표 (0 이면 이 관문을 끈다). */
    public long firstCarSavingsTarget() {
        return firstCarSavingsTarget;
    }

    /** 유지비 정산 뒤 남길 잔액 (음수면 이 관문을 끈다). */
    public long upkeepKeepBalance() {
        return upkeepKeepBalance;
    }

    /** 진행률 기준 시각 (임무 카드): 지금 장 시작, 첫 차 저축은 첫 레이스 완료 시각. */
    public Instant progressSince(UUID playerId, int chapter, String step, Instant startedAt) {
        Instant since = phaseStartedAt(playerId, chapter - 1, startedAt);
        return SAVE_FOR_FIRST_CAR.equals(step) ? stepCompletedAt(playerId, "COMPLETE_FIRST_RACE", since) : since;
    }

    /** 1막 순수입 목표 (0 이면 이 관문을 끈다). */
    public long act1NetIncomeTarget() {
        return act1NetIncomeTarget;
    }

    private boolean earnedDeliveryBell(UUID id, Instant since) { return db.sql("""
            SELECT EXISTS(SELECT 1 FROM coin_transactions ct
              JOIN quest_runs qr ON qr.id=ct.reason_id
              JOIN quest_definitions q ON q.id=qr.quest_definition_id
             WHERE ct.player_id=? AND ct.amount>0 AND ct.reason_type='QUEST_REWARD'
               AND q.code='FRUIT_DELIVERY_001' AND ct.created_at>=?)
            """).params(id, Timestamp.from(since)).query(Boolean.class).single(); }
    private boolean earnedMinigameBell(UUID id, Instant since) { return db.sql("""
            SELECT EXISTS(SELECT 1 FROM coin_transactions ct
              JOIN business_operations bo ON bo.id=ct.business_operation_id
              JOIN minigame_runs mr ON mr.id=ct.reason_id AND mr.player_id=ct.player_id
             WHERE ct.player_id=? AND ct.amount>0 AND ct.reason_type='GAME_REWARD' AND ct.created_at>=?
               AND bo.operation_type='MINIGAME_RUN' AND mr.status='ACCEPTED'
               AND mr.game_id=?)
            """).params(id, Timestamp.from(since), STORY_MINIGAME).query(Boolean.class).single(); }
    /**
     * 미니게임 미션(TRY_MINIGAME): 강남역 무대 연습생 유나의 K-팝 포즈 챌린지를 끝내고 보상 냥(GAME_REWARD)을 받은 판 (배달 이후).
     * 입력 방식은 묻지 않는다 (키보드 판도 인정 · 카메라 몸 인식 ×4 는 GameCatalog 가 MEDIAPIPE 판에만 준다).
     * 2026-11-02: '처음 해 보는 아무 카메라 게임' → 유나 춤 게임으로 바꿈 (전에 해 봤어도 이 단계에서 다시 끝내면 인정).
     * 프론트 cameraGames.js STORY_MINIGAME 과 같아야 한다.
     */
    static final String STORY_MINIGAME = "kpop";
    private boolean earnedReason(UUID id, String reason, Instant since) { return db.sql("""
            SELECT EXISTS(SELECT 1 FROM coin_transactions
             WHERE player_id=? AND amount>0 AND reason_type=? AND created_at>=?)
            """).params(id, reason, Timestamp.from(since)).query(Boolean.class).single(); }
    private boolean performedOperation(UUID id, String operationType, Instant since) { return db.sql("""
            SELECT EXISTS(SELECT 1 FROM business_operations
             WHERE actor_player_id=? AND operation_type=? AND status='COMMITTED' AND created_at>=?)
            """).params(id, operationType, Timestamp.from(since)).query(Boolean.class).single(); }
    /**
     * 4/4 농사 '심고 물 주기' 완료: 이 단계에서 물을 줬거나, 지금 내 텃밭에 물을 줘서 자라는 칸이 있다.
     * 낚시를 끝내기 전에 미리 심고 물을 준 계정(검토 모드로 건너뛴 계정 포함)도 텃밭에 왔을 때 막히지 않게 지금 상태도 본다.
     * 임무 카드의 농사 체크리스트(MainStoryService.farmingStep)도 같은 기준을 쓴다.
     */
    public boolean farmWatered(UUID id, Instant since) {
        return performedOperation(id, "FARM_WATER", since) || db.sql("""
                SELECT EXISTS(SELECT 1 FROM farm_plots fp JOIN owned_assets oa ON oa.id=fp.property_asset_id
                  JOIN property_instances pi ON pi.owned_asset_id=oa.id AND pi.released_at IS NULL
                 WHERE oa.owner_player_id=? AND oa.lifecycle_status='ACTIVE' AND fp.crop_code IS NOT NULL
                   AND (fp.stage>0 OR fp.stage_ready_at IS NOT NULL))
                """).param(id).query(Boolean.class).single();
    }
    /** 농사 체크리스트용: 낚시를 끝낸 뒤(없으면 장 시작 뒤) 물을 줬는가 */
    public boolean farmWateredThisStep(UUID id, Instant chapterStartedAt) {
        return farmWatered(id, stepCompletedAt(id, "TRY_FISHING", phaseStartedAt(id, 2, chapterStartedAt)));
    }
    private boolean harvestedCrop(UUID id, Instant since) { return db.sql("""
            SELECT EXISTS(SELECT 1 FROM item_transactions
             WHERE player_id=? AND reason_type='FARM_HARVEST' AND quantity_delta>0 AND created_at>=?)
            """).params(id, Timestamp.from(since)).query(Boolean.class).single(); }
    private boolean completedFarmLoop(UUID id, Instant since) { return db.sql("""
            SELECT EXISTS(
              SELECT 1 FROM item_transactions harvested
              JOIN item_transactions sold
                ON sold.player_id=harvested.player_id
               AND sold.item_definition_id=harvested.item_definition_id
               AND sold.reason_type IN ('FARM_CROP_SELL','MARKET_BOOTH_SELL') AND sold.quantity_delta<0
               AND sold.created_at>=harvested.created_at
              JOIN coin_transactions paid
                ON paid.player_id=sold.player_id
               AND paid.business_operation_id=sold.business_operation_id
               AND paid.reason_type='FARM_CROP_SELL' AND paid.amount>0
             WHERE harvested.player_id=? AND harvested.reason_type='FARM_HARVEST'
               AND harvested.quantity_delta>0 AND harvested.created_at>=?)
            """).params(id, Timestamp.from(since)).query(Boolean.class).single(); }
    private Instant stepCompletedAt(UUID id, String code, Instant fallback) { return db.sql("SELECT completed_at FROM main_story_step_completions WHERE player_id=? AND step_code=?")
            .params(id, code).query((rs, n) -> rs.getTimestamp(1).toInstant()).optional().orElse(fallback); }
    private Instant phaseStartedAt(UUID id, int previousChapter, Instant fallback) {
        return db.sql("SELECT max(completed_at) FROM main_story_step_completions WHERE player_id=? AND chapter=?")
                .params(id, previousChapter).query((rs, n) -> {
                    Timestamp value = rs.getTimestamp(1);
                    if (value == null) return fallback;
                    Instant completedAt = value.toInstant();
                    return completedAt.isAfter(fallback) ? completedAt : fallback;
                }).single();
    }
    private record StoryLoan(UUID loanId, UUID propertyId, String path) {}

    /** 신규 경로는 같은 작업의 대출 지급+집 구매, 이전 경로는 이미 BUY 완료된 4장 계정의 보유 집 현금 대출만 인정한다. */
    private StoryLoan storyLoan(UUID id, Instant since) {
        boolean legacy = hasStep(id, "BUY_FIRST_HOME") && !hasStep(id, "CONSULT_REALTOR");
        if (!legacy) {
            StoryLoan purchased = db.sql("""
                    SELECT l.id,l.collateral_asset_id,'LOAN_DISBURSE+PROPERTY_BUY'
                      FROM loans l
                      JOIN coin_transactions disburse ON disburse.player_id=l.player_id AND disburse.reason_type='LOAN_DISBURSE'
                           AND disburse.reason_id=l.id AND disburse.business_operation_id=l.business_operation_id
                      JOIN coin_transactions bought ON bought.player_id=l.player_id AND bought.reason_type='PROPERTY_BUY'
                           AND bought.business_operation_id=l.business_operation_id AND bought.reason_id=l.collateral_asset_id
                     WHERE l.player_id=? AND l.kind='MORTGAGE' AND l.principal>=? AND l.created_at>=?
                     ORDER BY l.created_at LIMIT 1
                    """).params(id, pacing.firstHomeMinLoan(), Timestamp.from(since)).query((rs, n) ->
                    new StoryLoan(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3))).optional().orElse(null);
            if (purchased != null) return purchased;
        }
        StoryLoan preowned = db.sql("""
                SELECT l.id,l.collateral_asset_id,'PREOWNED_HOME_MORTGAGE'
                  FROM loans l
                  JOIN coin_transactions disburse ON disburse.player_id=l.player_id AND disburse.reason_type='LOAN_DISBURSE'
                       AND disburse.reason_id=l.id AND disburse.business_operation_id=l.business_operation_id
                  JOIN coin_transactions bought ON bought.player_id=l.player_id AND bought.reason_type='PROPERTY_BUY'
                       AND bought.business_operation_id=l.business_operation_id AND bought.reason_id=l.collateral_asset_id
                  JOIN owned_assets oa ON oa.id=l.collateral_asset_id AND oa.owner_player_id=l.player_id
                       AND oa.asset_type='PROPERTY' AND oa.lifecycle_status IN ('ACTIVE','SUSPENDED')
                  JOIN property_instances pi ON pi.owned_asset_id=oa.id AND pi.released_at IS NULL
                 WHERE l.player_id=? AND l.kind='MORTGAGE' AND l.principal>=?
                 ORDER BY (l.status='PAID') DESC,l.created_at DESC LIMIT 1
                """).params(id, pacing.firstHomeMinLoan()).query((rs, n) ->
                new StoryLoan(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3))).optional().orElse(null);
        if (preowned != null) return preowned;
        if (!legacy) return null;
        return db.sql("""
                SELECT l.id,l.collateral_asset_id,'EXISTING_HOME_MORTGAGE'
                  FROM loans l
                  JOIN owned_assets oa ON oa.id=l.collateral_asset_id AND oa.owner_player_id=l.player_id
                 WHERE l.player_id=? AND l.kind='CASH' AND l.principal>=? AND l.created_at>=?
                 ORDER BY l.created_at LIMIT 1
                """).params(id, pacing.firstHomeMinLoan(), Timestamp.from(since)).query((rs, n) ->
                new StoryLoan(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3))).optional().orElse(null);
    }

    private boolean legacyPhaseFourWithoutStoryLoan(UUID id, Instant since) {
        return hasStep(id, "BUY_FIRST_HOME") && !hasStep(id, "CONSULT_REALTOR") && storyLoan(id, since) == null;
    }

    /**
     * 스토리 대출 상환 현황 (11번 4-c). 원금 상환 = principal − principal_left (상환 API 만 줄인다 · 이자로 낸 돈은 빠짐).
     * <ul>
     *   <li>bps 0 (기본 · 예전 동작): 그 대출에 내 LOAN_REPAY 원장이 1건이라도 있으면 (이자만 갚아도)</li>
     *   <li>bps 1~9999: 원금 상환 ≥ 원금 × bps / 10000 (올림), 또는 PAID</li>
     *   <li>bps 10000: PAID (원금 · 이자 모두 갚음)만</li>
     * </ul>
     */
    public record StoryLoanRepayment(long principal, long principalRepaid, long target, boolean met) {}

    private StoryLoanRepayment repayment(UUID id, UUID loanId) {
        int bps = pacing.firstHomeRepayBps();
        return db.sql("""
                SELECT l.principal, l.principal_left, l.status,
                       EXISTS(SELECT 1 FROM coin_transactions ct WHERE ct.player_id=l.player_id AND ct.reason_type='LOAN_REPAY'
                                 AND ct.reason_id=l.id AND ct.amount<0) AS any_repay
                  FROM loans l WHERE l.id=? AND l.player_id=?
                """).params(loanId, id).query((rs, n) -> {
                    long principal = rs.getLong(1), repaid = Math.max(0, principal - rs.getLong(2));
                    boolean paid = "PAID".equals(rs.getString(3));
                    long target = pacing.requiredPrincipal(principal);
                    boolean met = bps == 0 ? rs.getBoolean(4) : bps >= 10_000 ? paid : paid || repaid >= target;
                    return new StoryLoanRepayment(principal, repaid, target, met);
                }).optional().orElse(null);
    }

    /** 임무 카드 숫자 (REPAY_STORY_LOAN): 지금 4장 스토리 대출의 원금 상환 / 목표. 상환 비율이 0(예전 규칙)이거나 대출이 없으면 null. */
    public StoryLoanRepayment storyLoanRepayment(UUID playerId, int chapter, Instant startedAt) {
        if (pacing.firstHomeRepayBps() == 0 || chapter != 4) return null;
        StoryLoan loan = storyLoan(playerId, phaseStartedAt(playerId, 3, startedAt));
        return loan == null ? null : repayment(playerId, loan.loanId());
    }
    private boolean completedNpcRequest(UUID id, Instant since) { return db.sql("SELECT EXISTS(SELECT 1 FROM npc_requests WHERE player_id=? AND state='done' AND done_at>=?)")
            .params(id, Timestamp.from(since)).query(Boolean.class).single(); }
    private boolean completedDuckboat(UUID id, Instant since) { return db.sql("""
            SELECT EXISTS(
                SELECT 1 FROM minigame_runs
                 WHERE player_id=? AND game_id='duckboat'
                   AND status NOT IN ('OPEN','ABANDONED') AND started_at>=?
                UNION ALL
                SELECT 1 FROM duckboat_room_results
                 WHERE player_id=? AND created_at>=?
            )
            """).params(id, Timestamp.from(since), id, Timestamp.from(since)).query(Boolean.class).single(); }
    private UUID vehiclePurchase(UUID id, Instant since) { return db.sql("""
            SELECT c.id FROM coin_transactions c
             WHERE c.player_id=? AND c.amount<0 AND c.created_at>=?
               AND (c.reason_type IN ('VEHICLE_MODEL_PURCHASE','VEHICLE_SAVE','DRAWN_VEHICLE_SAVE')
                    OR (c.reason_type='MARKET_BUY' AND EXISTS (
                        SELECT 1 FROM vehicle_trades t
                         WHERE t.id=c.reason_id AND t.buyer_player_id=c.player_id
                           AND t.business_operation_id=c.business_operation_id)))
             ORDER BY c.created_at,c.id LIMIT 1
            """).params(id, Timestamp.from(since)).query(UUID.class).optional().orElse(null); }
    private static String safeEvidence(String value) {
        if (value == null) return "";
        String shortened = value.substring(0, Math.min(value.length(), 80));
        return shortened.replace("\\", "\\\\").replace("\"", "\\\"");
    }
    private int chapter(UUID id) { return db.sql("SELECT current_chapter FROM main_story_progress WHERE player_id=?").param(id).query(Integer.class).single(); }
    private Progress progress(UUID id) { return db.sql("SELECT current_chapter,current_step,status,started_at FROM main_story_progress WHERE player_id=? FOR UPDATE").param(id).query((rs,n)->new Progress(rs.getInt(1),rs.getString(2),rs.getString(3),rs.getTimestamp(4).toInstant())).optional().orElse(null); }
    private void requireActive(UUID id) { Progress p = features.mainStory() ? progress(id) : null; if (p == null || !"ACTIVE".equals(p.status())) throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, "활성 메인 스토리가 없습니다."); }
    private void requireNear(UUID id, double x, double z, double radius, String message) { double[] at=positions.outdoorPositionOf(id); if(at==null||Math.hypot(at[0]-x,at[1]-z)>radius) throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION,message); }
    private record Progress(int chapter, String step, String status, Instant startedAt) {}
}

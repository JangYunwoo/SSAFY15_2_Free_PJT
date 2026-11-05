package com.ssafy.seoulisland.story;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.beans.factory.annotation.Value;

import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.story.MainStoryDtos.Snapshot;
import com.ssafy.seoulisland.story.MainStoryDtos.StepCompletion;
import com.ssafy.seoulisland.story.MainStoryDtos.Phase;
import com.ssafy.seoulisland.story.MainStoryDtos.Reward;
import com.ssafy.seoulisland.story.MainStoryDtos.SideMission;
import com.ssafy.seoulisland.story.MainStoryDtos.TierStatus;
import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.economy.UpkeepService;
import com.ssafy.seoulisland.story.MainStoryDtos.StepProgress;

@Service
public class MainStoryService {
    private final JdbcClient db;
    private final StoryFeatureProperties features;
    private final PlaceDiscoveryService discoveries;
    private final StoryProgressionService progression;
    private final boolean casinoEnabled;
    private final AdminGuard admins;
    private final ContentTierGate tierGate;
    private final UpkeepService upkeep;
    private final StoryActGates gates;

    public MainStoryService(JdbcClient db, StoryFeatureProperties features, PlaceDiscoveryService discoveries,
            StoryProgressionService progression, AdminGuard admins, ContentTierGate tierGate, UpkeepService upkeep,
            @Value("${app.casino.enabled:false}") boolean casinoEnabled, StoryActGates gates) {
        this.gates = gates;
        this.upkeep = upkeep;
        this.db = db;
        this.features = features;
        this.discoveries = discoveries;
        this.progression = progression;
        this.admins = admins;
        this.tierGate = tierGate;
        this.casinoEnabled = casinoEnabled;
    }

    /** Called inside account creation. */
    public void enrollNewAccount(UUID playerId) {
        if (!features.mainStory()) return;
        insertEnrollment(playerId, "NEW_ACCOUNT");
        discoveries.revealInitial(playerId);
    }

    @Transactional
    public Snapshot optIn(UUID playerId) {
        requireEnabled();
        insertEnrollment(playerId, "OPT_IN");
        discoveries.revealInitial(playerId);
        return get(playerId);
    }

    @Transactional
    public Snapshot get(UUID playerId) {
        if (!features.mainStory()) return Snapshot.disabled();
        // 기존 계정도 조회 시 안전하게 참가시킨다. 기존 자산/지갑/퀘스트에는 손대지 않고
        // 메인 스토리 진행 행과 최초 발견 지역만 멱등 생성한다.
        insertEnrollment(playerId, "OPT_IN");
        discoveries.revealInitial(playerId);
        progression.reconcile(playerId);
        progression.reconcileSideMissions(playerId, casinoEnabled);
        Row row = db.sql("""
                SELECT story_version,enrollment_type,status,current_chapter,current_step,
                       consecutive_failures,assist_level,started_at,completed_at
                  FROM main_story_progress WHERE player_id=?
                """).param(playerId).query((rs, n) -> new Row(
                        rs.getInt(1), rs.getString(2), rs.getString(3), rs.getInt(4), rs.getString(5),
                        rs.getInt(6), rs.getInt(7), rs.getTimestamp(8).toInstant(), instant(rs.getTimestamp(9))))
                .optional().orElse(null);
        if (row == null) return Snapshot.available(features.kimssafyTutorial());
        List<StepCompletion> steps = db.sql("""
                SELECT chapter,step_code,completed_at FROM main_story_step_completions
                 WHERE player_id=? AND story_version=? ORDER BY completed_at,step_code
                """).params(playerId, row.version()).query((rs, n) ->
                        new StepCompletion(rs.getInt(1), rs.getString(2), rs.getTimestamp(3).toInstant())).list();
        List<Reward> rewards = db.sql("""
                SELECT r.reward_code,r.reward_type,ct.amount,r.claimed_at
                  FROM main_story_reward_claims r
                  LEFT JOIN coin_transactions ct ON ct.business_operation_id=r.business_operation_id
                 WHERE r.player_id=? ORDER BY r.claimed_at,r.reward_code
                """).param(playerId).query((rs, n) -> new Reward(
                        rs.getString(1), rs.getString(2), (Long) rs.getObject(3), rs.getTimestamp(4).toInstant())).list();
        long coinBalance = db.sql("SELECT coin_balance FROM players WHERE id=?")
                .param(playerId).query(Long.class).single();
        List<Integer> pendingCompletions = pendingCompletionChapters(playerId, row);
        boolean everything = tierGate.everythingUnlocked(playerId);
        List<SideMission> sideMissions = sideMissions(row, steps);
        return new Snapshot(true, true, row.version(), row.enrollmentType(), row.status(), row.chapter(),
                row.step(), row.failures(), row.assist(), row.startedAt(), row.completedAt(), steps,
                phases(row), unlockedContent(playerId, row, everything), rewards, pendingCompletions, sideMissions, coinBalance, features.kimssafyTutorial(),
                ContentTiers.currentAct(row.chapter(), row.status()), contentTiers(row, everything),
                everything ? List.of() : missionContent(row, sideMissions), tierGate.enforced(),
                row.chapter() == 3 && "TRY_FARMING".equals(row.step()) ? farmingStep(playerId, row.startedAt()) : null,
                ContentTiers.TASTE_CONTENT, everything ? List.of() : tierGate.tastedToday(playerId, Instant.now()),
                "ACTIVE".equals(row.status()) ? stepProgress(playerId, row, coinBalance) : null);
    }

    /** 숫자로 보여 줄 단계의 진행률 (2번작업 4 · 5단계). 판정은 StoryProgressionService 와 같은 원장으로 센다. */
    private StepProgress stepProgress(UUID playerId, Row row, long coinBalance) {
        String step = row.step();
        if (StoryProgressionService.ACT1_INCOME_STEP.equals(step) || StoryProgressionService.SAVE_FOR_FIRST_CAR.equals(step)) {
            boolean act1 = StoryProgressionService.ACT1_INCOME_STEP.equals(step);
            long target = act1 ? progression.act1NetIncomeTarget() : progression.firstCarSavingsTarget();
            if (target <= 0) return null;
            var income = progression.act1Income(playerId, progression.progressSince(playerId, row.chapter(), step, row.startedAt()));
            return new StepProgress(step, Math.max(0, income.net()), target, act1 ? income.sources() : null,
                    act1 ? StoryProgressionService.ACT1_INCOME_SOURCES : null, null, false);
        }
        if (StoryProgressionService.SETTLE_UPKEEP.equals(step) && progression.upkeepKeepBalance() >= 0) {
            Instant now = Instant.now();
            var bill = upkeep.bill(playerId, now);
            boolean settled = db.sql("SELECT EXISTS(SELECT 1 FROM upkeep_settlements WHERE player_id=? AND week_start=?)")
                    .params(playerId, java.sql.Date.valueOf(bill.weekStart())).query(Boolean.class).single();
            // 이번 주에 이미 냈으면 남길 잔액만 목표 (먼저 내고 나중에 모아도 완료, 1102)
            long target = settled ? progression.upkeepKeepBalance() : bill.total() + progression.upkeepKeepBalance();
            return new StepProgress(step, coinBalance, target, null, null, bill.total(), settled);
        }
        // 첫 집 대출 상환 (11번 4-c): current = 갚은 원금, target = 갚아야 할 원금. 예전 규칙(비율 0)이면 숫자 없음
        if ("REPAY_STORY_LOAN".equals(step)) {
            var repaid = progression.storyLoanRepayment(playerId, row.chapter(), row.startedAt());
            if (repaid != null) return new StepProgress(step, repaid.principalRepaid(), repaid.target(), null, null, null, repaid.met());
        }
        return null;
    }

    /**
     * 4/4 농사의 지금 세부 단계 (김싸피 대사 · 임무 카드 체크리스트 · 길 안내 버튼이 쓴다). 지금 상태로만 판단한다.
     * <ol>
     *   <li>FUND: 생활 정착 지원금 520냥을 아직 서울시청 민원실에서 안 받음</li>
     *   <li>LAND: 부동산에서 농장 빌딩 텃밭(FARM 부동산)을 아직 안 삼</li>
     *   <li>SEEDS: 씨앗 · 심은 작물 · 거둔 작물이 하나도 없음 → 농장 상점에서 씨앗 사기</li>
     *   <li>PLANT: 씨앗이 있거나 심었지만 아직 물을 안 줌 → 심고 물 주기</li>
     *   <li>HARVEST: 물을 줌 → 2장을 마치고 3장에서 수확하기</li>
     * </ol>
     * HARVEST 는 진행 판정(StoryProgressionService.farmWatered)과 같은 기준이다. 예전엔 작물을 들고만 있어도 HARVEST 로 보여
     * 체크리스트는 ①~④ 다 완료인데 단계가 안 넘어가는 계정이 있었다 (1102 QA).
     */
    private String farmingStep(UUID playerId, Instant startedAt) {
        boolean fundWaiting = db.sql("""
                SELECT EXISTS(SELECT 1 FROM player_mail WHERE player_id=? AND dedupe_key=? AND attachment_coins IS NOT NULL AND claimed_at IS NULL)
                """).params(playerId, StoryProgressionService.FARM_STARTER_FUND_MAIL).query(Boolean.class).single();
        if (fundWaiting) return "FUND";
        boolean land = db.sql("""
                SELECT EXISTS(SELECT 1 FROM owned_assets oa
                  JOIN property_instances pi ON pi.owned_asset_id=oa.id AND pi.released_at IS NULL
                  JOIN property_parcels pp ON pp.id=pi.parcel_id AND pp.property_class='FARM'
                 WHERE oa.owner_player_id=? AND oa.asset_type='PROPERTY' AND oa.lifecycle_status='ACTIVE')
                """).param(playerId).query(Boolean.class).single();
        if (!land) return "LAND";
        if (progression.farmWateredThisStep(playerId, startedAt)) return "HARVEST";
        return holds(playerId, "SEED_%") || planted(playerId, false) ? "PLANT" : "SEEDS";
    }

    private boolean holds(UUID playerId, String itemCodePrefix) {
        return db.sql("""
                SELECT EXISTS(SELECT 1 FROM inventory_stacks s JOIN item_definitions d ON d.id=s.item_definition_id
                               WHERE s.player_id=? AND s.quantity>0 AND d.code LIKE ?)
                """).params(playerId, itemCodePrefix).query(Boolean.class).single();
    }

    /** 내 텃밭에 심은 칸이 있는가 (watered=true 면 물을 줘서 자라기 시작한 칸만). */
    private boolean planted(UUID playerId, boolean watered) {
        return db.sql("""
                SELECT EXISTS(SELECT 1 FROM farm_plots fp JOIN owned_assets oa ON oa.id=fp.property_asset_id
                  JOIN property_instances pi ON pi.owned_asset_id=oa.id AND pi.released_at IS NULL
                 WHERE oa.owner_player_id=? AND oa.lifecycle_status='ACTIVE' AND fp.crop_code IS NOT NULL
                   AND (NOT ? OR fp.stage>0 OR fp.stage_ready_at IS NOT NULL))
                """).params(playerId, watered).query(Boolean.class).single();
    }

    /**
     * 김싸피 '나중에 진행할게': 메인 스토리와 동행을 멈춘다. 진행 위치(차수 · 단계)는 그대로 두고,
     * 자유 탐색 · 대화 · 이미 해금한 콘텐츠는 계속 쓸 수 있다. 이미 멈춘 상태면 그대로 돌려준다.
     */
    @Transactional
    public Snapshot pause(UUID playerId) {
        requireEnabled();
        Row row = row(playerId);
        if ("COMPLETED".equals(row.status())) {
            throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, "이미 완료한 메인 스토리입니다.");
        }
        db.sql("UPDATE main_story_progress SET status='PAUSED',updated_at=now() WHERE player_id=? AND status='ACTIVE'")
                .param(playerId).update();
        return get(playerId);
    }

    /** 다시 김싸피와 대화하면 멈춘 차수 · 단계부터 이어 간다. 진행 중이거나 완료한 스토리는 그대로 둔다. */
    @Transactional
    public Snapshot resume(UUID playerId) {
        requireEnabled();
        row(playerId);
        db.sql("UPDATE main_story_progress SET status='ACTIVE',updated_at=now() WHERE player_id=? AND status='PAUSED'")
                .param(playerId).update();
        return get(playerId);
    }

    @Transactional
    public Snapshot acknowledgeCompletion(UUID playerId, int chapter) {
        requireEnabled();
        Row row = row(playerId);
        int latestCompleted = "COMPLETED".equals(row.status()) ? 6 : row.chapter() - 1;
        if (chapter < 1 || chapter > latestCompleted) {
            throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, "아직 완료하지 않은 단계입니다.");
        }
        db.sql("""
                INSERT INTO main_story_completion_acknowledgements(player_id,story_version,chapter)
                VALUES (?,?,?) ON CONFLICT DO NOTHING
                """).params(playerId, row.version(), chapter).update();
        return get(playerId);
    }

    private List<Integer> pendingCompletionChapters(UUID playerId, Row row) {
        int latestCompleted = "COMPLETED".equals(row.status()) ? 6 : row.chapter() - 1;
        if (latestCompleted < 1) return List.of();
        List<Integer> acknowledged = db.sql("""
                SELECT chapter FROM main_story_completion_acknowledgements
                 WHERE player_id=? AND story_version=? AND chapter<=?
                """).params(playerId, row.version(), latestCompleted).query(Integer.class).list();
        List<Integer> pending = new ArrayList<>();
        for (int chapter = 1; chapter <= latestCompleted; chapter++) {
            if (!acknowledged.contains(chapter)) pending.add(chapter);
        }
        return List.copyOf(pending);
    }

    private Row row(UUID playerId) {
        return db.sql("""
                SELECT story_version,enrollment_type,status,current_chapter,current_step,
                       consecutive_failures,assist_level,started_at,completed_at
                  FROM main_story_progress WHERE player_id=?
                """).param(playerId).query((rs, n) -> new Row(
                        rs.getInt(1), rs.getString(2), rs.getString(3), rs.getInt(4), rs.getString(5),
                        rs.getInt(6), rs.getInt(7), rs.getTimestamp(8).toInstant(), instant(rs.getTimestamp(9))))
                .optional().orElseThrow(() -> ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, "메인 스토리를 먼저 시작해 주세요."));
    }

    private static List<Phase> phases(Row row) {
        String[][] definitions = {
                { "SEOUL_ARRIVAL", "서울 상경" },
                { "FIRST_CAR", "첫 자동차" },
                { "MAKE_A_LIVING", "먹고살기" },
                { "SETTLE_IN_SEOUL", "서울 정착" },
                { "NEIGHBOR_REQUEST", "이웃의 부탁" },
                { "FINAL_TREASURE", "석촌호수 산책" }
        };
        List<Phase> result = new ArrayList<>();
        for (int i = 0; i < definitions.length; i++) {
            int chapter = i + 1;
            String status = "COMPLETED".equals(row.status()) || chapter < row.chapter() ? "COMPLETED"
                    : chapter == row.chapter() ? "ACTIVE" : "LOCKED";
            result.add(new Phase(chapter, definitions[i][0], definitions[i][1], status));
        }
        return List.copyOf(result);
    }

    private static List<String> unlockedContent(Row row) {
        List<String> result = new ArrayList<>(List.of("MAIN_STORY", "KIMSSAFY", "MAP"));
        if (row.chapter() >= 3) result.addAll(List.of("FISHING", "FARMING", "DELIVERY", "MINIGAMES"));
        if (StoryAccessGate.autoMoveOpen(row.chapter(), row.step(), row.status())) result.add(StoryAccessGate.AUTO_MOVE);
        if (row.chapter() >= 2) result.add("AI_CREATION");
        if (StoryAccessGate.garageOpen(row.chapter(), row.step(), row.status())) result.add(StoryAccessGate.GARAGE);
        // 2단계 면허부터 (예전 순서로 3단계 운전에 있던 진행자 포함), 3단계 먹고살기 이후는 계속 열림
        if (row.chapter() >= 3 || row.chapter() == 2 && List.of("GET_DRIVING_LICENSE", "CREATE_STARTER_VEHICLE", "COMPLETE_FIRST_RACE", "COMPLETE_ITEM_RACE").contains(row.step()))
            result.addAll(List.of("DRIVING_LICENSE", "RACING"));
        if (row.chapter() >= 4) result.addAll(List.of("PROPERTY", "FURNITURE", "NPC_INVITES"));
        if (row.chapter() >= 5) result.add("NPC_REQUESTS");
        if (row.chapter() >= 6) result.addAll(List.of("CLUE_HUNT", "LANDMARK_EXPLORATION"));
        if ("COMPLETED".equals(row.status())) result.addAll(List.of("SECRET_STUDIO", "DEMO_DAY"));
        return List.copyOf(result);
    }

    private List<String> unlockedContent(UUID playerId, Row row, boolean everything) {
        if (!admins.isActiveAdminPlayer(playerId)) {
            List<String> result = new ArrayList<>(unlockedContent(row));
            if (!result.contains(StoryAccessGate.GARAGE) && ownsF1(playerId)) result.add(StoryAccessGate.GARAGE);
            // 메인 스토리 전 계정: 원래 쓰던 자동 이동 · 차고는 그대로 (콘텐츠 등급 잠금과 같은 예외)
            if (!everything) return List.copyOf(result);
            List<String> legacy = new ArrayList<>(result);
            for (String code : List.of(StoryAccessGate.AUTO_MOVE, StoryAccessGate.GARAGE)) if (!legacy.contains(code)) legacy.add(code);
            return List.copyOf(legacy);
        }
        return List.of(StoryAccessGate.AUTO_MOVE, StoryAccessGate.GARAGE, "MAIN_STORY", "KIMSSAFY", "MAP", "FISHING", "FARMING", "DELIVERY", "MINIGAMES",
                "AI_CREATION", "DRIVING_LICENSE", "RACING", "PROPERTY", "FURNITURE", "NPC_INVITES",
                "NPC_REQUESTS", "CLUE_HUNT", "LANDMARK_EXPLORATION", "SECRET_STUDIO", "DEMO_DAY");
    }

    private boolean ownsF1(UUID playerId) {
        return db.sql("""
                SELECT EXISTS(SELECT 1 FROM owned_assets a JOIN vehicle_instances vi ON vi.owned_asset_id=a.id
                               WHERE a.owner_player_id=? AND a.asset_type='VEHICLE'
                                 AND a.lifecycle_status='ACTIVE' AND vi.model_code='racing-f1')
                """).param(playerId).query(Boolean.class).single();
    }

    /** 지금 임무가 요구하는 잠긴 콘텐츠 + 진행 중인 숨은 미션(강원 아일랜드 777 슬롯 → 카지노). */
    private static List<String> missionContent(Row row, List<SideMission> sideMissions) {
        List<String> result = new ArrayList<>(ContentTiers.missionContent(row.chapter(), row.step(), row.status()));
        boolean casinoMission = sideMissions.stream()
                .anyMatch(m -> "CASINO_NIGHT".equals(m.code()) && "AVAILABLE".equals(m.status()));
        if (casinoMission && !"PAUSED".equals(row.status())) result.add("CASINO");
        return List.copyOf(result);
    }

    private static Map<String, TierStatus> contentTiers(Row row, boolean everything) {
        Map<String, TierStatus> result = new LinkedHashMap<>();
        ContentTiers.unlocked(row.chapter(), row.status(), everything).forEach((tier, unlocked) ->
                result.put(tier.name(), new TierStatus(unlocked, tier.unlockAfter(), tier.lockMessage())));
        return result;
    }

    private List<SideMission> sideMissions(Row row, List<StepCompletion> steps) {
        if (!casinoEnabled || row.chapter() < 3) return List.of();
        boolean completed = steps.stream().anyMatch(step -> "SIDE_CASINO_FIRST_SPIN".equals(step.stepCode()));
        return List.of(new SideMission("CASINO_NIGHT", "숨은 미션 · 강원 아일랜드의 불빛",
                "수상택시를 타고 강원 아일랜드 카지노를 찾아 777 슬롯을 한 번 체험해 보자. 메인 진행을 막지는 않아.",
                completed ? "COMPLETED" : "AVAILABLE", 250L));
    }

    private void insertEnrollment(UUID playerId, String type) {
        if (!gates.allowsEntry("PROLOGUE")) return; // 프롤로그 신규 진입을 껐으면 새로 등록하지 않는다 (기존 진행은 그대로)
        db.sql("""
                INSERT INTO main_story_progress(player_id,enrollment_type)
                VALUES (?,?) ON CONFLICT(player_id) DO NOTHING
                """).params(playerId, type).update();
    }

    private void requireEnabled() {
        if (!features.mainStory()) {
            throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, "메인 스토리가 비활성화되어 있습니다.");
        }
    }

    private static Instant instant(Timestamp value) { return value == null ? null : value.toInstant(); }

    private record Row(int version, String enrollmentType, String status, int chapter, String step,
            int failures, int assist, Instant startedAt, Instant completedAt) {}
}

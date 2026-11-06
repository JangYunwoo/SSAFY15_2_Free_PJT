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

import com.ssafy.seoulisland.story.MainStoryDtos.Snapshot;
import com.ssafy.seoulisland.story.MainStoryDtos.StepCompletion;
import com.ssafy.seoulisland.story.MainStoryDtos.Phase;
import com.ssafy.seoulisland.story.MainStoryDtos.Reward;
import com.ssafy.seoulisland.story.MainStoryDtos.SideMission;
import com.ssafy.seoulisland.story.MainStoryDtos.TierStatus;

@Service
public class MainStoryService {
    private final JdbcClient db;
    private final StoryFeatureProperties features;
    private final PlaceDiscoveryService discoveries;
    private final boolean casinoEnabled;
    private final ContentTierGate tierGate;
    private final StoryActGates gates;

    public MainStoryService(JdbcClient db, StoryFeatureProperties features, PlaceDiscoveryService discoveries,
            ContentTierGate tierGate, @Value("${app.casino.enabled:false}") boolean casinoEnabled, StoryActGates gates) {
        this.gates = gates;
        this.db = db;
        this.features = features;
        this.discoveries = discoveries;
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
    public Snapshot get(UUID playerId) {
        if (!features.mainStory()) return Snapshot.disabled();
        // 기존 계정도 조회 시 안전하게 참가시킨다. 기존 자산/지갑/퀘스트에는 손대지 않고
        // 메인 스토리 진행 행과 최초 발견 지역만 멱등 생성한다.
        insertEnrollment(playerId, "OPT_IN");
        discoveries.revealInitial(playerId);
        // 2026-11-06: 스토리 단계는 더 넘어가지 않는다 (진행 · 보상 정리 없음). 저장된 자리를 그대로 읽기만 한다.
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
                phases(row), ALL_CONTENT, rewards, pendingCompletions, sideMissions, coinBalance, features.kimssafyTutorial(),
                ContentTiers.currentAct(row.chapter(), row.status()), contentTiers(row, everything),
                everything ? List.of() : missionContent(row, sideMissions), tierGate.enforced(),
                null, ContentTiers.TASTE_CONTENT, everything ? List.of() : tierGate.tastedToday(playerId, Instant.now()),
                null);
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

    /** 섬에는 메인 스토리 진행으로 잠기는 콘텐츠가 없다 (2026-11-05): 가입하자마자 모두 열림. 예전 화면이 읽는 코드라 목록은 그대로 내려 준다. */
    static final List<String> ALL_CONTENT = List.of("AUTO_MOVE", "GARAGE", "MAIN_STORY", "KIMSSAFY", "MAP",
            "FISHING", "FARMING", "DELIVERY", "MINIGAMES", "AI_CREATION", "DRIVING_LICENSE", "RACING", "PROPERTY", "FURNITURE",
            "NPC_INVITES", "NPC_REQUESTS", "CLUE_HUNT", "LANDMARK_EXPLORATION", "SECRET_STUDIO", "DEMO_DAY");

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

    private static Instant instant(Timestamp value) { return value == null ? null : value.toInstant(); }

    private record Row(int version, String enrollmentType, String status, int chapter, String step,
            int failures, int assist, Instant startedAt, Instant completedAt) {}
}

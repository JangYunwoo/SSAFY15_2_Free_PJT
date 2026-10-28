package com.ssafy.seoulisland.story;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.ArrayList;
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
import com.ssafy.seoulisland.admin.AdminGuard;

@Service
public class MainStoryService {
    private final JdbcClient db;
    private final StoryFeatureProperties features;
    private final PlaceDiscoveryService discoveries;
    private final StoryProgressionService progression;
    private final boolean casinoEnabled;
    private final AdminGuard admins;

    public MainStoryService(JdbcClient db, StoryFeatureProperties features, PlaceDiscoveryService discoveries,
            StoryProgressionService progression, AdminGuard admins,
            @Value("${app.casino.enabled:false}") boolean casinoEnabled) {
        this.db = db;
        this.features = features;
        this.discoveries = discoveries;
        this.progression = progression;
        this.admins = admins;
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
        if (admins.isActiveAdminPlayer(playerId)) return unrestrictedAdmin(playerId);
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
        return new Snapshot(true, true, row.version(), row.enrollmentType(), row.status(), row.chapter(),
                row.step(), row.failures(), row.assist(), row.startedAt(), row.completedAt(), steps,
                phases(row), unlockedContent(row), rewards, pendingCompletions, sideMissions(row, steps), coinBalance, features.kimssafyTutorial());
    }

    private Snapshot unrestrictedAdmin(UUID playerId) {
        Instant now = Instant.now();
        Row row = new Row(1, "ADMIN", "COMPLETED", 6, "COMPLETED", 0, 0, now, now);
        long balance = db.sql("SELECT coin_balance FROM players WHERE id=?").param(playerId).query(Long.class).single();
        return new Snapshot(true, true, 1, "ADMIN", "COMPLETED", 6, "COMPLETED", 0, 0, now, now,
                List.of(), phases(row), unlockedContent(row), List.of(), List.of(), List.of(), balance, false);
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
                { "MAKE_A_LIVING", "먹고살기" },
                { "FIRST_CAR", "첫 자동차" },
                { "SETTLE_IN_SEOUL", "서울 정착" },
                { "CREATOR_GROWTH", "창작자 성장" },
                { "FINAL_TREASURE", "마지막 보물" }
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
        if (row.chapter() >= 2) result.addAll(List.of("FISHING", "FARMING", "DELIVERY", "MINIGAMES"));
        if (row.chapter() >= 3) result.add("AI_CREATION");
        if (row.chapter() > 3 || row.chapter() == 3 && List.of("GET_DRIVING_LICENSE", "COMPLETE_FIRST_RACE", "RECEIVE_FIRST_VEHICLE").contains(row.step()))
            result.addAll(List.of("DRIVING_LICENSE", "RACING"));
        if (row.chapter() >= 4) result.addAll(List.of("PROPERTY", "FURNITURE", "NPC_INVITES"));
        if (row.chapter() >= 5) result.add("NPC_REQUESTS");
        if (row.chapter() >= 6) result.addAll(List.of("CLUE_HUNT", "LANDMARK_EXPLORATION"));
        if ("COMPLETED".equals(row.status())) result.addAll(List.of("SECRET_STUDIO", "DEMO_DAY"));
        return List.copyOf(result);
    }

    private List<SideMission> sideMissions(Row row, List<StepCompletion> steps) {
        if (!casinoEnabled || row.chapter() < 3) return List.of();
        boolean completed = steps.stream().anyMatch(step -> "SIDE_CASINO_FIRST_SPIN".equals(step.stepCode()));
        return List.of(new SideMission("CASINO_NIGHT", "숨은 미션 · 강원 아일랜드의 불빛",
                "수상택시를 타고 강원 아일랜드 카지노를 찾아 777 슬롯을 한 번 체험해 보자. 메인 진행을 막지는 않아.",
                completed ? "COMPLETED" : "AVAILABLE", 250L));
    }

    private void insertEnrollment(UUID playerId, String type) {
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

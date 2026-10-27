package com.ssafy.seoulisland.story;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.ArrayList;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.story.MainStoryDtos.Snapshot;
import com.ssafy.seoulisland.story.MainStoryDtos.StepCompletion;
import com.ssafy.seoulisland.story.MainStoryDtos.Phase;

@Service
public class MainStoryService {
    private final JdbcClient db;
    private final StoryFeatureProperties features;
    private final PlaceDiscoveryService discoveries;
    private final StoryProgressionService progression;

    public MainStoryService(JdbcClient db, StoryFeatureProperties features, PlaceDiscoveryService discoveries,
            StoryProgressionService progression) {
        this.db = db;
        this.features = features;
        this.discoveries = discoveries;
        this.progression = progression;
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
        return new Snapshot(true, true, row.version(), row.enrollmentType(), row.status(), row.chapter(),
                row.step(), row.failures(), row.assist(), row.startedAt(), row.completedAt(), steps,
                phases(row), unlockedContent(row), features.kimssafyTutorial());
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

package com.ssafy.seoulisland.story;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.story.MainStoryDtos.Snapshot;
import com.ssafy.seoulisland.story.MainStoryDtos.StepCompletion;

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

    /** Called inside account creation. Existing players are deliberately never backfilled. */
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
                features.kimssafyTutorial());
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

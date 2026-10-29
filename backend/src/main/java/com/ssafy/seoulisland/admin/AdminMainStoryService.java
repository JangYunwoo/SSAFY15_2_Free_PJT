package com.ssafy.seoulisland.admin;

import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.story.StoryProgressionService;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Administrator-only main-story inspection and restart operations. */
@Service
public class AdminMainStoryService {
    private static final Map<Integer, String> START_STEPS = Map.of(
            1, "ARRIVE_GWANGHWAMUN",
            2, "TRY_DELIVERY",
            3, "WALKING_CHALLENGE",
            4, "CONSULT_REALTOR",
            5, "CREATE_2D_DESIGN",
            6, "COMBINE_CLUES");

    private final JdbcClient db;
    private final AdminAuditLog audit;
    private final StoryProgressionService story;

    public AdminMainStoryService(JdbcClient db, AdminAuditLog audit, StoryProgressionService story) {
        this.db = db;
        this.audit = audit;
        this.story = story;
    }

    static final int ALL_CLEARED = 7;

    public record RestartRequest(Integer chapter, String reason) {}
    public record StatusRequest(Boolean active, String reason) {}

    @Transactional(readOnly = true)
    public Map<String, Object> state(UUID playerId) {
        return db.sql("""
                SELECT current_chapter,current_step,status,max_reached_chapter,
                       consecutive_failures,assist_level,started_at,completed_at
                  FROM main_story_progress WHERE player_id=?
                """).param(playerId).query((rs, n) -> {
                    Map<String, Object> state = new LinkedHashMap<>();
                    state.put("currentChapter", rs.getInt("current_chapter"));
                    state.put("currentStep", rs.getString("current_step"));
                    state.put("status", rs.getString("status"));
                    state.put("maxReachedChapter", rs.getInt("max_reached_chapter"));
                    state.put("consecutiveFailures", rs.getInt("consecutive_failures"));
                    state.put("assistLevel", rs.getInt("assist_level"));
                    state.put("startedAt", rs.getTimestamp("started_at").toInstant().toString());
                    Timestamp completed = rs.getTimestamp("completed_at");
                    state.put("completedAt", completed == null ? null : completed.toInstant().toString());
                    return state;
                }).optional().orElse(null);
    }

    /**
     * 이탈 퍼널: 최근 {@code days} 일 안에 스토리를 시작한 플레이어(관리자 제외)가
     * 단계마다 몇 명 완료했고 직전 단계에서 몇 분 걸렸는지, 지금 어느 단계에 몇 명이 머물러 있는지.
     * 완료 기록과 현재 단계 코드는 이름이 다를 수 있어(ARRIVE_GWANGHWAMUN ↔ MEET_KIMSSAFY) 두 표로 따로 준다.
     */
    @Transactional(readOnly = true)
    public Map<String, Object> funnel(int days) {
        if (days < 1 || days > 365) {
            throw new ApiProblem(400, "INVALID_DAYS", "기간은 1~365일로 입력해 주세요.");
        }
        String cohort = """
                WITH cohort AS (
                    SELECT m.player_id,m.story_version,m.status,m.current_chapter,m.current_step,m.started_at
                      FROM main_story_progress m
                      JOIN players p ON p.id=m.player_id
                      JOIN accounts a ON a.id=p.account_id
                     WHERE a.role<>'ADMIN' AND m.started_at>=now()-make_interval(days=>?)
                )
                """;

        Map<String, Object> players = db.sql(cohort + """
                SELECT count(*) total,
                       count(*) FILTER (WHERE status='ACTIVE') active,
                       count(*) FILTER (WHERE status='PAUSED') paused,
                       count(*) FILTER (WHERE status='COMPLETED') completed
                  FROM cohort
                """).param(days).query((rs, n) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("total", rs.getInt("total"));
                    m.put("active", rs.getInt("active"));
                    m.put("paused", rs.getInt("paused"));
                    m.put("completed", rs.getInt("completed"));
                    return m;
                }).single();

        List<Map<String, Object>> steps = db.sql(cohort + """
                , done AS (
                    SELECT c.chapter,c.step_code,
                           c.completed_at-coalesce(lag(c.completed_at) OVER w,k.started_at) took,
                           row_number() OVER w pos
                      FROM main_story_step_completions c
                      JOIN cohort k ON k.player_id=c.player_id AND k.story_version=c.story_version
                     WHERE c.completed_at>=k.started_at
                    WINDOW w AS (PARTITION BY c.player_id ORDER BY c.completed_at)
                )
                SELECT chapter,step_code,count(*) players,
                       percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM took))/60 median_minutes
                  FROM done GROUP BY chapter,step_code ORDER BY chapter,avg(pos),step_code
                """).param(days).query((rs, n) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("chapter", rs.getInt("chapter"));
                    m.put("stepCode", rs.getString("step_code"));
                    m.put("players", rs.getInt("players"));
                    m.put("medianMinutes", Math.round(rs.getDouble("median_minutes") * 10) / 10.0);
                    return m;
                }).list();

        List<Map<String, Object>> waiting = db.sql(cohort + """
                SELECT k.current_chapter,k.current_step,count(*) players,
                       percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM now()-coalesce(
                           (SELECT max(c.completed_at) FROM main_story_step_completions c
                             WHERE c.player_id=k.player_id AND c.story_version=k.story_version
                               AND c.completed_at>=k.started_at),
                           k.started_at)))/60 median_idle_minutes
                  FROM cohort k WHERE k.status<>'COMPLETED'
                 GROUP BY k.current_chapter,k.current_step
                 ORDER BY count(*) DESC,k.current_chapter,k.current_step
                """).param(days).query((rs, n) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("chapter", rs.getInt("current_chapter"));
                    m.put("stepCode", rs.getString("current_step"));
                    m.put("players", rs.getInt("players"));
                    m.put("medianIdleMinutes", Math.round(rs.getDouble("median_idle_minutes") * 10) / 10.0);
                    return m;
                }).list();

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("days", days);
        result.put("players", players);
        result.put("steps", steps);
        result.put("waiting", waiting);
        return result;
    }

    @Transactional
    public Map<String, Object> restart(UUID adminPlayerId, UUID playerId, RestartRequest input, String ip) {
        // chapter 7 = 1~6차 모두 깬 상태 (관리자 ON/OFF 스위치에서 6차를 켤 때)
        if (input == null || input.chapter() == null || (!START_STEPS.containsKey(input.chapter()) && input.chapter() != ALL_CLEARED)) {
            throw new ApiProblem(400, "INVALID_STORY_CHAPTER", "재시작 차수는 1~6 중에서 선택해 주세요.");
        }
        String reason = input.reason() == null ? "" : input.reason().strip();
        if (reason.isEmpty() || reason.length() > 500) {
            throw new ApiProblem(400, "INVALID_REASON", "작업 사유를 1~500자로 입력해 주세요.");
        }

        Progress before = db.sql("""
                SELECT story_version,status,current_chapter,current_step,max_reached_chapter,
                       consecutive_failures,assist_level,started_at,completed_at
                  FROM main_story_progress WHERE player_id=? FOR UPDATE
                """).param(playerId).query((rs, n) -> new Progress(
                    rs.getInt("story_version"), rs.getString("status"), rs.getInt("current_chapter"),
                    rs.getString("current_step"), rs.getInt("max_reached_chapter"),
                    rs.getInt("consecutive_failures"), rs.getInt("assist_level"),
                    rs.getTimestamp("started_at").toInstant(),
                    rs.getTimestamp("completed_at") == null ? null : rs.getTimestamp("completed_at").toInstant()))
                .optional().orElseThrow(() -> new ApiProblem(404, "MAIN_STORY_NOT_FOUND", "메인 스토리 진행 기록이 없습니다."));

        // 아직 도달하지 않은 차수도 관리자가 바로 켤 수 있음 (QA · 운영): 도달 최고 차수도 함께 올림 · 건너뛴 차수 보상은 주지 않음
        int chapter = input.chapter();

        int deletedSteps = db.sql("""
                DELETE FROM main_story_step_completions
                 WHERE player_id=? AND story_version=? AND chapter>=?
                """).params(playerId, before.storyVersion(), chapter).update();
        int deletedAcknowledgements = db.sql("""
                DELETE FROM main_story_completion_acknowledgements
                 WHERE player_id=? AND story_version=? AND chapter>=?
                """).params(playerId, before.storyVersion(), chapter).update();

        if (chapter == 1) {
            db.sql("DELETE FROM player_place_discoveries WHERE player_id=?").param(playerId).update();
            db.sql("DELETE FROM player_map_exploration_cells WHERE player_id=?").param(playerId).update();
            db.sql("""
                    INSERT INTO player_place_discoveries(player_id,place_code,discovery_source,source_ref)
                    SELECT ?,place_code,'STORY','ADMIN_RESTART' FROM story_discoverable_places WHERE place_code='gwanghwamun'
                    ON CONFLICT(player_id,place_code) DO NOTHING
                    """).param(playerId).update();
        }

        Instant restartedAt = chapter == ALL_CLEARED ? db.sql("""
                UPDATE main_story_progress
                   SET status='COMPLETED',current_chapter=6,current_step='COMPLETED',consecutive_failures=0,assist_level=0,
                       max_reached_chapter=6,completed_at=now(),updated_at=now()
                 WHERE player_id=? RETURNING started_at
                """).param(playerId).query((rs, n) -> rs.getTimestamp(1).toInstant()).single()
                : db.sql("""
                UPDATE main_story_progress
                   SET status='ACTIVE',current_chapter=?,current_step=?,consecutive_failures=0,assist_level=0,
                       max_reached_chapter=GREATEST(max_reached_chapter,?),
                       started_at=now(),completed_at=NULL,updated_at=now()
                 WHERE player_id=? RETURNING started_at
                """).params(chapter, START_STEPS.get(chapter), chapter, playerId)
                .query((rs, n) -> rs.getTimestamp(1).toInstant()).single();

        story.grantStoryTreasuresThrough(playerId, chapter - 1); // 깬 차수 보물 (건너뛰어 켠 경우) · 냥은 주지 않음

        Map<String, Object> previousState = previousState(before);
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("operation", "MAIN_STORY_RESTART");
        payload.put("playerId", playerId.toString());
        payload.put("previousState", previousState);
        payload.put("selectedChapter", chapter);
        payload.put("deletedStepCompletions", deletedSteps);
        payload.put("deletedAcknowledgements", deletedAcknowledgements);
        payload.put("deletedCompletionRecords", deletedSteps + deletedAcknowledgements);
        payload.put("restartedAt", restartedAt.toString());
        audit.record(new AdminAuditLog.Entry(adminPlayerId, "MAIN_STORY_RESTART", "PLAYER", playerId.toString(),
                reason, payload, null, ip));

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("playerId", playerId);
        result.put("previousState", previousState);
        result.put("selectedChapter", chapter);
        result.put("deletedStepCompletions", deletedSteps);
        result.put("deletedAcknowledgements", deletedAcknowledgements);
        result.put("deletedCompletionRecords", deletedSteps + deletedAcknowledgements);
        result.put("mainStory", state(playerId));
        return result;
    }

    /** 메인 미션 켜기(ACTIVE) · 끄기(PAUSED). 완료한 스토리는 바꾸지 않음 · 진행 기록은 그대로 */
    @Transactional
    public Map<String, Object> setActive(UUID adminPlayerId, UUID playerId, StatusRequest input, String ip) {
        if (input == null || input.active() == null) {
            throw new ApiProblem(400, "INVALID_STORY_STATUS", "켜기 · 끄기를 선택해 주세요.");
        }
        String reason = input.reason() == null ? "" : input.reason().strip();
        if (reason.isEmpty() || reason.length() > 500) {
            throw new ApiProblem(400, "INVALID_REASON", "작업 사유를 1~500자로 입력해 주세요.");
        }
        String before = db.sql("SELECT status FROM main_story_progress WHERE player_id=? FOR UPDATE").param(playerId)
                .query(String.class).optional()
                .orElseThrow(() -> new ApiProblem(404, "MAIN_STORY_NOT_FOUND", "메인 스토리 진행 기록이 없습니다."));
        if ("COMPLETED".equals(before)) {
            throw new ApiProblem(409, "MAIN_STORY_COMPLETED", "이미 끝난 메인 스토리예요. 차수를 골라 다시 시작해 주세요.");
        }
        String next = input.active() ? "ACTIVE" : "PAUSED";
        db.sql("UPDATE main_story_progress SET status=?,updated_at=now() WHERE player_id=?").params(next, playerId).update();
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("operation", "MAIN_STORY_STATUS");
        payload.put("playerId", playerId.toString());
        payload.put("previousStatus", before);
        payload.put("status", next);
        audit.record(new AdminAuditLog.Entry(adminPlayerId, "MAIN_STORY_STATUS", "PLAYER", playerId.toString(),
                reason, payload, null, ip));
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("playerId", playerId);
        result.put("previousStatus", before);
        result.put("mainStory", state(playerId));
        return result;
    }

    private static Map<String, Object> previousState(Progress p) {
        Map<String, Object> state = new LinkedHashMap<>();
        state.put("status", p.status());
        state.put("currentChapter", p.currentChapter());
        state.put("currentStep", p.currentStep());
        state.put("maxReachedChapter", p.maxReachedChapter());
        state.put("consecutiveFailures", p.consecutiveFailures());
        state.put("assistLevel", p.assistLevel());
        state.put("startedAt", p.startedAt().toString());
        state.put("completedAt", p.completedAt() == null ? null : p.completedAt().toString());
        return state;
    }

    private record Progress(int storyVersion, String status, int currentChapter, String currentStep,
                            int maxReachedChapter, int consecutiveFailures, int assistLevel,
                            Instant startedAt, Instant completedAt) {}
}

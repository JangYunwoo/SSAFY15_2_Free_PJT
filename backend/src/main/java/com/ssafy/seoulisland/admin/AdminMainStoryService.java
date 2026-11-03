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
            2, "RIDE_TO_BORI", // 1101 #6: 2장 첫 단계는 지하철로 보리에게
            3, "WALKING_CHALLENGE", // 첫 수확 · 판매는 2장 (V20261102151248)
            4, "CONSULT_REALTOR",
            5, "FULFILL_NPC_COMMISSION",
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
     * {@code segment}: all · new(가입 하루 안에 스토리 시작) · existing(그 밖).
     * 장별 요약과 기준선 지표는 운영 목표({@link #TARGETS})와 함께 준다 (문종빈/1031 2번 작업 1단계).
     */
    @Transactional(readOnly = true)
    public Map<String, Object> funnel(int days) {
        return funnel(days, "all");
    }

    /** 2번작업.md "목표 플레이 구조" · "속도 조절 규칙" 의 운영 목표. */
    static final Map<String, Object> TARGETS = Map.of(
            "prologueMaxMinutes", 45,
            "firstDayAct1Rate", 0.5,
            "completionMedianDaysMin", 21,
            "completionMedianDaysMax", 35,
            "completedBefore14DaysMaxRate", 0.05);

    @Transactional(readOnly = true)
    public Map<String, Object> funnel(int days, String segment) {
        if (days < 1 || days > 365) {
            throw new ApiProblem(400, "INVALID_DAYS", "기간은 1~365일로 입력해 주세요.");
        }
        String seg = segment == null ? "all" : segment;
        if (!List.of("all", "new", "existing").contains(seg)) {
            throw new ApiProblem(400, "INVALID_SEGMENT", "구분은 all · new · existing 중에서 골라 주세요.");
        }
        String cohort = """
                WITH cohort AS (
                    SELECT m.player_id,m.story_version,m.status,m.current_chapter,m.current_step,m.started_at,
                           m.completed_at,m.max_reached_chapter,p.coin_balance
                      FROM main_story_progress m
                      JOIN players p ON p.id=m.player_id
                      JOIN accounts a ON a.id=p.account_id
                     WHERE a.role<>'ADMIN' AND m.started_at>=now()-make_interval(days=>:days)
                       AND NOT EXISTS(SELECT 1 FROM main_story_review_modes r WHERE r.player_id=m.player_id)
                       AND (:seg='all' OR (:seg='new')=(p.created_at>=m.started_at-interval '1 day'))
                )
                """;

        Map<String, Object> players = db.sql(cohort + """
                SELECT count(*) total,
                       count(*) FILTER (WHERE status='ACTIVE') active,
                       count(*) FILTER (WHERE status='PAUSED') paused,
                       count(*) FILTER (WHERE status='COMPLETED') completed
                  FROM cohort
                """).param("days", days).param("seg", seg).query((rs, n) -> {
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
                """).param("days", days).param("seg", seg).query((rs, n) -> {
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
                """).param("days", days).param("seg", seg).query((rs, n) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("chapter", rs.getInt("current_chapter"));
                    m.put("stepCode", rs.getString("current_step"));
                    m.put("players", rs.getInt("players"));
                    m.put("medianIdleMinutes", Math.round(rs.getDouble("median_idle_minutes") * 10) / 10.0);
                    return m;
                }).list();

        // 장별: 도달 · 완료 · 머묾 · 7일 넘게 멈춤, 시작부터 그 장 마지막 완료까지 걸린 시간, 머문 사람의 보유 냥
        String perChapter = cohort + """
                , per_ch AS (
                    SELECT c.player_id,c.chapter,max(c.completed_at) last_at
                      FROM main_story_step_completions c
                      JOIN cohort k ON k.player_id=c.player_id AND k.story_version=c.story_version
                     WHERE c.completed_at>=k.started_at
                     GROUP BY c.player_id,c.chapter
                ), k AS (
                    SELECT cohort.*,(cohort.status='COMPLETED') finished,
                           coalesce((SELECT max(p.last_at) FROM per_ch p WHERE p.player_id=cohort.player_id),
                                    cohort.started_at) last_progress_at
                      FROM cohort
                )
                """;
        List<Map<String, Object>> chapters = db.sql(perChapter + """
                SELECT g.ch chapter,
                       count(*) FILTER (WHERE k.finished OR k.max_reached_chapter>=g.ch) reached,
                       count(*) FILTER (WHERE k.finished OR k.current_chapter>g.ch) completed,
                       count(*) FILTER (WHERE NOT k.finished AND k.current_chapter=g.ch) waiting,
                       count(*) FILTER (WHERE NOT k.finished AND k.current_chapter=g.ch
                                          AND k.last_progress_at<now()-interval '7 days') stalled,
                       percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM p.last_at-k.started_at))
                           FILTER (WHERE (k.finished OR k.current_chapter>g.ch) AND p.last_at IS NOT NULL)/60 median_minutes,
                       percentile_cont(0.5) WITHIN GROUP (ORDER BY k.coin_balance)
                           FILTER (WHERE NOT k.finished AND k.current_chapter=g.ch) median_balance
                  FROM k CROSS JOIN generate_series(1,(SELECT greatest(6,coalesce(max(max_reached_chapter),1)) FROM cohort)) g(ch)
                  LEFT JOIN per_ch p ON p.player_id=k.player_id AND p.chapter=g.ch
                 GROUP BY g.ch ORDER BY g.ch
                """).param("days", days).param("seg", seg).query((rs, n) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("chapter", rs.getInt("chapter"));
                    m.put("reached", rs.getInt("reached"));
                    m.put("completed", rs.getInt("completed"));
                    m.put("waiting", rs.getInt("waiting"));
                    m.put("stalled", rs.getInt("stalled"));
                    m.put("medianMinutesFromStart", roundedOrNull(rs.getObject("median_minutes")));
                    Object balance = rs.getObject("median_balance");
                    m.put("medianBalance", balance == null ? null : Math.round(((Number) balance).doubleValue()));
                    return m;
                }).list();

        Map<String, Object> baseline = db.sql(perChapter + """
                SELECT count(*) total,
                       percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM p1.last_at-k.started_at))
                           FILTER (WHERE (k.finished OR k.current_chapter>1) AND p1.last_at IS NOT NULL)/60 prologue_minutes,
                       count(*) FILTER (WHERE k.started_at<=now()-interval '1 day'
                                          AND (k.finished OR k.current_chapter>1) AND p1.last_at IS NOT NULL
                                          AND p1.last_at<=k.started_at+interval '1 day') first_day_act1,
                       count(*) FILTER (WHERE k.started_at<=now()-interval '1 day') day_old,
                       percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM k.completed_at-k.started_at))
                           FILTER (WHERE k.finished AND k.completed_at IS NOT NULL)/86400 completion_days,
                       count(*) FILTER (WHERE k.finished AND k.completed_at IS NOT NULL) completed,
                       count(*) FILTER (WHERE k.finished AND k.completed_at<k.started_at+interval '1 day') within_day,
                       count(*) FILTER (WHERE k.finished AND k.completed_at<k.started_at+interval '14 days') before14
                  FROM k LEFT JOIN per_ch p1 ON p1.player_id=k.player_id AND p1.chapter=1
                """).param("days", days).param("seg", seg).query((rs, n) -> {
                    int total = rs.getInt("total");
                    int completed = rs.getInt("completed");
                    int dayOld = rs.getInt("day_old");
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("prologueMedianMinutes", roundedOrNull(rs.getObject("prologue_minutes")));
                    // 시작한 지 하루가 지난 사람만 분모로 둔다 (오늘 시작한 사람은 아직 판단할 수 없음)
                    m.put("firstDayAct1Rate", dayOld == 0 ? null : ratio(rs.getInt("first_day_act1"), dayOld));
                    m.put("completionMedianDays", roundedOrNull(rs.getObject("completion_days")));
                    m.put("completedWithinDayRate", total == 0 ? null : ratio(rs.getInt("within_day"), total));
                    m.put("completedBefore14DaysRate", completed == 0 ? null : ratio(rs.getInt("before14"), completed));
                    return m;
                }).single();

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("days", days);
        result.put("segment", seg);
        result.put("players", players);
        result.put("steps", steps);
        result.put("waiting", waiting);
        result.put("chapters", chapters);
        result.put("baseline", baseline);
        result.put("targets", TARGETS);
        result.put("firstSession", firstSession(cohort, days, seg));
        return result;
    }

    /**
     * 첫 세션 이탈: 스토리를 시작한 뒤 처음 끝난 접속(3초 미만 제외) 하나만 본다.
     * 그 접속이 끝날 때까지 마지막으로 완료한 단계 · 마지막으로 머문 장소 · 이후 다시 접속했는지.
     * 마지막 완료 단계가 없으면 첫 단계도 못 끝내고 나간 것 (stepCode=null).
     */
    private Map<String, Object> firstSession(String cohort, int days, String seg) {
        String ended = cohort + """
                , fs AS (
                    SELECT DISTINCT ON (k.player_id) k.player_id,k.story_version,k.started_at story_started,
                           s.id session_id,s.started_at,s.ended_at
                      FROM cohort k JOIN play_sessions s ON s.player_id=k.player_id
                     WHERE s.ended_at IS NOT NULL AND s.ended_at>=k.started_at
                       AND s.ended_at-s.started_at>=interval '3 seconds'
                     ORDER BY k.player_id,s.started_at
                ), last_place AS (
                    SELECT DISTINCT ON (v.session_id) v.session_id,v.place_kind,v.place_ref
                      FROM place_visits v JOIN fs ON fs.session_id=v.session_id
                     WHERE v.entered_at>=now()-make_interval(days=>:days)-interval '1 day'
                     ORDER BY v.session_id,v.entered_at DESC
                ), ended AS (
                    SELECT fs.player_id,extract(epoch FROM fs.ended_at-fs.started_at)/60 minutes,
                           EXISTS(SELECT 1 FROM play_sessions s2
                                   WHERE s2.player_id=fs.player_id AND s2.started_at>fs.ended_at) returned,
                           lc.chapter last_chapter,lc.step_code last_step,
                           lp.place_kind || coalesce(':' || lp.place_ref,'') place
                      FROM fs
                      LEFT JOIN LATERAL (
                          SELECT c.chapter,c.step_code FROM main_story_step_completions c
                           WHERE c.player_id=fs.player_id AND c.story_version=fs.story_version
                             AND c.completed_at>=fs.story_started AND c.completed_at<=fs.ended_at
                           ORDER BY c.completed_at DESC LIMIT 1) lc ON true
                      LEFT JOIN last_place lp ON lp.session_id=fs.session_id
                )
                """;

        Map<String, Object> summary = db.sql(ended + """
                SELECT count(*) players,count(*) FILTER (WHERE returned) returned,
                       percentile_cont(0.5) WITHIN GROUP (ORDER BY minutes) median_minutes
                  FROM ended
                """).param("days", days).param("seg", seg).query((rs, n) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("players", rs.getInt("players"));
                    m.put("returned", rs.getInt("returned"));
                    m.put("medianMinutes", roundedOrNull(rs.getObject("median_minutes")));
                    return m;
                }).single();

        List<Map<String, Object>> byLastStep = db.sql(ended + """
                SELECT last_chapter,last_step,count(*) players,count(*) FILTER (WHERE returned) returned,
                       percentile_cont(0.5) WITHIN GROUP (ORDER BY minutes) median_minutes
                  FROM ended GROUP BY last_chapter,last_step
                 ORDER BY count(*) DESC,last_chapter NULLS FIRST,last_step NULLS FIRST
                """).param("days", days).param("seg", seg).query((rs, n) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("chapter", rs.getObject("last_chapter") == null ? null : rs.getInt("last_chapter"));
                    m.put("stepCode", rs.getString("last_step"));
                    m.put("players", rs.getInt("players"));
                    m.put("returned", rs.getInt("returned"));
                    m.put("medianMinutes", roundedOrNull(rs.getObject("median_minutes")));
                    return m;
                }).list();

        List<Map<String, Object>> byLastPlace = db.sql(ended + """
                SELECT place,count(*) players,count(*) FILTER (WHERE returned) returned
                  FROM ended GROUP BY place ORDER BY count(*) DESC,place NULLS LAST LIMIT 10
                """).param("days", days).param("seg", seg).query((rs, n) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("place", rs.getString("place"));
                    m.put("players", rs.getInt("players"));
                    m.put("returned", rs.getInt("returned"));
                    return m;
                }).list();

        Map<String, Object> result = new LinkedHashMap<>(summary);
        result.put("byLastStep", byLastStep);
        result.put("byLastPlace", byLastPlace);
        return result;
    }

    private static Double roundedOrNull(Object value) {
        return value == null ? null : Math.round(((Number) value).doubleValue() * 10) / 10.0;
    }

    private static double ratio(int part, int whole) {
        return Math.round(part * 1000.0 / whole) / 1000.0;
    }

    @Transactional
    public Map<String, Object> restart(UUID adminPlayerId, UUID playerId, RestartRequest input, String ip) {
        // chapter 7 = 1~6차 모두 깬 상태 (관리자 ON/OFF 스위치에서 6차를 켤 때)
        if (input == null || input.chapter() == null || (!START_STEPS.containsKey(input.chapter()) && input.chapter() != ALL_CLEARED)) {
            throw new ApiProblem(400, "INVALID_STORY_CHAPTER", "재시작 차수는 1~6 중에서 선택해 주세요.");
        }
        String reason = AdminReason.require(input.reason());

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
        Map<String, Object> beforeView = new LinkedHashMap<>();
        if (before != null) {
            beforeView.put("status", before.status());
            beforeView.put("chapter", before.currentChapter());
            beforeView.put("step", before.currentStep());
        }
        payload.put("before", beforeView);
        payload.put("after", Map.of("chapter", chapter));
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
        String reason = AdminReason.require(input.reason());
        String before = db.sql("SELECT status FROM main_story_progress WHERE player_id=? FOR UPDATE").param(playerId)
                .query(String.class).optional()
                .orElseThrow(() -> new ApiProblem(404, "MAIN_STORY_NOT_FOUND", "메인 스토리 진행 기록이 없습니다."));
        if ("COMPLETED".equals(before)) {
            throw new ApiProblem(409, "MAIN_STORY_COMPLETED", "이미 끝난 메인 스토리예요. 차수를 골라 다시 시작해 주세요.");
        }
        String next = input.active() ? "ACTIVE" : "PAUSED";
        if (next.equals(before)) {
            // 같은 값: 바꾸지도 기록하지도 않는다 (9번 2-c)
            AdminAuditLog.noChange();
            Map<String, Object> same = new LinkedHashMap<>();
            same.put("playerId", playerId);
            same.put("previousStatus", before);
            same.put("changed", false);
            same.put("mainStory", state(playerId));
            return same;
        }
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
        result.put("changed", true);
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

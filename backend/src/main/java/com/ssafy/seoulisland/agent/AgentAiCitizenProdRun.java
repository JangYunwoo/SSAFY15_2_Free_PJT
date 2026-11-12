package com.ssafy.seoulisland.agent;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.Map;
import java.util.UUID;
import java.util.function.LongSupplier;
import java.util.regex.Pattern;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * AI 시민 <b>운영 1회 ACTIVE</b> 허가 (docs/agents/ai-citizen-production-one-action.md).
 *
 * <p>운영 프로필의 ACTIVE 전역 차단({@link AgentAiCitizenActive#on()})은 그대로 두고, 여기서만 좁은 예외를 연다.
 * 아래가 모두 맞아야 AI 실행 판단을 받는다. 하나라도 빠지거나 틀리면 거절 (기본 꺼짐).
 * <ul>
 *   <li>{@code app.agents.ai-citizen.prod-run.enabled=true}</li>
 *   <li>지정한 계정 UUID 하나 ({@code prod-run.player-id})</li>
 *   <li>실행 ID ({@code prod-run.run-id}) 가 판단 기록의 {@code shadow.prodRunId} 와 같음</li>
 *   <li>만료 시각 ({@code prod-run.expires-at}, ISO-8601) 전이고, 지금부터 30분 안 (더 긴 창은 설정 오류로 거절)</li>
 *   <li>도구 WORK · 활동 낚시(fishing) 하나</li>
 *   <li>사는 집이 없음 (목표 완료 뒤 실행 없음 — 기존 ACTIVE 와 같은 기준)</li>
 *   <li>그 실행 ID 로 처음 받는 판단 — {@code agent_ai_prod_runs.run_id} 기본키에 INSERT … ON CONFLICT DO NOTHING 으로 원자적으로 확보.
 *       동시에 두 요청 · 서버 재시작 · 다른 실행기 · 다른 actionKey 로도 두 번 받지 않는다. 확보한 실행 ID 는 되돌리지 않는다</li>
 * </ul>
 * 실행기가 보낸 "허용됨" 값은 믿지 않는다 (서버가 계정 · 활동 · 실행 ID · 만료 · 한도를 직접 본다).
 */
@Component
public class AgentAiCitizenProdRun {

    static final Duration MAX_WINDOW = Duration.ofMinutes(30);
    static final String ACTIVITY = "fishing";
    static final Pattern RUN_ID = Pattern.compile("[a-z0-9][a-z0-9-]{5,63}");

    private final JdbcClient db;
    private final TransactionTemplate tx;
    private volatile boolean enabled; // 시험이 바꿀 수 있게 final 아님 (운영 값은 설정으로만)
    private volatile UUID playerId;
    private volatile String runId;
    private volatile Instant expiresAt;
    private Clock clock = Clock.systemUTC();

    @Autowired
    public AgentAiCitizenProdRun(JdbcClient db, TransactionTemplate tx,
            @Value("${app.agents.ai-citizen.prod-run.enabled:false}") boolean enabled,
            @Value("${app.agents.ai-citizen.prod-run.player-id:}") String playerId,
            @Value("${app.agents.ai-citizen.prod-run.run-id:}") String runId,
            @Value("${app.agents.ai-citizen.prod-run.expires-at:}") String expiresAt) {
        this.db = db;
        this.tx = tx;
        this.enabled = enabled;
        this.playerId = uuid(playerId);
        this.runId = runId == null || !RUN_ID.matcher(runId.trim()).matches() ? null : runId.trim();
        this.expiresAt = instant(expiresAt);
    }

    void clock(Clock clock) {
        this.clock = clock;
    }

    private static UUID uuid(String s) {
        try {
            return s == null || s.isBlank() ? null : UUID.fromString(s.trim());
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    private static Instant instant(String s) {
        try {
            return s == null || s.isBlank() ? null : Instant.parse(s.trim());
        } catch (DateTimeParseException e) {
            return null;
        }
    }

    /** 이 판단이 운영 1회 예외를 쓰려는가 (실행 ID 를 실어 보냈고 예외가 켜져 있음). 아니면 기존 ACTIVE 규칙으로 */
    boolean applies(String requestedRunId) {
        return enabled && requestedRunId != null && !requestedRunId.isBlank();
    }

    /** 허가 범위 확인 (한도는 {@link #claim} 이 DB 와 같이 본다) */
    void check(UUID player, String action, Map<String, Object> args, String requestedRunId) {
        if (!enabled)
            throw new ApiProblem(400, "SHADOW_EXECUTION_FORBIDDEN", "운영 1회 ACTIVE 허가가 꺼져 있습니다.");
        if (playerId == null || runId == null || expiresAt == null)
            throw new ApiProblem(400, "PROD_RUN_MISCONFIGURED", "운영 1회 허가 설정(계정 · 실행 ID · 만료)이 비었거나 틀렸습니다.");
        if (!playerId.equals(player))
            throw new ApiProblem(403, "ACTIVE_NOT_TARGET", "운영 1회 허가 대상 계정이 아닙니다.");
        if (!runId.equals(requestedRunId))
            throw new ApiProblem(403, "PROD_RUN_MISMATCH", "허가한 실행 ID 가 아닙니다.");
        Instant now = clock.instant();
        if (!now.isBefore(expiresAt))
            throw new ApiProblem(409, "PROD_RUN_EXPIRED", "운영 1회 허가 시간이 지났습니다.");
        if (expiresAt.isAfter(now.plus(MAX_WINDOW)))
            throw new ApiProblem(400, "PROD_RUN_WINDOW_TOO_LONG", "운영 1회 허가는 30분 안에 끝나야 합니다.");
        Object activity = args == null ? null : args.get("activity");
        if (!"WORK".equals(action) || !ACTIVITY.equals(activity))
            throw new ApiProblem(400, "ACTIVE_ACTION_NOT_ALLOWED", "운영 1회 허가는 낚시(WORK fishing) 한 가지만 실행합니다.");
    }

    /**
     * 실행 ID 를 확보하고 판단 기록을 남긴다 (한 트랜잭션). 이미 확보된 실행 ID 면 409 ACTIVE_LIMIT_REACHED.
     * @param residentialHomes 사는 집 수 (있으면 409 ACTIVE_GOAL_DONE)
     * @param insert 판단 기록 INSERT (id 반환)
     */
    long claim(UUID player, String action, Map<String, Object> args, String requestedRunId, long residentialHomes, LongSupplier insert) {
        check(player, action, args, requestedRunId);
        if (residentialHomes > 0)
            throw new ApiProblem(409, "ACTIVE_GOAL_DONE", "이미 사는 집이 있습니다 (집 마련 목표 완료).");
        Long id = tx.execute(status -> {
            int got = db.sql("""
                    INSERT INTO agent_ai_prod_runs(run_id, player_id, activity, expires_at) VALUES (?,?,?,?)
                    ON CONFLICT (run_id) DO NOTHING
                    """).params(runId, player, ACTIVITY, java.sql.Timestamp.from(expiresAt)).update();
            if (got == 0) return null;
            long decisionId = insert.getAsLong();
            db.sql("UPDATE agent_ai_prod_runs SET decision_id=? WHERE run_id=?").params(decisionId, runId).update();
            return decisionId;
        });
        if (id == null)
            throw new ApiProblem(409, "ACTIVE_LIMIT_REACHED", "이 실행 ID 의 운영 1회 실행을 이미 썼습니다.");
        return id;
    }

    /** 타임라인 · 확인용 (비밀 없음) */
    Map<String, Object> status() {
        Map<String, Object> out = new java.util.LinkedHashMap<>();
        out.put("enabled", enabled);
        out.put("playerId", playerId == null ? null : playerId.toString());
        out.put("runId", runId);
        out.put("expiresAt", expiresAt == null ? null : expiresAt.toString());
        out.put("used", runId != null && db.sql("SELECT count(*) FROM agent_ai_prod_runs WHERE run_id=?").param(runId).query(Long.class).single() > 0);
        return out;
    }
}

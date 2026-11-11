package com.ssafy.seoulisland.agent;

import com.ssafy.seoulisland.mvp.ApiProblem;
import java.util.Arrays;
import java.util.Set;
import java.util.UUID;
import java.util.function.LongSupplier;
import java.util.stream.Collectors;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * AI 시민 4단계: ACTIVE 한 번 실행 허가 (docs/agents/ai-citizen-active-one-action.md).
 *
 * <p>실행기가 로컬 모델의 선택을 실제로 실행하려면 먼저 {@code POST /api/v1/agent/decide} 에 {@code shadow.executedPolicy=AI} 로
 * 판단을 남겨야 하고, 서버가 여기서 허가해야 한다. 실행기 쪽 설정이 틀려도 서버가 한 번 더 막는다.
 *
 * <ul>
 *   <li>기본 꺼짐 ({@code app.agents.ai-citizen.active.enabled=false}). 운영 프로필(prod)이면 켜져 있어도 거절.</li>
 *   <li>설정한 계정 UUID 하나만 ({@code active.player-id}).</li>
 *   <li>돈벌이 활동 한 종류만: 코드 상한 {@link #CODE_ACTIVITIES}(낚시) 와 설정의 교집합, 도구는 WORK 만 (구매 · 대출 · 이동 없음).</li>
 *   <li>실행 횟수 상한 {@code active.max-runs} (최대 1): 이미 AI 정책 판단이 그만큼 있으면 409 — 한 번 쓰면 다시 켜도 추가 실행 없음.</li>
 * </ul>
 */
@Component
public class AgentAiCitizenActive {

    /** 이번 단계에서 실행을 허락할 수 있는 활동의 상한 (설정으로 넓힐 수 없다) */
    static final Set<String> CODE_ACTIVITIES = Set.of("fishing");
    static final int CODE_MAX_RUNS = 1;

    private final JdbcClient db;
    private final Environment env;
    private final boolean enabled;
    private volatile UUID playerId;
    private final Set<String> activities;
    private final int maxRuns;

    public AgentAiCitizenActive(JdbcClient db, Environment env,
            @Value("${app.agents.ai-citizen.active.enabled:false}") boolean enabled,
            @Value("${app.agents.ai-citizen.active.player-id:}") String playerId,
            @Value("${app.agents.ai-citizen.active.activities:fishing}") String activities,
            @Value("${app.agents.ai-citizen.active.max-runs:1}") int maxRuns) {
        this.db = db;
        this.env = env;
        this.enabled = enabled;
        this.playerId = parse(playerId);
        this.activities = Arrays.stream(activities.split(",")).map(String::trim).filter(CODE_ACTIVITIES::contains).collect(Collectors.toUnmodifiableSet());
        this.maxRuns = Math.max(0, Math.min(CODE_MAX_RUNS, maxRuns));
    }

    private static UUID parse(String s) {
        try {
            return s == null || s.isBlank() ? null : UUID.fromString(s.trim());
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    boolean on() {
        return enabled && !env.acceptsProfiles(Profiles.of("prod"));
    }

    /** 이 계정 · 행동이 ACTIVE 실행 판단을 남길 수 있는가 (횟수는 {@link #record} 에서 기록과 같이 본다) */
    void check(UUID player, String action, String activity) {
        if (!on())
            throw new ApiProblem(400, "SHADOW_EXECUTION_FORBIDDEN", "ACTIVE 가 꺼져 있습니다 (AI 추천 실행 불가).");
        if (playerId == null || !playerId.equals(player))
            throw new ApiProblem(403, "ACTIVE_NOT_TARGET", "ACTIVE 실행이 허락된 계정이 아닙니다.");
        if (!"WORK".equals(action) || activity == null || !activities.contains(activity))
            throw new ApiProblem(400, "ACTIVE_ACTION_NOT_ALLOWED", "ACTIVE 는 허락된 돈벌이 활동 한 종류만 실행합니다.");
    }

    /**
     * 허가를 다시 보고 횟수를 센 뒤 판단 기록을 남긴다 (한 서버 안에서 동시에 두 번 통과하지 않게 묶음).
     * @param insert 판단 기록 INSERT (id 반환)
     */
    synchronized long record(UUID player, String action, String activity, LongSupplier insert) {
        check(player, action, activity);
        long used = db.sql("""
                SELECT count(*) FROM agent_decisions WHERE player_id=? AND evidence->'shadow'->>'executedPolicy'='AI'
                """).param(player).query(Long.class).single();
        if (used >= maxRuns)
            throw new ApiProblem(409, "ACTIVE_LIMIT_REACHED", "ACTIVE 실행 횟수를 다 썼습니다.");
        return insert.getAsLong();
    }
}

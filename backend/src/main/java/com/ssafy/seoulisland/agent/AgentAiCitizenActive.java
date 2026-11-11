package com.ssafy.seoulisland.agent;

import com.ssafy.seoulisland.mvp.ApiProblem;
import java.util.Arrays;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.LongSupplier;
import java.util.stream.Collectors;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * AI 시민 ACTIVE 실행 허가 (4단계 docs/agents/ai-citizen-active-one-action.md · 5단계 docs/agents/ai-citizen-home-purchase.md).
 *
 * <p>실행기가 로컬 모델의 선택을 실제로 실행하려면 먼저 {@code POST /api/v1/agent/decide} 에 {@code shadow.executedPolicy=AI} 로
 * 판단을 남겨야 하고, 서버가 여기서 허가해야 한다. 실행기 쪽 설정이 틀리거나 다시 시작돼도 서버 기록 · 소유권으로 한 번 더 막는다.
 *
 * <ul>
 *   <li>기본 꺼짐 ({@code app.agents.ai-citizen.active.enabled=false}). 운영 프로필(prod)이면 켜져 있어도 거절.</li>
 *   <li>설정한 계정 UUID 하나만 ({@code active.player-id}).</li>
 *   <li>도구: 설정({@code active.actions}, 기본 WORK)과 코드 상한 {@link #CODE_ACTIONS}(WORK · BUY_PROPERTY · REPORT_RESULT)의 교집합.
 *       대출 · 이동 · 상태 확인 도구는 실행 허가 대상이 아니다.</li>
 *   <li>WORK 활동: 설정({@code active.activities}, 기본 낚시)과 코드 상한 {@link #CODE_ACTIVITIES}(낚시 · 물고기 판매)의 교집합.</li>
 *   <li>BUY_PROPERTY: 설정한 목표 parcel({@code active.target-property-id}) 또는 허락한 대안({@code active.alternative-property-ids}, 6단계) ·
 *       주거용 매물만 · 실행된 AI 구매는 {@link #MAX_PURCHASES} 번.</li>
 *   <li>사는 집(HOME · APARTMENT · OFFICETEL)이 이미 있으면 WORK · BUY 는 409 ACTIVE_GOAL_DONE (목표 완료 뒤 추가 실행 없음).</li>
 *   <li>AI 정책 판단 수 상한 {@code active.max-runs} (기본 1, 코드 상한 {@link #CODE_MAX_RUNS}). 넘으면 409 — 실행기를 다시 켜도 늘지 않는다.</li>
 * </ul>
 */
@Component
public class AgentAiCitizenActive {

    /** 실행을 허락할 수 있는 활동의 상한 (설정으로 넓힐 수 없다) */
    static final Set<String> CODE_ACTIVITIES = Set.of("fishing", "sell");
    static final Set<String> CODE_ACTIONS = Set.of("WORK", "BUY_PROPERTY", "REPORT_RESULT");
    static final Set<String> RESIDENTIAL = Set.of("HOME", "APARTMENT", "OFFICETEL");
    static final int CODE_MAX_RUNS = 20;
    static final int MAX_PURCHASES = 1;
    /** 결제 순간 낡은 상태로 거절된 구매 시도 허용 수 (6단계 재계획, 실행기 maxReplans 4 보다 작게) */
    static final int MAX_STALE_PURCHASE_REFUSALS = 2;

    private final JdbcClient db;
    private final Environment env;
    private final boolean enabled;
    private volatile UUID playerId;
    private final Set<String> actions;
    private final Set<String> activities;
    private volatile String targetPropertyId;
    private volatile Set<String> alternativePropertyIds;
    private final int maxRuns;

    @Autowired
    public AgentAiCitizenActive(JdbcClient db, Environment env,
            @Value("${app.agents.ai-citizen.active.enabled:false}") boolean enabled,
            @Value("${app.agents.ai-citizen.active.player-id:}") String playerId,
            @Value("${app.agents.ai-citizen.active.activities:fishing}") String activities,
            @Value("${app.agents.ai-citizen.active.max-runs:1}") int maxRuns,
            @Value("${app.agents.ai-citizen.active.actions:WORK}") String actions,
            @Value("${app.agents.ai-citizen.active.target-property-id:}") String targetPropertyId,
            @Value("${app.agents.ai-citizen.active.alternative-property-ids:}") String alternativePropertyIds) {
        this.db = db;
        this.env = env;
        this.enabled = enabled;
        this.playerId = parse(playerId);
        this.activities = split(activities, CODE_ACTIVITIES);
        this.actions = split(actions, CODE_ACTIONS);
        this.targetPropertyId = parse(targetPropertyId) == null ? null : parse(targetPropertyId).toString();
        this.alternativePropertyIds = Arrays.stream(String.valueOf(alternativePropertyIds).split(",")).map(AgentAiCitizenActive::parse)
                .filter(java.util.Objects::nonNull).map(UUID::toString).collect(Collectors.toUnmodifiableSet());
        this.maxRuns = Math.max(0, Math.min(CODE_MAX_RUNS, maxRuns));
    }

    /** 4단계 생성자 (도구 WORK · 목표 집 없음) */
    public AgentAiCitizenActive(JdbcClient db, Environment env, boolean enabled, String playerId, String activities, int maxRuns) {
        this(db, env, enabled, playerId, activities, maxRuns, "WORK", "", "");
    }

    private static Set<String> split(String csv, Set<String> cap) {
        return Arrays.stream(String.valueOf(csv).split(",")).map(String::trim).filter(cap::contains).collect(Collectors.toUnmodifiableSet());
    }

    private static UUID parse(String s) {
        try {
            return s == null || s.isBlank() ? null : UUID.fromString(s.trim());
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    /** 7단계 타임라인(읽기 전용): 이 계정에 서버 ACTIVE 허가가 켜져 있나 · 지정한 목표 집 · 허락한 대안 집 */
    Map<String, Object> statusFor(UUID player) {
        boolean mine = playerId != null && playerId.equals(player);
        Map<String, Object> out = new java.util.LinkedHashMap<>();
        out.put("activeAllowed", mine && on());
        out.put("targetPropertyId", mine ? targetPropertyId : null);
        out.put("alternativePropertyIds", mine ? alternativePropertyIds.stream().sorted().toList() : java.util.List.of());
        return out;
    }

    boolean on() {
        return enabled && !env.acceptsProfiles(Profiles.of("prod"));
    }

    /** 이 계정 · 도구 · 인자가 ACTIVE 실행 판단을 남길 수 있는가 (횟수 · 구매 · 목표 완료는 {@link #record} 에서 기록과 같이 본다) */
    void check(UUID player, String action, Map<String, Object> args) {
        if (!on())
            throw new ApiProblem(400, "SHADOW_EXECUTION_FORBIDDEN", "ACTIVE 가 꺼져 있습니다 (AI 추천 실행 불가).");
        if (playerId == null || !playerId.equals(player))
            throw new ApiProblem(403, "ACTIVE_NOT_TARGET", "ACTIVE 실행이 허락된 계정이 아닙니다.");
        if (action == null || !actions.contains(action))
            throw new ApiProblem(400, "ACTIVE_ACTION_NOT_ALLOWED", "ACTIVE 가 허락하지 않은 도구입니다.");
        Object activity = args == null ? null : args.get("activity");
        if ("WORK".equals(action) && !(activity instanceof String a && activities.contains(a)))
            throw new ApiProblem(400, "ACTIVE_ACTION_NOT_ALLOWED", "ACTIVE 는 허락된 돈벌이 활동만 실행합니다.");
        if ("BUY_PROPERTY".equals(action)) {
            String id = String.valueOf(args == null ? null : args.get("propertyId"));
            boolean allowed = (targetPropertyId != null && targetPropertyId.equals(id)) || alternativePropertyIds.contains(id);
            if (!allowed)
                throw new ApiProblem(400, "ACTIVE_ACTION_NOT_ALLOWED", "ACTIVE 는 지정한 목표 집 · 허락한 대안 집만 삽니다.");
            String cls = db.sql("SELECT property_class FROM property_parcels WHERE id=?").param(UUID.fromString(id))
                    .query(String.class).optional().orElse(null);
            if (cls == null || !RESIDENTIAL.contains(cls))
                throw new ApiProblem(400, "ACTIVE_ACTION_NOT_ALLOWED", "주거용 집만 삽니다 (텃밭 · 차고 · 가게 아님).");
        }
    }

    /** 4단계 호환: WORK 활동 하나 */
    void check(UUID player, String action, String activity) {
        check(player, action, activity == null ? Map.of() : Map.of("activity", activity));
    }

    /** 사는 집 수 (AgentWorldState assets.residentialHomes 와 같은 기준) */
    long residentialHomes(UUID player) {
        return db.sql("""
                SELECT count(*) FROM owned_assets oa
                JOIN property_instances pi ON pi.owned_asset_id=oa.id AND pi.released_at IS NULL
                JOIN property_parcels pp ON pp.id=pi.parcel_id
                WHERE oa.owner_player_id=? AND oa.asset_type='PROPERTY' AND oa.lifecycle_status='ACTIVE'
                  AND pp.property_class IN ('HOME','APARTMENT','OFFICETEL')
                """).param(player).query(Long.class).single();
    }

    /**
     * 허가를 다시 보고 횟수 · 구매 · 목표 완료를 센 뒤 판단 기록을 남긴다 (한 서버 안에서 동시에 두 번 통과하지 않게 묶음).
     * @param insert 판단 기록 INSERT (id 반환)
     */
    synchronized long record(UUID player, String action, Map<String, Object> args, LongSupplier insert) {
        check(player, action, args);
        if (("WORK".equals(action) || "BUY_PROPERTY".equals(action)) && residentialHomes(player) > 0)
            throw new ApiProblem(409, "ACTIVE_GOAL_DONE", "이미 사는 집이 있습니다 (집 마련 목표 완료).");
        long used = db.sql("""
                SELECT count(*) FROM agent_decisions WHERE player_id=? AND evidence->'shadow'->>'executedPolicy'='AI'
                """).param(player).query(Long.class).single();
        if (used >= maxRuns)
            throw new ApiProblem(409, "ACTIVE_LIMIT_REACHED", "ACTIVE 실행 횟수를 다 썼습니다.");
        if ("BUY_PROPERTY".equals(action)) {
            // 실제로 실행된 AI 구매 시도 (실행기 Life 할 일 ai_buy_home 의 행동 기록). precheck 에서 멈춘 판단은 세지 않는다.
            // 6단계: 결제 순간 낡은 상태로 거절된 시도(STALE_WORLD_STATE: PRICE_CHANGED 등, 돈 · 소유 변화 없음)는 구매로 세지 않되
            // 그런 거절도 MAX_STALE_PURCHASE_REFUSALS 번까지만. 결과를 모르는 시도(시간 초과 등)는 구매로 센다.
            // 이미 집이 생겼으면 위 ACTIVE_GOAL_DONE 이 먼저 막는다 (두 번 결제 없음).
            Map<String, Object> buys = db.sql("""
                    SELECT count(*) FILTER (WHERE NOT (status='FAILED' AND coalesce(failure_class,'')='STALE_WORLD_STATE')) AS counted,
                           count(*) FILTER (WHERE status='FAILED' AND failure_class='STALE_WORLD_STATE') AS refused
                    FROM agent_action_runs WHERE player_id=? AND activity='ai_buy_home'
                    """).param(player).query().singleRow();
            if (((Number) buys.get("counted")).longValue() >= MAX_PURCHASES
                    || ((Number) buys.get("refused")).longValue() >= MAX_STALE_PURCHASE_REFUSALS)
                throw new ApiProblem(409, "ACTIVE_PURCHASE_LIMIT", "ACTIVE 구매는 한 번만 합니다.");
        }
        return insert.getAsLong();
    }

    /** 4단계 호환 */
    synchronized long record(UUID player, String action, String activity, LongSupplier insert) {
        return record(player, action, activity == null ? Map.of() : Map.of("activity", activity), insert);
    }
}

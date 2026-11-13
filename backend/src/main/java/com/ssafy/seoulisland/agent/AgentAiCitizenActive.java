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
 *   <li>설정한 계정 UUID 만: 기본 시민 {@code active.player-id} (신일) + 8단계 추가 시민 {@code active.citizens}
 *       ("UUID=목표parcel|대안parcel|…" 를 쉼표로). 목표 · 대안 집 · 횟수 · 구매는 계정마다 따로 본다 (판단 · 행동 기록이 계정별).</li>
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
    /** 8단계: 추가로 허락한 시민 (계정 UUID → 목표 · 대안 집). 기본 시민(player-id)과 따로 */
    private volatile Map<UUID, Citizen> citizens = Map.of();
    /** 운영 1회 예외 (docs/agents/ai-citizen-production-one-action.md). 없거나 꺼져 있으면 기존 규칙 그대로 */
    private AgentAiCitizenProdRun prodRun;

    @Autowired(required = false)
    void prodRun(AgentAiCitizenProdRun prodRun) {
        this.prodRun = prodRun;
    }

    /** 추가 시민 한 명의 허가 범위 */
    record Citizen(String targetPropertyId, Set<String> alternativePropertyIds) {
    }

    /** 9 인자 (6단계까지와 같음, 추가 시민 없음) */
    public AgentAiCitizenActive(JdbcClient db, Environment env, boolean enabled, String playerId, String activities, int maxRuns,
            String actions, String targetPropertyId, String alternativePropertyIds) {
        this(db, env, enabled, playerId, activities, maxRuns, actions, targetPropertyId, alternativePropertyIds, "");
    }

    @Autowired
    public AgentAiCitizenActive(JdbcClient db, Environment env,
            @Value("${app.agents.ai-citizen.active.enabled:false}") boolean enabled,
            @Value("${app.agents.ai-citizen.active.player-id:}") String playerId,
            @Value("${app.agents.ai-citizen.active.activities:fishing}") String activities,
            @Value("${app.agents.ai-citizen.active.max-runs:1}") int maxRuns,
            @Value("${app.agents.ai-citizen.active.actions:WORK}") String actions,
            @Value("${app.agents.ai-citizen.active.target-property-id:}") String targetPropertyId,
            @Value("${app.agents.ai-citizen.active.alternative-property-ids:}") String alternativePropertyIds,
            @Value("${app.agents.ai-citizen.active.citizens:}") String citizens) {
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
        this.citizens = parseCitizens(citizens);
    }

    /**
     * "UUID=목표|대안|대안,UUID2=목표2" → 계정별 허가. UUID 가 아니거나 목표가 UUID 가 아닌 항목은 버린다 (조용히 넓어지지 않게).
     * 기본 시민(player-id)과 같은 UUID 는 무시한다 (기본 설정이 이긴다).
     */
    static Map<UUID, Citizen> parseCitizens(String csv) {
        Map<UUID, Citizen> out = new java.util.LinkedHashMap<>();
        for (String item : String.valueOf(csv == null ? "" : csv).split(",")) {
            String[] kv = item.trim().split("=", 2);
            if (kv.length != 2) continue;
            UUID id = parse(kv[0]);
            String[] homes = kv[1].split("\\|");
            UUID target = parse(homes[0]);
            if (id == null || target == null) continue;
            Set<String> alts = Arrays.stream(homes).skip(1).map(AgentAiCitizenActive::parse).filter(java.util.Objects::nonNull)
                    .map(UUID::toString).collect(Collectors.toUnmodifiableSet());
            out.put(id, new Citizen(target.toString(), alts));
        }
        return Map.copyOf(out);
    }

    /** 이 계정의 허가 범위 (기본 시민 → 추가 시민 순). 허락 안 된 계정이면 null */
    Citizen citizenOf(UUID player) {
        if (player == null) return null;
        if (playerId != null && playerId.equals(player)) return new Citizen(targetPropertyId, alternativePropertyIds);
        return citizens.get(player);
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
        Citizen c = citizenOf(player);
        Map<String, Object> out = new java.util.LinkedHashMap<>();
        out.put("activeAllowed", c != null && on());
        out.put("targetPropertyId", c == null ? null : c.targetPropertyId());
        out.put("alternativePropertyIds", c == null ? java.util.List.of() : c.alternativePropertyIds().stream().sorted().toList());
        return out;
    }

    boolean on() {
        return enabled && !env.acceptsProfiles(Profiles.of("prod"));
    }

    /** 이 계정 · 도구 · 인자가 ACTIVE 실행 판단을 남길 수 있는가 (횟수 · 구매 · 목표 완료는 {@link #record} 에서 기록과 같이 본다) */
    void check(UUID player, String action, Map<String, Object> args) {
        if (!on())
            throw new ApiProblem(400, "SHADOW_EXECUTION_FORBIDDEN", "ACTIVE 가 꺼져 있습니다 (AI 추천 실행 불가).");
        Citizen citizen = citizenOf(player);
        if (citizen == null)
            throw new ApiProblem(403, "ACTIVE_NOT_TARGET", "ACTIVE 실행이 허락된 계정이 아닙니다.");
        if (action == null || !actions.contains(action))
            throw new ApiProblem(400, "ACTIVE_ACTION_NOT_ALLOWED", "ACTIVE 가 허락하지 않은 도구입니다.");
        Object activity = args == null ? null : args.get("activity");
        if ("WORK".equals(action) && !(activity instanceof String a && activities.contains(a)))
            throw new ApiProblem(400, "ACTIVE_ACTION_NOT_ALLOWED", "ACTIVE 는 허락된 돈벌이 활동만 실행합니다.");
        if ("BUY_PROPERTY".equals(action)) {
            String id = String.valueOf(args == null ? null : args.get("propertyId"));
            // 이 계정에 허락한 목표 · 대안 집만 (다른 시민의 목표 집은 안 됨)
            boolean allowed = (citizen.targetPropertyId() != null && citizen.targetPropertyId().equals(id)) || citizen.alternativePropertyIds().contains(id);
            if (!allowed)
                throw new ApiProblem(400, "ACTIVE_ACTION_NOT_ALLOWED", "ACTIVE 는 지정한 목표 집 · 허락한 대안 집만 삽니다.");
            String cls = db.sql("SELECT property_class FROM property_parcels WHERE id=?").param(UUID.fromString(id))
                    .query(String.class).optional().orElse(null);
            if (cls == null || !RESIDENTIAL.contains(cls))
                throw new ApiProblem(400, "ACTIVE_ACTION_NOT_ALLOWED", "주거용 집만 삽니다 (텃밭 · 차고 · 가게 아님).");
        }
    }

    /**
     * 판단 기록의 실행 ID(shadow.prodRunId)가 있고 운영 1회 예외가 켜져 있으면 그 예외의 좁은 허가만 본다 (계정 · 실행 ID · 만료 · 낚시).
     * 아니면 기존 허가 (운영 프로필이면 거절).
     */
    void check(UUID player, String action, Map<String, Object> args, String prodRunId) {
        check(player, action, args, prodRunId, "home");
    }

    void check(UUID player, String action, Map<String, Object> args, String prodRunId, String purpose) {
        if (prodRun != null && prodRun.applies(prodRunId)) prodRun.check(player, action, args, prodRunId, purpose);
        else check(player, action, args);
    }

    /** 운영 1회 예외면 DB 로 실행 ID 를 원자적으로 확보하며 기록, 아니면 기존 {@link #record} */
    long record(UUID player, String action, Map<String, Object> args, String prodRunId, LongSupplier insert) {
        return record(player, action, args, prodRunId, "home", insert);
    }

    long record(UUID player, String action, Map<String, Object> args, String prodRunId, String purpose, LongSupplier insert) {
        if (prodRun != null && prodRun.applies(prodRunId))
            return prodRun.claim(player, action, args, prodRunId, purpose, residentialHomes(player), insert);
        return record(player, action, args, insert);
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

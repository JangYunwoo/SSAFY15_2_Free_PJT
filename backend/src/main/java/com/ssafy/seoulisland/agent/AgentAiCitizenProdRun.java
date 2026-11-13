package com.ssafy.seoulisland.agent;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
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
 * AI 시민 <b>운영 단계별 1회 ACTIVE</b> 허가 (docs/agents/ai-citizen-production-one-action.md · ai-citizen-experience-home-production.md).
 *
 * <p>운영 프로필의 ACTIVE 전역 차단({@link AgentAiCitizenActive#on()})은 그대로 두고, 여기서만 좁은 예외를 연다.
 * 아래가 모두 맞아야 AI 실행 판단을 받는다. 하나라도 빠지거나 틀리면 거절 (기본 꺼짐).
 * <ul>
 *   <li>{@code app.agents.ai-citizen.prod-run.enabled=true} · 지정 계정 UUID 하나 ({@code prod-run.player-id})</li>
 *   <li>실행 ID ({@code prod-run.run-id}) 가 판단 기록의 {@code shadow.prodRunId} 와 같음 · 만료 전이고 지금부터 30분 안</li>
 *   <li>단계 ({@code prod-run.stage}, 기본 fishing) 의 행동 하나:
 *     <ul>
 *       <li>fishing: WORK 낚시</li>
 *       <li>sell: WORK 판매 · {@code prod-run.after-run-id}(이미 쓴 낚시 실행 ID) 의 낚시 행동 시간 안에 잡혀 지금도 가진 물고기만
 *           (서버가 확보 순간 id 목록을 정해 {@code allowed.fishIds} 에 남긴다. 그 밖 물고기 · 전체 판매는 허가 밖)</li>
 *       <li>buy: BUY_PROPERTY · 승인 주택({@code prod-run.property-id}) 하나 · 주거용 · 판매 중 · 주인 없음 · 지금 가격 ≤ 최대 지출
 *           ({@code prod-run.max-spend}). 기본은 꺼짐 — 사용자 승인 뒤에만 설정한다</li>
 *     </ul></li>
 *   <li>사는 집이 없음 (목표 완료 뒤 실행 없음)</li>
 *   <li>그 실행 ID 로 처음 받는 판단 — {@code agent_ai_prod_runs.run_id} 기본키로 원자적으로 확보. 구매만 예외: 앞 판단이 실행 전에
 *       멈췄으면(같은 판단의 구매 행동 기록 없음) 한 번 더 (attempts ≤ 2, 최신 상태로 재판단). 확보한 실행 ID 는 되돌리지 않는다</li>
 * </ul>
 * 실행기가 보낸 "허용됨" · cost 값은 믿지 않는다 (서버가 계정 · 행동 · 실행 ID · 만료 · 물고기 · 가격 · 한도를 직접 본다).
 */
@Component
public class AgentAiCitizenProdRun {

    static final Duration MAX_WINDOW = Duration.ofMinutes(30);
    static final String ACTIVITY = "fishing";
    static final Set<String> STAGES = Set.of("fishing", "sell", "buy");
    static final Set<String> RESIDENTIAL = Set.of("HOME", "APARTMENT", "OFFICETEL");
    static final Pattern RUN_ID = Pattern.compile("[a-z0-9][a-z0-9-]{5,63}");
    /** 판매 단계가 한 번에 허락하는 물고기 수 상한 (낚시 15분 세션 기준 넉넉히) */
    static final int MAX_FISH = 50;
    static final int MAX_BUY_ATTEMPTS = 2;

    private final JdbcClient db;
    private final TransactionTemplate tx;
    private volatile boolean enabled; // 시험이 바꿀 수 있게 final 아님 (운영 값은 설정으로만)
    private volatile UUID playerId;
    private volatile String runId;
    private volatile Instant expiresAt;
    private volatile String stage;
    private volatile String afterRunId;
    private volatile UUID propertyId;
    private volatile Long maxSpend;
    private volatile String purpose = "home";
    private Clock clock = Clock.systemUTC();

    /** 기존 (낚시 단계만) 생성자 — 시험 · 예전 설정 호환 */
    public AgentAiCitizenProdRun(JdbcClient db, TransactionTemplate tx, boolean enabled, String playerId, String runId, String expiresAt) {
        this(db, tx, enabled, playerId, runId, expiresAt, "fishing", "", "", "");
    }

    @Autowired
    public AgentAiCitizenProdRun(JdbcClient db, TransactionTemplate tx,
            @Value("${app.agents.ai-citizen.prod-run.enabled:false}") boolean enabled,
            @Value("${app.agents.ai-citizen.prod-run.player-id:}") String playerId,
            @Value("${app.agents.ai-citizen.prod-run.run-id:}") String runId,
            @Value("${app.agents.ai-citizen.prod-run.expires-at:}") String expiresAt,
            @Value("${app.agents.ai-citizen.prod-run.stage:fishing}") String stage,
            @Value("${app.agents.ai-citizen.prod-run.after-run-id:}") String afterRunId,
            @Value("${app.agents.ai-citizen.prod-run.property-id:}") String propertyId,
            @Value("${app.agents.ai-citizen.prod-run.max-spend:}") String maxSpend) {
        this.db = db;
        this.tx = tx;
        this.enabled = enabled;
        this.playerId = uuid(playerId);
        this.runId = runId(runId);
        this.expiresAt = instant(expiresAt);
        String s = stage == null ? "" : stage.trim().toLowerCase(java.util.Locale.ROOT);
        this.stage = STAGES.contains(s) ? s : null; // 모르는 단계 = 설정 오류 (조용히 낚시로 바꾸지 않음)
        this.afterRunId = runId(afterRunId);
        this.propertyId = uuid(propertyId);
        this.maxSpend = positive(maxSpend);
    }

    void clock(Clock clock) {
        this.clock = clock;
    }

    /** A separate opt-in activity contract; the HOME_OWNER contract keeps its completion guard. */
    @Value("${app.agents.ai-citizen.prod-run.purpose:home}")
    void purpose(String value) {
        purpose = value != null && Set.of("home", "activity-trial").contains(value) ? value : null;
    }

    private boolean activityTrial() {
        return "activity-trial".equals(purpose);
    }

    /** 시험용: 단계 설정 (운영은 설정 값으로만) */
    void configure(String stage, String afterRunId, String propertyId, Long maxSpend) {
        this.stage = stage;
        this.afterRunId = runId(afterRunId);
        this.propertyId = uuid(propertyId);
        this.maxSpend = maxSpend;
    }

    private static String runId(String s) {
        return s == null || !RUN_ID.matcher(s.trim()).matches() ? null : s.trim();
    }

    private static UUID uuid(String s) {
        try {
            return s == null || s.isBlank() ? null : UUID.fromString(s.trim());
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    private static Long positive(String s) {
        try {
            long v = Long.parseLong(String.valueOf(s).trim());
            return v > 0 ? v : null;
        } catch (NumberFormatException e) {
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

    String stage() {
        return stage;
    }

    /** 허가 범위 확인 (한도는 {@link #claim} 이 DB 와 같이 본다) */
    void check(UUID player, String action, Map<String, Object> args, String requestedRunId) {
        check(player, action, args, requestedRunId, "home");
    }

    void check(UUID player, String action, Map<String, Object> args, String requestedRunId, String requestedPurpose) {
        if (!enabled)
            throw new ApiProblem(400, "SHADOW_EXECUTION_FORBIDDEN", "운영 1회 ACTIVE 허가가 꺼져 있습니다.");
        if (playerId == null || runId == null || expiresAt == null || stage == null || purpose == null)
            throw new ApiProblem(400, "PROD_RUN_MISCONFIGURED", "운영 1회 허가 설정(계정 · 실행 ID · 만료 · 단계)이 비었거나 틀렸습니다.");
        if (!playerId.equals(player))
            throw new ApiProblem(403, "ACTIVE_NOT_TARGET", "운영 1회 허가 대상 계정이 아닙니다.");
        if (!runId.equals(requestedRunId))
            throw new ApiProblem(403, "PROD_RUN_MISMATCH", "허가한 실행 ID 가 아닙니다.");
        Instant now = clock.instant();
        if (!now.isBefore(expiresAt))
            throw new ApiProblem(409, "PROD_RUN_EXPIRED", "운영 1회 허가 시간이 지났습니다.");
        if (expiresAt.isAfter(now.plus(MAX_WINDOW)))
            throw new ApiProblem(400, "PROD_RUN_WINDOW_TOO_LONG", "운영 1회 허가는 30분 안에 끝나야 합니다.");
        if (activityTrial() && (!"fishing".equals(stage) || expiresAt.isAfter(now.plus(Duration.ofMinutes(20)))))
            throw new ApiProblem(400, "PROD_RUN_MISCONFIGURED", "활동 검증은 20분 안의 무료 낚시 한 세션만 허용합니다.");
        Object activity = args == null ? null : args.get("activity");
        switch (stage) {
            case "fishing" -> {
                if (!"WORK".equals(action) || !ACTIVITY.equals(activity))
                    throw new ApiProblem(400, "ACTIVE_ACTION_NOT_ALLOWED", "운영 낚시 허가는 낚시(WORK fishing) 한 가지만 실행합니다.");
            }
            case "sell" -> {
                if (!"WORK".equals(action) || !"sell".equals(activity))
                    throw new ApiProblem(400, "ACTIVE_ACTION_NOT_ALLOWED", "운영 판매 허가는 물고기 판매(WORK sell) 한 가지만 실행합니다.");
                if (afterRunId == null || afterRunId.equals(runId))
                    throw new ApiProblem(400, "PROD_RUN_MISCONFIGURED", "판매 허가에는 앞선 낚시 실행 ID 가 필요합니다.");
                if (sessionFish(player).isEmpty())
                    throw new ApiProblem(409, "PROD_RUN_NO_SESSION_FISH", "이번 낚시에서 잡아 지금 가진 물고기가 없습니다.");
            }
            case "buy" -> {
                if (!"BUY_PROPERTY".equals(action))
                    throw new ApiProblem(400, "ACTIVE_ACTION_NOT_ALLOWED", "운영 구매 허가는 승인 주택 구매 한 가지만 실행합니다.");
                if (propertyId == null || maxSpend == null)
                    throw new ApiProblem(400, "PROD_RUN_MISCONFIGURED", "구매 허가에는 승인 주택과 최대 지출이 필요합니다.");
                Object id = args == null ? null : args.get("propertyId");
                if (!propertyId.toString().equals(String.valueOf(id)))
                    throw new ApiProblem(400, "ACTIVE_PROPERTY_NOT_ALLOWED", "승인한 주택이 아닙니다.");
                Map<String, Object> p = property(player);
                if (p == null || !Boolean.TRUE.equals(p.get("residential")))
                    throw new ApiProblem(400, "ACTIVE_ACTION_NOT_ALLOWED", "주거용 집만 삽니다.");
                if (!"AVAILABLE".equals(p.get("status")) || !"NONE".equals(p.get("owner")))
                    throw new ApiProblem(409, "PROPERTY_UNAVAILABLE", "승인 주택이 판매 중이 아닙니다.");
                if (((Number) p.get("price")).longValue() > maxSpend)
                    throw new ApiProblem(409, "PROD_RUN_SPEND_LIMIT", "승인 주택의 지금 가격이 승인한 최대 지출을 넘습니다.");
            }
            default -> throw new ApiProblem(400, "PROD_RUN_MISCONFIGURED", "알 수 없는 단계입니다.");
        }
        if (!purpose.equals(requestedPurpose))
            throw new ApiProblem(403, "PROD_RUN_PURPOSE_MISMATCH", "실행기와 서버의 운영 검증 목적이 다릅니다.");
    }

    /**
     * 판매 단계: 앞선 낚시 실행 ID 의 낚시 행동(그 판단에 붙은 fishing 행동 기록) 시간 안에 잡혀 지금도 OWNED 인 물고기 (잡은 순).
     * 그 낚시 실행이 같은 계정 · 낚시 단계 · 판단 확보가 아니면 빈 목록.
     */
    List<UUID> sessionFish(UUID player) {
        if (afterRunId == null) return List.of();
        return db.sql("""
                SELECT f.id FROM agent_ai_prod_runs pr
                JOIN agent_action_runs a ON a.decision_id = pr.decision_id AND a.player_id = pr.player_id AND a.activity = 'fishing'
                     AND a.finished_at IS NOT NULL
                JOIN sea_fish_catches f ON f.player_id = pr.player_id AND f.status = 'OWNED'
                     AND f.caught_at >= coalesce(a.started_at, a.selected_at) AND f.caught_at <= a.finished_at
                WHERE pr.run_id = ? AND pr.player_id = ? AND pr.stage = 'fishing' AND pr.decision_id IS NOT NULL
                ORDER BY f.caught_at, f.id LIMIT ?
                """).params(afterRunId, player, MAX_FISH).query(UUID.class).list();
    }

    /** 승인 주택의 지금 사실 (가격 · 판매 상태 · 주인 · 주거용) */
    Map<String, Object> property(UUID player) {
        if (propertyId == null) return null;
        Map<String, Object> m = db.sql("SELECT property_class, sale_status, base_price, name FROM property_parcels WHERE id=?").param(propertyId)
                .query((rs, i) -> {
                    Map<String, Object> r = new LinkedHashMap<>();
                    r.put("propertyId", propertyId.toString());
                    r.put("name", rs.getString(4));
                    r.put("propertyClass", rs.getString(1));
                    r.put("residential", RESIDENTIAL.contains(rs.getString(1)));
                    r.put("saleStatus", rs.getString(2));
                    r.put("price", rs.getLong(3));
                    return r;
                }).optional().orElse(null);
        if (m == null) return null;
        UUID owner = db.sql("""
                SELECT oa.owner_player_id FROM property_instances pi JOIN owned_assets oa ON oa.id=pi.owned_asset_id
                WHERE pi.parcel_id=? AND pi.released_at IS NULL
                """).param(propertyId).query(UUID.class).optional().orElse(null);
        m.put("owner", owner == null ? "NONE" : owner.equals(player) ? "MINE" : "OTHER");
        // 실제 상태 (소유 반영). 판매 상태 칸만 보고 팔린 집을 판매 중으로 보지 않는다 (문제 B)
        m.put("status", AgentParcelStatus.of((String) m.get("saleStatus"), owner, player));
        return m;
    }

    /**
     * 실행 ID 를 확보하고 판단 기록을 남긴다 (한 트랜잭션). 이미 확보된 실행 ID 면 409 ACTIVE_LIMIT_REACHED.
     * 구매 단계만: 앞 판단이 실행 전에 멈췄으면(그 판단의 ai_buy_home 행동 기록 없음) attempts &lt; 2 일 때 한 번 더 받는다.
     * @param residentialHomes 사는 집 수 (있으면 409 ACTIVE_GOAL_DONE)
     * @param insert 판단 기록 INSERT (id 반환)
     */
    long claim(UUID player, String action, Map<String, Object> args, String requestedRunId, long residentialHomes, LongSupplier insert) {
        return claim(player, action, args, requestedRunId, "home", residentialHomes, insert);
    }

    long claim(UUID player, String action, Map<String, Object> args, String requestedRunId, String requestedPurpose, long residentialHomes, LongSupplier insert) {
        check(player, action, args, requestedRunId, requestedPurpose);
        if (!activityTrial() && residentialHomes > 0)
            throw new ApiProblem(409, "ACTIVE_GOAL_DONE", "이미 사는 집이 있습니다 (집 마련 목표 완료).");
        String allowed = allowedJson(player, residentialHomes);
        String activity = switch (stage) { case "sell" -> "sell"; case "buy" -> "buy_home"; default -> ACTIVITY; };
        Long id = tx.execute(status -> {
            int got = db.sql("""
                    INSERT INTO agent_ai_prod_runs(run_id, player_id, activity, expires_at, stage, allowed) VALUES (?,?,?,?,?,CAST(? AS jsonb))
                    ON CONFLICT (run_id) DO NOTHING
                    """).params(runId, player, activity, Timestamp.from(expiresAt), stage, allowed).update();
            if (got == 0) {
                if (!"buy".equals(stage)) return null;
                // 구매: 같은 계정 · 같은 단계 · 앞 판단이 실행되지 않았을 때만 한 번 더 (UPDATE 행 잠금으로 동시 요청 하나만)
                int again = db.sql("""
                        UPDATE agent_ai_prod_runs pr SET attempts = pr.attempts + 1, allowed = CAST(? AS jsonb)
                        WHERE pr.run_id = ? AND pr.player_id = ? AND pr.stage = 'buy' AND pr.attempts < ?
                          AND NOT EXISTS (SELECT 1 FROM agent_action_runs a WHERE a.player_id = pr.player_id AND a.decision_id = pr.decision_id
                                          AND a.activity = 'ai_buy_home')
                        """).params(allowed, runId, player, MAX_BUY_ATTEMPTS).update();
                if (again == 0) return null;
            }
            long decisionId = insert.getAsLong();
            db.sql("UPDATE agent_ai_prod_runs SET decision_id=? WHERE run_id=?").params(decisionId, runId).update();
            return decisionId;
        });
        if (id == null)
            throw new ApiProblem(409, "ACTIVE_LIMIT_REACHED", "이 실행 ID 의 운영 1회 실행을 이미 썼습니다.");
        return id;
    }

    /** 확보 순간 서버가 정한 허용 범위 (JSON 글, 값은 서버 조회로만 — id 는 UUID · 숫자뿐이라 따옴표 탈출이 필요 없다) */
    private String allowedJson(UUID player, long residentialHomes) {
        if (activityTrial()) {
            return "{\"purpose\":\"activity-trial\",\"maxActions\":1,\"maxSpend\":0,\"residentialHomesAtClaim\":" + residentialHomes + "}";
        }
        return switch (stage) {
            case "sell" -> "{\"afterRunId\":\"" + afterRunId + "\",\"fishIds\":["
                    + String.join(",", sessionFish(player).stream().map(f -> "\"" + f + "\"").toList()) + "]}";
            case "buy" -> {
                Map<String, Object> p = property(player);
                yield "{\"propertyId\":\"" + propertyId + "\",\"price\":" + (p == null ? "null" : p.get("price")) + ",\"maxSpend\":" + maxSpend + "}";
            }
            default -> null;
        };
    }

    /**
     * precheck 의 판매 확인: 이 실행 ID 로 확보한 판매 판단의 허용 물고기 안이고 지금도 가진 것만 READY. 아니면 코드.
     * @return null = 통과
     */
    String sellCheck(UUID player, List<String> fishIds) {
        if (!enabled || !"sell".equals(stage) || runId == null || !player.equals(playerId)) return "PROD_RUN_NOT_SELL";
        if (fishIds == null || fishIds.isEmpty() || fishIds.size() > MAX_FISH) return "PROD_RUN_FISH_NOT_ALLOWED";
        List<String> allowed = db.sql("""
                SELECT jsonb_array_elements_text(allowed->'fishIds') FROM agent_ai_prod_runs
                WHERE run_id=? AND player_id=? AND stage='sell' AND decision_id IS NOT NULL
                """).params(runId, player).query(String.class).list();
        if (allowed.isEmpty() || !allowed.containsAll(fishIds)) return "PROD_RUN_FISH_NOT_ALLOWED";
        UUID[] ids;
        try {
            ids = fishIds.stream().map(UUID::fromString).toArray(UUID[]::new);
        } catch (IllegalArgumentException e) {
            return "PROD_RUN_FISH_NOT_ALLOWED";
        }
        long owned = db.sql("SELECT count(*) FROM sea_fish_catches WHERE player_id=? AND status='OWNED' AND id = ANY(?)")
                .params(player, ids).query(Long.class).single();
        return owned == ids.length ? null : "FISH_NOT_OWNED";
    }

    /**
     * precheck 의 구매 확인: 구매 단계가 켜져 있고 이 계정이면 승인 주택 · 최대 지출을 본다.
     * @return null = 통과 (또는 구매 단계가 아님 — 기존 precheck 그대로)
     */
    String buyCheck(UUID player, UUID parcelId, long price) {
        if (!enabled || !"buy".equals(stage) || !player.equals(playerId)) return null;
        if (propertyId == null || maxSpend == null) return "PROD_RUN_MISCONFIGURED";
        if (!propertyId.equals(parcelId)) return "ACTIVE_PROPERTY_NOT_ALLOWED";
        if (price > maxSpend) return "PROD_RUN_SPEND_LIMIT";
        return null;
    }

    /** 실행기 · 타임라인용 (비밀 없음). 대상 계정이 아니면 enabled=false 만 */
    Map<String, Object> statusFor(UUID player) {
        Map<String, Object> out = new LinkedHashMap<>();
        boolean mine = enabled && playerId != null && playerId.equals(player);
        out.put("enabled", mine);
        if (!mine) return out;
        out.put("stage", stage);
        out.put("purpose", purpose);
        if (activityTrial()) out.put("maxSpend", 0);
        out.put("runId", runId);
        out.put("expiresAt", expiresAt == null ? null : expiresAt.toString());
        Map<String, Object> row = runId == null ? null : db.sql("SELECT attempts, decision_id FROM agent_ai_prod_runs WHERE run_id=?").param(runId)
                .query((rs, i) -> {
                    Map<String, Object> r = new LinkedHashMap<>();
                    r.put("attempts", rs.getInt(1));
                    long d = rs.getLong(2);
                    r.put("decisionId", rs.wasNull() ? null : d);
                    return r;
                }).optional().orElse(null);
        out.put("used", row != null);
        out.put("attempts", row == null ? 0 : row.get("attempts"));
        if ("sell".equals(stage)) {
            out.put("afterRunId", afterRunId);
            out.put("fishIds", sessionFish(player).stream().map(UUID::toString).toList());
        }
        if ("buy".equals(stage)) {
            out.put("property", property(player));
            out.put("maxSpend", maxSpend);
        }
        return out;
    }

    /** 타임라인 · 확인용 (비밀 없음) */
    Map<String, Object> status() {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("enabled", enabled);
        out.put("playerId", playerId == null ? null : playerId.toString());
        out.put("runId", runId);
        out.put("stage", stage);
        out.put("purpose", purpose);
        out.put("expiresAt", expiresAt == null ? null : expiresAt.toString());
        out.put("used", runId != null && db.sql("SELECT count(*) FROM agent_ai_prod_runs WHERE run_id=?").param(runId).query(Long.class).single() > 0);
        return out;
    }
}

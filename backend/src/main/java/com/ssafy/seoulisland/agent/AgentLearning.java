package com.ssafy.seoulisland.agent;

import java.sql.Timestamp;
import java.time.Clock;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 제한된 경험 학습 (로드맵 9단계, docs/designs/agent-learning.md).
 *
 * <p>허용: 활동별 성공률 · 걸리는 시간 · 비용 · 수익 추정, 기술별 전략 선택 값, 취향 · 관심, 상대별 대화 선호.
 * 금지: 안전 한도 · 경제 규칙 · 인증 · 권한 · 자기 코드 · 장기 프롬프트 — 이런 키는 이름공간 자체가 없어 받지 않는다.
 *
 * <p>값은 이동 평균으로만 바뀐다 (한 번 관찰이 바꿀 수 있는 폭은 학습률 0.05~0.3 × 차이). 이름공간마다 값 범위를 잘라 둔다.
 */
@Service
public class AgentLearning {

    /** 이름공간 → [최솟값, 최댓값] */
    static final Map<String, double[]> RANGES = Map.of(
            "success", new double[] { 0, 1 },
            "duration_ms", new double[] { 0, 6 * 60 * 60_000 },
            "income", new double[] { -100_000, 100_000 },
            "cost", new double[] { 0, 1_000_000 },
            "strategy", new double[] { 0, 100_000 },
            "interest", new double[] { -1, 1 },
            "partner", new double[] { -1, 1 });
    static final Pattern KEY = Pattern.compile("(success|duration_ms|income|cost|strategy|interest|partner)\\.([a-z0-9_.:-]{1,60})");
    /** 이름 아무 곳에나 있으면 거절: 학습으로 바꾸면 안 되는 것 */
    static final List<String> FORBIDDEN = List.of("limit", "cap", "budget", "economy", "price", "reward", "auth", "role", "admin",
            "permission", "password", "prompt", "system", "code", "safety", "rule");
    static final double MIN_RATE = 0.05, MAX_RATE = 0.3;
    static final int MAX_BATCH = 30;

    private final JdbcClient db;
    private final AgentAccounts accounts;
    private Clock clock = Clock.systemUTC();

    public AgentLearning(JdbcClient db, AgentAccounts accounts) {
        this.db = db;
        this.accounts = accounts;
    }

    void clock(Clock clock) {
        this.clock = clock;
    }

    public record Observation(String key, Double value, Double weight, String partnerName) {
    }

    public record Observations(List<Observation> observations) {
    }

    /** 키 검사 → 이름공간. 금지 낱말 · 모르는 이름공간이면 400 */
    static String namespace(String key) {
        if (key == null) throw new ApiProblem(400, "INVALID_LEARNING_KEY", "키가 비어 있습니다.");
        String lower = key.toLowerCase(Locale.ROOT);
        for (String bad : FORBIDDEN) {
            if (lower.contains(bad)) throw new ApiProblem(400, "FORBIDDEN_LEARNING_KEY", "학습으로 바꿀 수 없는 항목입니다: " + bad);
        }
        Matcher m = KEY.matcher(key);
        if (!m.matches()) throw new ApiProblem(400, "INVALID_LEARNING_KEY", "허용된 학습 항목이 아닙니다.");
        return m.group(1);
    }

    /** 이동 평균 한 걸음 + 범위 자르기 */
    static double step(double old, double observed, double rate, double[] range) {
        double r = Math.max(MIN_RATE, Math.min(MAX_RATE, rate));
        double clipped = Math.max(range[0], Math.min(range[1], observed));
        return Math.max(range[0], Math.min(range[1], old + r * (clipped - old)));
    }

    @Transactional
    public Map<String, Object> observe(UUID playerId, Observations req) {
        requireAgent(playerId);
        if (req == null || req.observations() == null || req.observations().isEmpty() || req.observations().size() > MAX_BATCH)
            throw new ApiProblem(400, "INVALID_OBSERVATIONS", "관찰은 1~30개입니다.");
        int applied = 0;
        Timestamp now = Timestamp.from(clock.instant());
        for (Observation o : req.observations()) {
            String key = o == null ? null : o.key();
            if (o != null && "partner.name".equals(key)) key = partnerKey(o.partnerName());
            String ns = namespace(key);
            if (o.value() == null || o.value().isNaN() || o.value().isInfinite())
                throw new ApiProblem(400, "INVALID_OBSERVATIONS", "값은 숫자입니다.");
            double[] range = RANGES.get(ns);
            double rate = o.weight() == null ? 0.2 : o.weight();
            Double old = db.sql("SELECT value FROM agent_learned_params WHERE player_id=? AND param_key=? FOR UPDATE").params(playerId, key)
                    .query(Double.class).optional().orElse(null);
            double next = old == null ? Math.max(range[0], Math.min(range[1], o.value())) : step(old, o.value(), rate, range);
            db.sql("""
                    INSERT INTO agent_learned_params(player_id,param_key,value,samples,updated_at) VALUES (?,?,?,1,?)
                    ON CONFLICT (player_id,param_key) DO UPDATE SET value=EXCLUDED.value, samples=agent_learned_params.samples+1,
                      updated_at=EXCLUDED.updated_at
                    """).params(playerId, key, next, now).update();
            applied++;
        }
        return Map.of("applied", applied);
    }

    private String partnerKey(String nickname) {
        if (nickname == null || nickname.isBlank()) throw new ApiProblem(400, "INVALID_LEARNING_KEY", "상대 이름이 필요합니다.");
        UUID id = db.sql("SELECT id FROM players WHERE nickname=? LIMIT 1").param(nickname.strip()).query(UUID.class).optional()
                .orElseThrow(() -> new ApiProblem(404, "NOT_FOUND", "상대를 찾지 못했습니다."));
        return "partner." + id;
    }

    public Map<String, Object> params(UUID playerId) {
        if (!accounts.isAgent(playerId)) throw new ApiProblem(404, "NOT_FOUND", "에이전트가 아닙니다.");
        Map<String, Object> out = new LinkedHashMap<>();
        db.sql("""
                SELECT l.param_key, l.value, l.samples, p.nickname FROM agent_learned_params l
                LEFT JOIN players p ON l.param_key LIKE 'partner.%' AND p.id::text = substring(l.param_key FROM 9)
                WHERE l.player_id=? ORDER BY l.param_key
                """).param(playerId).query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("value", AgentEvaluation.round(rs.getDouble(2)));
            m.put("samples", rs.getInt(3));
            if (rs.getString(4) != null) m.put("nickname", rs.getString(4));
            out.put(rs.getString(1), m);
            return 1;
        }).list();
        return Map.of("params", out);
    }

    public Map<String, Object> myParams(UUID playerId) {
        requireAgent(playerId);
        return params(playerId);
    }

    /** 관리자: 잘못 배운 값을 지운다 (이름공간 하나 또는 전부) */
    public Map<String, Object> reset(UUID playerId, String namespace) {
        if (!accounts.isAgent(playerId)) throw new ApiProblem(404, "NOT_FOUND", "에이전트가 아닙니다.");
        if (namespace != null && !RANGES.containsKey(namespace)) throw new ApiProblem(400, "INVALID_NAMESPACE", "모르는 학습 항목입니다.");
        int n = namespace == null
                ? db.sql("DELETE FROM agent_learned_params WHERE player_id=?").param(playerId).update()
                : db.sql("DELETE FROM agent_learned_params WHERE player_id=? AND param_key LIKE ?").params(playerId, namespace + ".%").update();
        return Map.of("deleted", n);
    }

    private void requireAgent(UUID playerId) {
        if (!accounts.isAgent(playerId)) throw new ApiProblem(403, "NOT_AN_AGENT", "에이전트 계정만 쓸 수 있습니다.");
    }
}

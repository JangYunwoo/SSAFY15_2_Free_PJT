package com.ssafy.seoulisland.agent;

import java.sql.Date;
import java.time.Clock;
import java.time.DayOfWeek;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.TemporalAdjusters;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import tools.jackson.databind.json.JsonMapper;

/**
 * 사람 집단 행동 패턴을 에이전트가 쓰는 모양으로 (로드맵 15단계, docs/designs/agent-population.md).
 *
 * <ul>
 *   <li>주마다 한 번 익명 집계(20명 이상)를 지난주 값과 7:3 으로 섞어 저장한다 — 매일 흔들리지 않게 천천히</li>
 *   <li>실행기는 시간대 · 활동 비율 · 전환 확률을 보조 신호로만 쓴다 (목표 · 서버 규칙보다 앞서지 않음)</li>
 *   <li>관리자: 사람 집단과 에이전트 활동 분포 비교 · 7일 콘텐츠 다양성 · 실제 유저와 지나치게 같은 프로필 경고</li>
 * </ul>
 */
@Service
public class AgentPopulation {

    static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");
    static final double KEEP = 0.7; // 지난주 값을 이만큼 남긴다
    static final int WINDOW_DAYS = 28;

    private final JdbcClient db;
    private final HumanBehaviorAnalysis analysis;
    private final AgentAccounts accounts;
    private final JsonMapper json;
    private Clock clock = Clock.systemUTC();

    public AgentPopulation(JdbcClient db, HumanBehaviorAnalysis analysis, AgentAccounts accounts, JsonMapper json) {
        this.db = db;
        this.analysis = analysis;
        this.accounts = accounts;
        this.json = json;
    }

    void clock(Clock clock) {
        this.clock = clock;
    }

    LocalDate weekStart() {
        return clock.instant().atZone(SEOUL).toLocalDate().with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
    }

    @Scheduled(initialDelay = 1_200_000, fixedDelay = 21_600_000)
    public void scheduled() {
        try {
            refresh(false);
        } catch (RuntimeException ignored) {
            // 다음 주기에 다시 (게임과 무관)
        }
    }

    /** 이번 주 패턴 만들기 (이미 있으면 force 일 때만 다시) */
    @SuppressWarnings("unchecked")
    public Map<String, Object> refresh(boolean force) {
        LocalDate week = weekStart();
        boolean exists = db.sql("SELECT EXISTS(SELECT 1 FROM agent_population_patterns WHERE week_start=?)").param(Date.valueOf(week))
                .query(Boolean.class).single();
        if (exists && !force) return Map.of("stored", false, "reason", "이번 주 패턴이 이미 있음", "weekStart", week.toString());
        HumanBehaviorAnalysis.Population now = analysis.populationPatterns(WINDOW_DAYS);
        Map<String, Object> cur = now.patterns();
        if (!Boolean.TRUE.equals(cur.get("usable"))) return Map.of("stored", false, "reason", String.valueOf(cur.get("reason")));
        Map<String, Object> prev = db.sql("SELECT patterns::text FROM agent_population_patterns WHERE week_start < ? ORDER BY week_start DESC LIMIT 1")
                .param(Date.valueOf(week)).query(String.class).optional().map(t -> (Map<String, Object>) json.readValue(t, Map.class)).orElse(null);
        Map<String, Object> blended = prev == null ? cur : blend(prev, cur);
        int users = ((Number) cur.get("eligibleUsers")).intValue();
        db.sql("""
                INSERT INTO agent_population_patterns(week_start, patterns, eligible_users, updated_at) VALUES (?, CAST(? AS jsonb), ?, ?)
                ON CONFLICT (week_start) DO UPDATE SET patterns=EXCLUDED.patterns, eligible_users=EXCLUDED.eligible_users, updated_at=EXCLUDED.updated_at
                """).params(Date.valueOf(week), json.writeValueAsString(blended), users, java.sql.Timestamp.from(clock.instant())).update();
        return Map.of("stored", true, "weekStart", week.toString(), "eligibleUsers", users, "blendedWithPrevious", prev != null);
    }

    /** 숫자는 지난주 70% + 이번 주 30%, 새로 생긴 칸은 이번 주 값 */
    @SuppressWarnings("unchecked")
    static Map<String, Object> blend(Map<String, Object> prev, Map<String, Object> cur) {
        Map<String, Object> out = new LinkedHashMap<>();
        for (Map.Entry<String, Object> e : cur.entrySet()) out.put(e.getKey(), mix(prev.get(e.getKey()), e.getValue()));
        return out;
    }

    @SuppressWarnings("unchecked")
    static Object mix(Object old, Object now) {
        if (now instanceof Number n && old instanceof Number o)
            return Math.round((o.doubleValue() * KEEP + n.doubleValue() * (1 - KEEP)) * 10000) / 10000.0;
        if (now instanceof Map<?, ?> nm && old instanceof Map<?, ?> om) {
            Map<String, Object> out = new LinkedHashMap<>();
            for (Map.Entry<?, ?> e : nm.entrySet()) out.put(String.valueOf(e.getKey()), mix(((Map<String, Object>) om).get(String.valueOf(e.getKey())), e.getValue()));
            return out;
        }
        if (now instanceof List<?> nl && old instanceof List<?> ol && nl.size() == ol.size()) {
            List<Object> out = new ArrayList<>();
            for (int i = 0; i < nl.size(); i++) out.add(mix(ol.get(i), nl.get(i)));
            return out;
        }
        return now;
    }

    /** 지금 쓰는 패턴 (없으면 usable=false — 실행기는 개인 성향만으로 산다) */
    @SuppressWarnings("unchecked")
    public Map<String, Object> current() {
        return db.sql("SELECT week_start, patterns::text, eligible_users FROM agent_population_patterns ORDER BY week_start DESC LIMIT 1")
                .query((rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>((Map<String, Object>) json.readValue(rs.getString(2), Map.class));
                    m.put("usable", true);
                    m.put("weekStart", rs.getDate(1).toLocalDate().toString());
                    m.put("eligibleUsers", rs.getInt(3));
                    return m;
                }).optional().orElse(Map.of("usable", false, "reason", "아직 사람 집단 패턴이 없음 (20명 이상 · 주 1회)"));
    }

    public Map<String, Object> forAgent(UUID playerId) {
        if (!accounts.isAgent(playerId)) throw new com.ssafy.seoulisland.mvp.ApiProblem(403, "NOT_AN_AGENT", "에이전트 계정만 쓸 수 있습니다.");
        return current();
    }

    // ---------- 관리자 ----------

    /** 에이전트 최근 7일 활동 비율 (에이전트마다 합 1, 평균) */
    Map<String, Double> agentMix(Instant since) {
        Map<String, Double> mix = new LinkedHashMap<>();
        HumanBehaviorAnalysis.ACTIVITIES.forEach(a -> mix.put(a, 0.0));
        Map<UUID, Map<String, Long>> per = new LinkedHashMap<>();
        db.sql("SELECT player_id, activity, count(*) FROM agent_action_runs WHERE selected_at >= ? AND status='DONE' GROUP BY player_id, activity")
                .param(java.sql.Timestamp.from(since)).query((rs, i) -> per.computeIfAbsent(rs.getObject(1, UUID.class), k -> new LinkedHashMap<>())
                        .merge(activityOf(rs.getString(2)), rs.getLong(3), Long::sum)).list();
        for (Map<String, Long> row : per.values()) {
            long total = row.entrySet().stream().filter(e -> mix.containsKey(e.getKey())).mapToLong(Map.Entry::getValue).sum();
            if (total == 0) continue;
            row.forEach((k, v) -> { if (mix.containsKey(k)) mix.merge(k, (double) v / total / per.size(), Double::sum); });
        }
        mix.replaceAll((k, v) -> Math.round(v * 10000) / 10000.0);
        return mix;
    }

    static String activityOf(String activity) {
        if (activity == null) return "other";
        return switch (activity) {
            case "fishing", "sell" -> "fishing";
            case "farming", "farm" -> "farming";
            case "minigame", "together" -> "minigame";
            case "chat" -> "chat";
            case "explore", "place" -> "explore";
            case "story", "quest" -> "story";
            case "casino" -> "casino";
            case "buy_style", "decorate_home", "shopping" -> "shopping";
            default -> activity.startsWith("place:") ? "explore" : "other";
        };
    }

    /** 총변동거리 (0 같음 ~ 1 완전히 다름) */
    static double distance(Map<String, ?> a, Map<String, ?> b) {
        double d = 0;
        for (String k : HumanBehaviorAnalysis.ACTIVITIES)
            d += Math.abs(num(a.get(k)) - num(b.get(k)));
        return Math.round(d / 2 * 1000) / 1000.0;
    }

    static double num(Object o) {
        return o instanceof Number n ? n.doubleValue() : 0;
    }

    /**
     * 실제 유저 한 명과 지나치게 같은 에이전트: 에이전트 7일 행동 벡터가 어떤 사람 벡터와 거의 같고(거리 0.03 미만),
     * 그 사람이 집단 평균과는 꽤 다를 때(0.15 이상 — 흔한 패턴이 아니라 그 사람만의 패턴) 경고. 사람은 몇 명인지만 알린다
     */
    static long tooSimilar(double[] agent, List<double[]> humans) {
        if (humans.isEmpty()) return 0;
        double[] mean = new double[agent.length];
        for (double[] h : humans) for (int i = 0; i < mean.length && i < h.length; i++) mean[i] += h[i] / humans.size();
        return humans.stream().filter(h -> l1(h, agent) / 2 < 0.03 && l1(h, mean) / 2 >= 0.15).count();
    }

    static double l1(double[] a, double[] b) {
        double d = 0;
        for (int i = 0; i < Math.min(a.length, b.length); i++) d += Math.abs(a[i] - b[i]);
        return d;
    }

    public Map<String, Object> admin() {
        Instant now = clock.instant();
        Instant since = now.minus(Duration.ofDays(7));
        Map<String, Object> out = new LinkedHashMap<>();
        Map<String, Object> pop = current();
        out.put("population", pop);
        Map<String, Double> agents = agentMix(since);
        out.put("agentMix", agents);
        Object humanMix = pop.get("activityMix");
        out.put("distance", humanMix instanceof Map<?, ?> hm ? distance(agents, castMap(hm)) : null);
        HumanBehaviorAnalysis.Population live = analysis.populationPatterns(WINDOW_DAYS);
        List<Map<String, Object>> rows = new ArrayList<>();
        for (Map<String, Object> a : accounts.players()) {
            UUID id = (UUID) a.get("playerId");
            Map<String, Long> counts = new LinkedHashMap<>();
            db.sql("SELECT activity, count(*) FROM agent_action_runs WHERE player_id=? AND selected_at >= ? AND status='DONE' GROUP BY activity")
                    .params(id, java.sql.Timestamp.from(since)).query((rs, i) -> counts.merge(activityOf(rs.getString(1)), rs.getLong(2), Long::sum)).list();
            long total = counts.entrySet().stream().filter(e -> HumanBehaviorAnalysis.ACTIVITIES.contains(e.getKey())).mapToLong(Map.Entry::getValue).sum();
            double[] vec = new double[HumanBehaviorAnalysis.ACTIVITIES.size()]; // 활동 비율만 비교 (세션 길이는 에이전트에 없음)
            for (int i = 0; i < HumanBehaviorAnalysis.ACTIVITIES.size(); i++) vec[i] = total == 0 ? 0 : (double) counts.getOrDefault(HumanBehaviorAnalysis.ACTIVITIES.get(i), 0L) / total;
            Map<String, Object> r = new LinkedHashMap<>();
            r.put("playerId", id);
            r.put("nickname", a.get("nickname"));
            r.put("diversity7d", counts.keySet().stream().filter(HumanBehaviorAnalysis.ACTIVITIES::contains).count());
            r.put("topShare", total == 0 ? 0 : Math.round(counts.values().stream().mapToLong(Long::longValue).max().orElse(0) * 100.0 / total));
            long similar = total >= 20 && Boolean.TRUE.equals(live.patterns().get("usable")) ? tooSimilar(vec, live.vectors()) : 0;
            r.put("similarHumans", similar);
            rows.add(r);
        }
        out.put("agents", rows);
        return out;
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> castMap(Map<?, ?> m) {
        return (Map<String, Object>) m;
    }
}

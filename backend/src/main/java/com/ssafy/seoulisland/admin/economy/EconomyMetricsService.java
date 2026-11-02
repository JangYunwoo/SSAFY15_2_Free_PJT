package com.ssafy.seoulisland.admin.economy;

import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import com.ssafy.seoulisland.admin.economy.EconomyAnomalyRules.Rule;
import com.ssafy.seoulisland.admin.economy.EconomySnapshotService.Milestone;
import com.ssafy.seoulisland.economy.IncomeSource;

import tools.jackson.databind.json.JsonMapper;

/**
 * 관리자 경제 지표 읽기 (13번 8장). 모두 {@code economy_daily_snapshots} · {@code economy_anomalies} 만 읽는다 (원장을 화면마다 훑지 않음).
 * 스냅샷이 아직 없으면 {@code day: null} 과 빈 값.
 */
@Service
public class EconomyMetricsService {

    /** 플레이어끼리 옮겨 다니는 돈 (생성 · 소각이 아님, 차액 = 수수료 소각) */
    static final Set<String> TRANSFER = Set.of("MARKET_BUY", "MARKET_SELL", "DESIGN_LICENSE_BUY", "DESIGN_LICENSE_SELL");
    static final Set<String> CASINO = Set.of("CASINO_BET", "CASINO_PRIZE", "CASINO_CHIP_BUY", "CASINO_CHIP_SELL");
    static final Set<String> LOAN = Set.of("LOAN_DISBURSE", "LOAN_REPAY");

    private final JdbcClient db;
    private final JsonMapper json;

    public EconomyMetricsService(JdbcClient db, JsonMapper json) {
        this.db = db;
        this.json = json;
    }

    static String group(String reason) {
        if (TRANSFER.contains(reason)) return "TRANSFER";
        if (CASINO.contains(reason)) return "CASINO";
        if (LOAN.contains(reason)) return "LOAN";
        return "PLAY";
    }

    /** 스냅샷이 있는 가장 최근 게임 하루 */
    LocalDate latestDay() {
        return db.sql("SELECT MAX(day) FROM economy_daily_snapshots WHERE metric = 'computed'").query(LocalDate.class)
                .optional().orElse(null);
    }

    private Map<String, Double> metric(LocalDate day, String metric) {
        Map<String, Double> m = new LinkedHashMap<>();
        db.sql("SELECT dim, value FROM economy_daily_snapshots WHERE day = :d AND metric = :m ORDER BY dim")
                .param("d", day).param("m", metric)
                .query((rs, i) -> m.put(rs.getString(1), rs.getBigDecimal(2).doubleValue())).list();
        return m;
    }

    private static long l(Double v) {
        return v == null ? 0 : Math.round(v);
    }

    // ------------------------------------------------------------------ flows

    public Map<String, Object> flows(int days, String source) {
        LocalDate to = latestDay();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("days", days);
        out.put("source", source);
        if (to == null) {
            out.put("from", null);
            out.put("to", null);
            out.put("series", List.of());
            out.put("reasons", List.of());
            out.put("sources", List.of());
            return out;
        }
        LocalDate from = to.minusDays(days - 1L);
        // 7일 이동 비율을 첫날부터 채우려고 6일 더 읽는다
        Map<LocalDate, Map<String, Map<String, Long>>> byDay = new TreeMap<>();
        db.sql("""
                SELECT day, metric, dim, value FROM economy_daily_snapshots
                 WHERE day >= :f AND day <= :t AND metric IN ('flow_in', 'flow_out', 'income', 'platform_fee', 'computed')
                """).param("f", from.minusDays(6)).param("t", to).query((rs, i) -> {
                    LocalDate d = rs.getObject("day", LocalDate.class);
                    byDay.computeIfAbsent(d, k -> new LinkedHashMap<>())
                            .computeIfAbsent(rs.getString("metric"), k -> new TreeMap<>())
                            .put(rs.getString("dim"), rs.getBigDecimal("value").longValue());
                    return 0;
                }).list();

        List<Map<String, Object>> series = new ArrayList<>();
        Map<LocalDate, long[]> createdBurned = new TreeMap<>();
        Map<String, long[]> reasonTotals = new TreeMap<>();
        Map<String, Long> sourceTotals = new TreeMap<>();
        for (var e : byDay.entrySet()) {
            Map<String, Long> in = e.getValue().getOrDefault("flow_in", Map.of());
            Map<String, Long> outF = e.getValue().getOrDefault("flow_out", Map.of());
            long created = 0;
            long burned = 0;
            long transferNet = 0;
            long casinoNet = 0;
            Set<String> reasons = new java.util.TreeSet<>(in.keySet());
            reasons.addAll(outF.keySet());
            for (String r : reasons) {
                long i = in.getOrDefault(r, 0L);
                long o = outF.getOrDefault(r, 0L);
                if (TRANSFER.contains(r)) {
                    transferNet += i - o;
                } else {
                    created += i;
                    burned += o;
                }
                if (CASINO.contains(r)) {
                    casinoNet += i - o;
                }
            }
            long fee = Math.max(0, -transferNet);
            burned += fee;
            createdBurned.put(e.getKey(), new long[] {created, burned});
            if (e.getKey().isBefore(from)) {
                continue;
            }
            for (String r : reasons) {
                long[] t = reasonTotals.computeIfAbsent(r, k -> new long[2]);
                t[0] += in.getOrDefault(r, 0L);
                t[1] += outF.getOrDefault(r, 0L);
            }
            Map<String, Long> income = e.getValue().getOrDefault("income", Map.of());
            income.forEach((k, v) -> sourceTotals.merge(k, v, Long::sum));

            Map<String, Object> row = new LinkedHashMap<>();
            row.put("day", e.getKey().toString());
            row.put("created", created);
            row.put("burned", burned);
            row.put("net", created - burned);
            row.put("transferFee", fee);
            row.put("platformFee", e.getValue().getOrDefault("platform_fee", Map.of()).getOrDefault("", 0L));
            row.put("casinoNet", casinoNet);
            long c7 = 0;
            long b7 = 0;
            for (var cb : createdBurned.entrySet()) {
                if (!cb.getKey().isBefore(e.getKey().minusDays(6)) && !cb.getKey().isAfter(e.getKey())) {
                    c7 += cb.getValue()[0];
                    b7 += cb.getValue()[1];
                }
            }
            row.put("ratio7", b7 == 0 ? null : Math.round((double) c7 / b7 * 100) / 100.0);
            // 수입원 합계 (카지노는 수입 아님 → 빼고 따로)
            long incomeTotal = 0;
            for (IncomeSource s : IncomeSource.values()) {
                if (s.countsAsIncome) incomeTotal += income.getOrDefault(s.name(), 0L);
            }
            row.put("income", incomeTotal);
            if (source != null) {
                row.put("sourceIn", in.getOrDefault(source, 0L));
                row.put("sourceOut", outF.getOrDefault(source, 0L));
                row.put("sourcePaid", income.getOrDefault(source, 0L));
            }
            series.add(row);
        }

        List<Map<String, Object>> reasons = new ArrayList<>();
        reasonTotals.forEach((r, t) -> {
            if (source != null && !source.equals(r)) return;
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("reason", r);
            m.put("group", group(r));
            m.put("in", t[0]);
            m.put("out", t[1]);
            m.put("net", t[0] - t[1]);
            reasons.add(m);
        });
        List<Map<String, Object>> sources = new ArrayList<>();
        for (IncomeSource s : IncomeSource.values()) {
            if (source != null && !source.equals(s.name())) continue;
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("key", s.name());
            m.put("label", s.label);
            m.put("countsAsIncome", s.countsAsIncome);
            m.put("paid", sourceTotals.getOrDefault(s.name(), 0L));
            sources.add(m);
        }
        out.put("from", from.toString());
        out.put("to", to.toString());
        out.put("series", series);
        out.put("reasons", reasons);
        out.put("sources", sources);
        return out;
    }

    // ------------------------------------------------------------------ distribution

    public Map<String, Object> distribution() {
        LocalDate day = latestDay();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("day", day == null ? null : day.toString());
        if (day == null) {
            out.put("balance", Map.of());
            out.put("netWorth", Map.of());
            out.put("supply", List.of());
            return out;
        }
        out.put("balance", metric(day, "balance"));
        out.put("netWorth", metric(day, "networth"));
        List<Map<String, Object>> supply = new ArrayList<>();
        db.sql("""
                SELECT day, value FROM economy_daily_snapshots WHERE metric = 'balance' AND dim = 'total' AND day > :f AND day <= :t ORDER BY day
                """).param("f", day.minusDays(30)).param("t", day).query((rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("day", rs.getObject(1, LocalDate.class).toString());
                    m.put("total", rs.getBigDecimal(2).longValue());
                    return supply.add(m);
                }).list();
        out.put("supply", supply);
        return out;
    }

    // ------------------------------------------------------------------ purchase-times

    public Map<String, Object> purchaseTimes() {
        LocalDate day = latestDay();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("day", day == null ? null : day.toString());
        Map<String, Double> hours = day == null ? Map.of() : metric(day, "purchase_hours");
        Map<String, Double> days = day == null ? Map.of() : metric(day, "purchase_days");
        List<Map<String, Object>> rows = new ArrayList<>();
        for (Milestone ms : Milestone.values()) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("key", ms.name());
            m.put("label", ms.label);
            long count = l(hours.get(ms.name() + ":count"));
            m.put("count", count);
            m.put("hours", q(hours, ms.name()));
            m.put("days", q(days, ms.name()));
            m.put("target", Map.of("daysMin", ms.daysMin, "daysMax", ms.daysMax, "tolerance", ms.tolerance,
                    "hoursMin", ms.hoursMin, "hoursMax", ms.hoursMax));
            m.put("verdict", count == 0 ? "NO_DATA" : verdict(days.get(ms.name() + ":p50"), ms));
            rows.add(m);
        }
        out.put("milestones", rows);
        return out;
    }

    private static Map<String, Object> q(Map<String, Double> src, String key) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (String p : List.of("p25", "p50", "p75")) {
            Double v = src.get(key + ":" + p);
            m.put(p, v == null ? null : Math.round(v * 10) / 10.0);
        }
        return m;
    }

    /** 활동일 p50 이 목표 범위 ± 허용 안이면 OK, 앞이면 FAST, 뒤면 SLOW */
    static String verdict(Double p50Days, Milestone ms) {
        if (p50Days == null) return "NO_DATA";
        if (p50Days < ms.daysMin - ms.tolerance) return "FAST";
        if (p50Days > ms.daysMax + ms.tolerance) return "SLOW";
        return "OK";
    }

    // ------------------------------------------------------------------ anomalies

    public Map<String, Object> anomalies(LocalDate today, int days, Rule rule, boolean openOnly, int limit) {
        LocalDate from = today.minusDays(days - 1L);
        StringBuilder sql = new StringBuilder("""
                SELECT a.id, a.day, a.rule, a.player_id, p.nickname, a.dim_key, a.amount, a.evidence::text AS evidence,
                       a.detected_at, a.acknowledged_at, a.ack_note
                  FROM economy_anomalies a JOIN players p ON p.id = a.player_id
                 WHERE a.day >= :from
                """);
        if (rule != null) sql.append(" AND a.rule = :rule");
        if (openOnly) sql.append(" AND a.acknowledged_at IS NULL");
        sql.append(" ORDER BY a.day DESC, a.rule, abs(a.amount) DESC, a.id LIMIT :limit");
        var q = db.sql(sql.toString()).param("from", from).param("limit", limit);
        if (rule != null) q = q.param("rule", rule.name());
        List<Map<String, Object>> items = q.query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", rs.getObject("id", UUID.class).toString());
            m.put("day", rs.getObject("day", LocalDate.class).toString());
            String r = rs.getString("rule");
            m.put("rule", r);
            m.put("ruleLabel", Rule.valueOf(r).label);
            m.put("playerId", rs.getObject("player_id", UUID.class).toString());
            m.put("nickname", rs.getString("nickname"));
            m.put("dimKey", rs.getString("dim_key"));
            m.put("amount", rs.getLong("amount"));
            m.put("evidence", json.readTree(rs.getString("evidence")));
            m.put("detectedAt", rs.getTimestamp("detected_at").toInstant().toString());
            Timestamp ack = rs.getTimestamp("acknowledged_at");
            m.put("acknowledgedAt", ack == null ? null : ack.toInstant().toString());
            m.put("ackNote", rs.getString("ack_note"));
            return m;
        }).list();
        Map<String, Long> counts = new TreeMap<>();
        db.sql("SELECT rule, count(*) FROM economy_anomalies WHERE day >= :from AND acknowledged_at IS NULL GROUP BY rule")
                .param("from", from).query((rs, i) -> counts.put(rs.getString(1), rs.getLong(2))).list();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("days", days);
        out.put("from", from.toString());
        out.put("rules", java.util.Arrays.stream(Rule.values()).map(r -> Map.of("rule", r.name(), "label", r.label)).toList());
        out.put("openCounts", counts);
        out.put("items", items);
        return out;
    }

    /** 확인함 처리. 바꿨으면 true, 이미 확인한 행이면 false, 없으면 null */
    public Boolean acknowledge(UUID id, UUID admin, String note) {
        int n = db.sql("""
                UPDATE economy_anomalies SET acknowledged_at = now(), acknowledged_by = :admin, ack_note = :note
                 WHERE id = :id AND acknowledged_at IS NULL
                """).param("admin", admin).param("note", note).param("id", id).update();
        if (n == 1) return true;
        boolean exists = db.sql("SELECT count(*) FROM economy_anomalies WHERE id = :id").param("id", id)
                .query(Long.class).single() > 0;
        return exists ? false : null;
    }

    // ------------------------------------------------------------------ ledger-check

    public Map<String, Object> ledgerCheck(int limit) {
        LocalDate day = latestDay();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("day", day == null ? null : day.toString());
        if (day == null) {
            out.put("count", 0);
            out.put("items", List.of());
            return out;
        }
        out.put("count", l(metric(day, "ledger_gap_count").get("")));
        List<Map<String, Object>> items = db.sql("""
                SELECT s.dim, s.value, p.nickname, p.coin_balance
                  FROM economy_daily_snapshots s JOIN players p ON p.id::text = s.dim
                 WHERE s.day = :d AND s.metric = 'ledger_gap'
                 ORDER BY abs(s.value) DESC, s.dim LIMIT :limit
                """).param("d", day).param("limit", limit).query((rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("playerId", rs.getString("dim"));
                    m.put("nickname", rs.getString("nickname"));
                    BigDecimal gap = rs.getBigDecimal("value");
                    m.put("gap", gap.longValue());
                    m.put("balanceNow", rs.getLong("coin_balance"));
                    return m;
                }).list();
        out.put("items", items);
        return out;
    }
}

package com.ssafy.seoulisland.admin;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import com.ssafy.seoulisland.economy.IncomeSource;

/**
 * 관리자 경제 밸런스 (2번작업 4단계): 콘텐츠별 수입원 표 + 실제 시간당 순수입 p50 · p90.
 *
 * <p>시간당 순수입은 {@code income_events} 를 (플레이어 · 콘텐츠 · 1시간) 칸으로 묶은 합계의 분포다.
 * 농사는 같은 칸의 씨앗 · 비료 지출을 뺀다. 관리자 계정은 뺀다.
 * 한 콘텐츠의 p50 이 전체 콘텐츠 p50 중앙값의 2배를 넘으면 {@code overMedian=true} (조정 대상).
 */
@Service
public class AdminIncomeService {
    private final JdbcClient db;

    public AdminIncomeService(JdbcClient db) {
        this.db = db;
    }

    public Map<String, Object> income(int days) {
        int d = Math.max(1, Math.min(days, 90));
        Map<String, Map<String, Object>> observed = new HashMap<>();
        db.sql("""
                WITH costs AS (
                    SELECT player_id, date_trunc('hour', created_at) AS h, -SUM(amount) AS cost FROM coin_transactions
                    WHERE reason_type IN ('FARM_SEED_BUY','FARM_FERTILIZER_BUY') AND created_at >= now()-make_interval(days=>:days)
                    GROUP BY 1, 2
                ), buckets AS (
                    SELECT e.content_key, e.player_id, date_trunc('hour', e.created_at) AS h,
                           SUM(e.paid_amount) AS paid, AVG(e.fatigue_bps) AS bps
                    FROM income_events e
                    JOIN players p ON p.id = e.player_id JOIN accounts a ON a.id = p.account_id AND a.role <> 'ADMIN'
                    WHERE e.created_at >= now()-make_interval(days=>:days)
                    GROUP BY 1, 2, 3
                ), nets AS (
                    SELECT b.content_key, b.player_id, b.bps,
                           b.paid - CASE WHEN b.content_key = 'FARMING' THEN COALESCE(c.cost, 0) ELSE 0 END AS net
                    FROM buckets b LEFT JOIN costs c ON c.player_id = b.player_id AND c.h = b.h
                )
                SELECT content_key,
                       percentile_cont(0.5) WITHIN GROUP (ORDER BY net) AS p50,
                       percentile_cont(0.9) WITHIN GROUP (ORDER BY net) AS p90,
                       COUNT(*) AS hours, COUNT(DISTINCT player_id) AS players, AVG(bps) AS bps
                FROM nets GROUP BY content_key
                """).param("days", d).query().listOfRows().forEach(r -> {
            Map<String, Object> o = new LinkedHashMap<>();
            o.put("p50", Math.round(((Number) r.get("p50")).doubleValue()));
            o.put("p90", Math.round(((Number) r.get("p90")).doubleValue()));
            o.put("hours", ((Number) r.get("hours")).longValue());
            o.put("players", ((Number) r.get("players")).longValue());
            o.put("avgFatiguePct", Math.round(((Number) r.get("bps")).doubleValue() / 100.0));
            observed.put((String) r.get("content_key"), o);
        });
        List<Long> p50s = observed.values().stream().map(o -> (Long) o.get("p50")).sorted().toList();
        Long median = p50s.isEmpty() ? null : p50s.size() % 2 == 1 ? p50s.get(p50s.size() / 2)
                : (p50s.get(p50s.size() / 2 - 1) + p50s.get(p50s.size() / 2)) / 2;

        List<Map<String, Object>> rows = new ArrayList<>();
        for (IncomeSource s : IncomeSource.values()) {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("key", s.name());
            row.put("label", s.label);
            row.put("stage", s.stage);
            row.put("reason", s.reason.name());
            row.put("targetHourlyIncome", s.hourlyIncome);
            row.put("targetHourlyCost", s.hourlyCost);
            row.put("targetHourlyNet", s.hourlyNet());
            row.put("dailyCap", s.dailyCap);
            row.put("masteryReward", s.masteryReward);
            row.put("fatigue", s.fatigue);
            row.put("countsAsIncome", s.countsAsIncome);
            Map<String, Object> o = observed.get(s.name());
            row.put("observed", o);
            row.put("overMedian", o != null && median != null && median > 0 && (Long) o.get("p50") > median * 2);
            rows.add(row);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("days", d);
        out.put("medianP50", median);
        out.put("sources", rows);
        return out;
    }
}

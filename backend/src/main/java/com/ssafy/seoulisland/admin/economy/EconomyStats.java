package com.ssafy.seoulisland.admin.economy;

import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 분포 숫자 (13번 8장 "distribution" · "purchase-times"). DB 를 모르는 순수 계산이라 단위 테스트로 고정한다.
 */
public final class EconomyStats {

    private EconomyStats() {
    }

    /** 선형 보간 분위수 (PostgreSQL percentile_cont 와 같은 식). 빈 배열이면 0 */
    public static double percentile(long[] sorted, double p) {
        if (sorted.length == 0) {
            return 0;
        }
        double pos = p * (sorted.length - 1);
        int lo = (int) Math.floor(pos);
        int hi = (int) Math.ceil(pos);
        return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
    }

    /** 지니 계수 (0 = 완전 평등, 1 에 가까울수록 쏠림). 합이 0 이하면 0 */
    public static double gini(long[] sorted) {
        int n = sorted.length;
        double sum = 0;
        double weighted = 0;
        for (int i = 0; i < n; i++) {
            sum += sorted[i];
            weighted += (double) (i + 1) * sorted[i];
        }
        if (n == 0 || sum <= 0) {
            return 0;
        }
        return (2 * weighted) / (n * sum) - (n + 1.0) / n;
    }

    /** 상위 {@code fraction} (0.01 = 1%) 이 가진 몫. 최소 1명. 합이 0 이하면 0 */
    public static double topShare(long[] sorted, double fraction) {
        int n = sorted.length;
        double sum = Arrays.stream(sorted).asDoubleStream().sum();
        if (n == 0 || sum <= 0) {
            return 0;
        }
        int k = Math.max(1, (int) Math.ceil(n * fraction));
        double top = 0;
        for (int i = n - k; i < n; i++) {
            top += sorted[i];
        }
        return top / sum;
    }

    /** 잔액 · 순자산 분포 한 묶음: p10/p50/p90/p99/max · 사람 수 · 합계 · 상위 1% · 10% 몫 · 지니 */
    public static Map<String, Double> distribution(long[] values) {
        long[] v = values.clone();
        Arrays.sort(v);
        Map<String, Double> m = new LinkedHashMap<>();
        m.put("p10", percentile(v, 0.10));
        m.put("p50", percentile(v, 0.50));
        m.put("p90", percentile(v, 0.90));
        m.put("p99", percentile(v, 0.99));
        m.put("max", v.length == 0 ? 0.0 : (double) v[v.length - 1]);
        m.put("count", (double) v.length);
        m.put("total", (double) Arrays.stream(v).sum());
        m.put("top1Share", topShare(v, 0.01));
        m.put("top10Share", topShare(v, 0.10));
        m.put("gini", gini(v));
        return m;
    }

    /** 구매 시간 분포: p25/p50/p75 · 사람 수 */
    public static Map<String, Double> quartiles(long[] values) {
        long[] v = values.clone();
        Arrays.sort(v);
        Map<String, Double> m = new LinkedHashMap<>();
        m.put("p25", percentile(v, 0.25));
        m.put("p50", percentile(v, 0.50));
        m.put("p75", percentile(v, 0.75));
        m.put("count", (double) v.length);
        return m;
    }
}

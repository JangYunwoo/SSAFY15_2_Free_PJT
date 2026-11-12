package com.ssafy.seoulisland.admin.battle;

import com.ssafy.seoulisland.mvp.ApiProblem;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * 관리자: 한 판 길이 분포 (5번 추가할 일 2장 B-3). main 의 JdbcClient 로 읽기 전용 SQL 하나 — 게임 tick 과 무관.
 *
 * <ul>
 *   <li>분포 대상: 최근 {@code days} 일 안에 끝난 {@code status='finished'} 일반 판.
 *       {@code elapsed_seconds} 가 NULL 인 예전 판은 {@code max(battle_results.survived)} 로 대신하고 {@code estimated} 에 센다.
 *       {@code humans} 가 NULL 이면 결과 줄 수(사람 수)로 대신한다.</li>
 *   <li>{@code byEndReason}: 끝난 판 + {@code aborted} 판 (countdown_cancel · server_stop · admin 포함), 이유가 NULL 이면 {@code unknown}.</li>
 *   <li>{@code buckets}: 60초 칸 0~600초 10칸 ({@code fromSec <= 초 < toSec}). 600초 이상은 마지막 칸에 넣는다 (지금 규칙은 480초가 최대).</li>
 *   <li>{@code practice}: 봇 연습판 (판 하나 = match_id 하나, 경기 초가 NULL 이면 그 판 사람 생존 초 최대).</li>
 * </ul>
 * 화면이 보내는 값은 {@code days} 하나 (1~90 정수, 밖이면 400 INVALID_REQUEST). 수치는 전부 DB 에서 만든다.
 */
@Service
public class AdminBattleStats {

    public static final int DAYS_MIN = 1;
    public static final int DAYS_MAX = 90;
    static final int BUCKET_SEC = 60;
    static final int BUCKETS = 10;
    /** 목표 한 판 길이 8~12분 (5번 설계) · 지금 규칙의 마지막 닫힘(=최대 경기 시간) 480초 ({@code BattleMatch.finishAtLimit}) */
    static final int TARGET_MIN_SEC = 480;
    static final int TARGET_MAX_SEC = 720;
    static final int ZONE_CLOSE_SEC = 480;

    private static final String SQL = """
            WITH m AS (
                SELECT bm.status, bm.end_reason,
                       COALESCE(bm.humans, r.n) AS humans,
                       COALESCE(bm.elapsed_seconds, r.mx) AS elapsed,
                       bm.elapsed_seconds IS NULL AS est
                  FROM battle_matches bm
                  LEFT JOIN LATERAL (SELECT count(*)::int AS n, max(survived) AS mx
                                       FROM battle_results WHERE match_id = bm.id) r ON true
                 WHERE bm.status IN ('finished', 'aborted') AND NOT bm.simulated
                   AND COALESCE(bm.finished_at, bm.started_at) >= now() - make_interval(days => :days)
            ), f AS (
                SELECT * FROM m WHERE status = 'finished' AND elapsed IS NOT NULL
            ), p AS (
                SELECT COALESCE(max(match_elapsed_seconds), max(survived)) AS elapsed
                  FROM battle_practice_results
                 WHERE finished_at >= now() - make_interval(days => :days)
                 GROUP BY match_id
            )
            SELECT 'all' AS kind, '' AS k, count(*) AS n, count(*) FILTER (WHERE est) AS est,
                   percentile_cont(0.5) WITHIN GROUP (ORDER BY elapsed) AS p50,
                   percentile_cont(0.9) WITHIN GROUP (ORDER BY elapsed) AS p90
              FROM f
            UNION ALL
            SELECT 'bucket', LEAST(floor(elapsed / 60), 9)::int::text, count(*), 0, NULL, NULL
              FROM f GROUP BY 2
            UNION ALL
            SELECT 'humans', CASE WHEN humans >= 5 THEN '5-8' WHEN humans = 4 THEN '4' ELSE '2-3' END, count(*), 0,
                   percentile_cont(0.5) WITHIN GROUP (ORDER BY elapsed), NULL
              FROM f GROUP BY 2
            UNION ALL
            SELECT 'reason', COALESCE(end_reason, 'unknown'), count(*), 0, NULL, NULL
              FROM m GROUP BY 2
            UNION ALL
            SELECT 'practice', '', count(*), 0, percentile_cont(0.5) WITHIN GROUP (ORDER BY elapsed), NULL
              FROM p
            """;

    private final JdbcClient db;

    public AdminBattleStats(JdbcClient db) {
        this.db = db;
    }

    /** {@code days} 가 1~90 이 아니면 400 INVALID_REQUEST */
    public static int requireDays(int days) {
        if (days < DAYS_MIN || days > DAYS_MAX) {
            throw new ApiProblem(400, "INVALID_REQUEST", "days 는 " + DAYS_MIN + "~" + DAYS_MAX + " 사이 정수로 넣어 주세요.");
        }
        return days;
    }

    public Map<String, Object> durations(int days) {
        int d = requireDays(days);
        long[] buckets = new long[BUCKETS];
        Map<String, Map<String, Object>> humans = new LinkedHashMap<>();
        for (String g : List.of("2-3", "4", "5-8")) {
            humans.put(g, group(g, 0, null));
        }
        Map<String, Object> reasons = new LinkedHashMap<>();
        Map<String, Object> practice = new LinkedHashMap<>();
        practice.put("matches", 0L);
        practice.put("p50Sec", null);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("days", d);
        out.put("target", Map.of("minSec", TARGET_MIN_SEC, "maxSec", TARGET_MAX_SEC));
        out.put("zoneCloseSec", ZONE_CLOSE_SEC);
        out.put("matches", 0L);
        out.put("estimated", 0L);
        out.put("p50Sec", null);
        out.put("p90Sec", null);
        for (Map<String, Object> r : db.sql(SQL).param("days", d).query().listOfRows()) {
            String key = (String) r.get("k");
            long n = ((Number) r.get("n")).longValue();
            switch ((String) r.get("kind")) {
                case "all" -> {
                    out.put("matches", n);
                    out.put("estimated", ((Number) r.get("est")).longValue());
                    out.put("p50Sec", sec(r.get("p50")));
                    out.put("p90Sec", sec(r.get("p90")));
                }
                case "bucket" -> buckets[Integer.parseInt(key)] = n;
                case "humans" -> humans.put(key, group(key, n, sec(r.get("p50"))));
                case "reason" -> reasons.put(key, n);
                case "practice" -> {
                    practice.put("matches", n);
                    practice.put("p50Sec", sec(r.get("p50")));
                }
                default -> { }
            }
        }
        List<Map<String, Object>> bucketList = new ArrayList<>();
        for (int i = 0; i < BUCKETS; i++) {
            bucketList.add(Map.of("fromSec", i * BUCKET_SEC, "toSec", (i + 1) * BUCKET_SEC, "count", buckets[i]));
        }
        out.put("buckets", bucketList);
        out.put("byHumans", new ArrayList<>(humans.values()));
        out.put("byEndReason", reasons);
        out.put("practice", practice);
        return out;
    }

    private static Map<String, Object> group(String group, long matches, Long p50) {
        Map<String, Object> g = new LinkedHashMap<>();
        g.put("group", group);
        g.put("matches", matches);
        g.put("p50Sec", p50);
        return g;
    }

    /** 초 (반올림 정수) · 판이 없으면 null */
    private static Long sec(Object v) {
        return v == null ? null : Math.round(((Number) v).doubleValue());
    }
}

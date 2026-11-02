package com.ssafy.seoulisland.admin.heatmap;

import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.ops.role.MainJobGate;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * 관리자 섬 지도(히트맵) 표본. {@link #INTERVAL_SECONDS} 초마다 섬 바깥(world)에 있는 사람들의 좌표를 익명으로 남긴다.
 *
 * <p>섬 메모리는 복사본만 읽고(게임 tick 스레드가 아닌 일반 예약 작업), 쓰기는 한 번의 batch insert.
 * 실패해도 게임은 그대로 (경고 로그만). 30일 지난 표본은 매일 새벽에 지운다.
 * 섬 소켓이 있는 main 역할에서만 표본을 뜬다 ({@link MainJobGate#runLocal}).
 */
@Component
public class PositionSampler {

    private static final Logger log = LoggerFactory.getLogger(PositionSampler.class);
    static final int INTERVAL_SECONDS = 10;
    static final Duration RETENTION = Duration.ofDays(30);
    /** 지도 칸 크기 (월드 1 = 미니맵 1px). 2 × 2 칸을 한 칸으로 묶어 센다 */
    static final int CELL = 2;
    static final int MAX_DAYS = 30;

    private final JdbcClient db;
    private final JdbcTemplate jdbc;
    private final ObjectProvider<Island> island;
    private MainJobGate gate;

    public PositionSampler(JdbcClient db, JdbcTemplate jdbc, ObjectProvider<Island> island) {
        this.db = db;
        this.jdbc = jdbc;
        this.island = island;
    }

    @Autowired(required = false)
    void gate(MainJobGate gate) {
        this.gate = gate;
    }

    @Scheduled(fixedDelay = INTERVAL_SECONDS * 1000L, initialDelay = INTERVAL_SECONDS * 1000L)
    public void sample() {
        MainJobGate.runLocal(gate, this::sampleNow);
    }

    /** 지금 표본 한 번. 남긴 수 */
    int sampleNow() {
        Island live = island.getIfAvailable();
        if (live == null) return 0;
        List<double[]> points = live.outdoorSamples();
        if (points.isEmpty()) return 0;
        Timestamp at = Timestamp.from(Instant.now());
        List<Object[]> rows = new ArrayList<>(points.size());
        for (double[] p : points) {
            if (Double.isFinite(p[0]) && Double.isFinite(p[1])) rows.add(new Object[] {at, (float) p[0], (float) p[1]});
        }
        try {
            jdbc.batchUpdate("INSERT INTO position_samples (at, x, z) VALUES (?, ?, ?)", rows);
            return rows.size();
        } catch (RuntimeException e) {
            log.warn("event=position_sample_failed reason={}", e.toString());
            return 0;
        }
    }

    @Scheduled(cron = "0 40 4 * * *", zone = "Asia/Seoul")
    public void purge() {
        MainJobGate.run(gate, "position-sample-purge", this::purgeNow);
    }

    int purgeNow() {
        int n = db.sql("DELETE FROM position_samples WHERE at < ?")
                .param(Timestamp.from(Instant.now().minus(RETENTION))).update();
        log.info("event=position_sample_purge rows={}", n);
        return n;
    }

    /** 최근 days 일 표본을 CELL 칸으로 묶은 개수. cells = [[칸 x, 칸 z, 개수], …] (칸 x = floor(x / CELL)) */
    Map<String, Object> heatmap(int days) {
        Timestamp from = Timestamp.from(Instant.now().minus(Duration.ofDays(days)));
        List<int[]> cells = db.sql("""
                SELECT floor(x / :cell)::int cx, floor(z / :cell)::int cz, count(*)::int n
                  FROM position_samples WHERE at >= :from
                 GROUP BY 1, 2
                """).param("cell", CELL).param("from", from)
                .query((rs, i) -> new int[] {rs.getInt("cx"), rs.getInt("cz"), rs.getInt("n")}).list();
        long total = 0;
        for (int[] c : cells) total += c[2];
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("days", days);
        m.put("cell", CELL);
        m.put("intervalSeconds", INTERVAL_SECONDS);
        m.put("samples", total);
        m.put("cells", cells);
        m.put("live", true);
        return m;
    }
}

package com.ssafy.seoulisland.admin.dash;

import com.ssafy.seoulisland.admin.session.SessionRecorder;
import com.ssafy.seoulisland.npc.NpcChatService;
import com.ssafy.seoulisland.ops.GenerationQueueInspector;
import com.ssafy.seoulisland.ops.RealtimeMeters;
import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import io.micrometer.core.instrument.distribution.ValueAtPercentile;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.concurrent.TimeUnit;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;

/**
 * 관리자 대시보드 (server-scale-and-admin.md F-6, admin-console.md §5).
 *
 * <ul>
 *   <li>실시간: 지금 섬 동접(회원 · 손님 · 장소별) — {@link SessionRecorder} 메모리</li>
 *   <li>오늘: 원본에서 바로 계산 · 최근 7일: {@code daily_metrics} + 오늘 · 동접 24시간: {@code presence_snapshots}</li>
 *   <li>인기: 최근 7일 장소별 체류 분 · 미니게임별 판 수</li>
 *   <li>서버: tick 지연 p99(게임별) · 서버가 닫은 WS(이유별) · 송신 바이트/초 · 생성 대기열 · NPC 대화/쉬는 모드 비율 · 거절된 점수 제출</li>
 * </ul>
 */
@Service
public class DashboardService {

    private final JdbcClient db;
    private final DailyMetricsService metrics;
    private final ObjectProvider<SessionRecorder> sessions;
    private final ObjectProvider<MeterRegistry> meters;
    private final ObjectProvider<GenerationQueueInspector> queue;
    private final ObjectProvider<NpcChatService> npc;

    /** 송신 바이트/초: 10초마다 누적값을 읽어 뺀다 */
    private volatile double lastBytes = -1;
    private volatile long lastAt;
    private volatile Double bytesPerSec;
    private final ObjectProvider<com.ssafy.seoulisland.agent.AgentDashboard> agentDashboard;

    public DashboardService(JdbcClient db, DailyMetricsService metrics, ObjectProvider<SessionRecorder> sessions,
                            ObjectProvider<MeterRegistry> meters, ObjectProvider<GenerationQueueInspector> queue,
                            ObjectProvider<NpcChatService> npc, ObjectProvider<com.ssafy.seoulisland.agent.AgentDashboard> agentDashboard) {
        this.agentDashboard = agentDashboard;
        this.db = db;
        this.metrics = metrics;
        this.sessions = sessions;
        this.meters = meters;
        this.queue = queue;
        this.npc = npc;
    }

    public Map<String, Object> dashboard() {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("checkedAt", Instant.now().toString());
        SessionRecorder rec = sessions.getIfAvailable();
        out.put("live", rec == null ? Map.of("online", 0, "members", 0, "guests", 0, "byPlace", Map.of()) : rec.liveSummary());

        LocalDate today = metrics.today();
        Map<String, Object> now = metrics.compute(today);
        out.put("today", now);
        List<Map<String, Object>> days = new ArrayList<>(metrics.range(today.minusDays(6), today.minusDays(1)));
        days.add(now);
        out.put("days", days);
        out.put("ccu24h", ccu24h());
        out.put("popularity", popularity(days));
        out.put("open", Map.of(
                "playerReports", count("SELECT count(*) FROM player_reports WHERE status = 'OPEN'"),
                "tickets", count("SELECT count(*) FROM feedback_tickets WHERE status IN ('NEW', 'TRIAGED', 'IN_PROGRESS')"),
                "contentReports", count("SELECT count(*) FROM content_reports WHERE status = 'OPEN'"),
                "campaignsRunning", count("SELECT count(*) FROM reward_campaigns WHERE status = 'RUNNING'")));
        out.put("server", server());
        // 작업지시 6번: 실제 사람 · 에이전트 · 손님 따로, 에이전트 한도 · 외국인 비율 · 숫자 닉네임 · 콘텐츠 인원 · 이동 · 진행 · 실패
        com.ssafy.seoulisland.agent.AgentDashboard agents = agentDashboard.getIfAvailable();
        if (agents != null) {
            try {
                out.put("agentOps", agents.summary(rec == null ? java.util.Set.of() : rec.livePlayerIds(), rec == null ? 0 : rec.liveSummary().guests()));
            } catch (RuntimeException e) {
                out.put("agentOps", null); // 에이전트 표가 아직 없거나 깨져도 대시보드는 그린다
            }
        }
        return out;
    }

    private long count(String sql) {
        return db.sql(sql).query(Long.class).single();
    }

    /** 최근 24시간 동접 (10분 묶음의 최대값) */
    private List<Map<String, Object>> ccu24h() {
        return db.sql("""
                SELECT to_timestamp(floor(extract(epoch FROM at) / 600) * 600) AS slot, max(online) AS online,
                       max(members) AS members, max(guests) AS guests
                  FROM presence_snapshots WHERE at >= ? GROUP BY 1 ORDER BY 1
                """).param(Timestamp.from(Instant.now().minus(Duration.ofHours(24)))).query((rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("at", rs.getTimestamp("slot").toInstant().toString());
                    m.put("online", rs.getInt("online"));
                    m.put("members", rs.getInt("members"));
                    m.put("guests", rs.getInt("guests"));
                    return m;
                }).list();
    }

    /** 7일 합: 장소 체류 분 상위 10 · 미니게임 판 수 상위 10 */
    @SuppressWarnings("unchecked")
    static Map<String, Object> popularity(List<Map<String, Object>> days) {
        Map<String, double[]> places = new TreeMap<>();
        Map<String, double[]> games = new TreeMap<>();
        for (Map<String, Object> d : days) {
            sum(d.get("byPlace"), places, "minutes", "visitors");
            sum(d.get("byMinigame"), games, "runs", "coins");
        }
        return Map.of("places", top(places, "minutes", "visitors"), "minigames", top(games, "runs", "coins"));
    }

    @SuppressWarnings("unchecked")
    private static void sum(Object src, Map<String, double[]> into, String a, String b) {
        if (src instanceof Map<?, ?> map) {
            map.forEach((k, v) -> {
                double[] acc = into.computeIfAbsent(String.valueOf(k), x -> new double[2]);
                Map<String, Object> row = (Map<String, Object>) v;
                acc[0] += ((Number) row.getOrDefault(a, 0)).doubleValue();
                acc[1] += ((Number) row.getOrDefault(b, 0)).doubleValue();
            });
        } else if (src instanceof JsonNode node) {
            node.properties().forEach(e -> {
                double[] acc = into.computeIfAbsent(e.getKey(), x -> new double[2]);
                acc[0] += e.getValue().path(a).asDouble(0);
                acc[1] += e.getValue().path(b).asDouble(0);
            });
        }
    }

    private static List<Map<String, Object>> top(Map<String, double[]> acc, String a, String b) {
        return acc.entrySet().stream().sorted(Comparator.comparingDouble((Map.Entry<String, double[]> e) -> -e.getValue()[0]))
                .limit(10).map(e -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("key", e.getKey());
                    m.put(a, Math.round(e.getValue()[0] * 10) / 10.0);
                    m.put(b, Math.round(e.getValue()[1] * 10) / 10.0);
                    return m;
                }).toList();
    }

    /** 10초마다 송신 누적 바이트를 읽어 초당 값을 만든다 */
    @Scheduled(fixedDelay = 10_000, initialDelay = 10_000)
    public void sampleBytes() {
        MeterRegistry m = meters.getIfAvailable();
        if (m == null) {
            return;
        }
        double total = m.find(RealtimeMeters.WS_SENT_BYTES).counters().stream().mapToDouble(Counter::count).sum();
        long at = System.nanoTime();
        if (lastBytes >= 0 && at > lastAt) {
            bytesPerSec = Math.max(0, (total - lastBytes) / ((at - lastAt) / 1e9));
        }
        lastBytes = total;
        lastAt = at;
    }

    /** CPU 사용률 (0~1): 이 서버 프로세스 · 기계 전체. JVM 이 모르면 null */
    static Map<String, Object> cpu() {
        Map<String, Object> out = new LinkedHashMap<>();
        java.lang.management.OperatingSystemMXBean os = java.lang.management.ManagementFactory.getOperatingSystemMXBean();
        if (os instanceof com.sun.management.OperatingSystemMXBean sun) {
            double process = sun.getProcessCpuLoad(), system = sun.getCpuLoad();
            out.put("process", process < 0 ? null : Math.round(process * 1000) / 1000.0);
            out.put("system", system < 0 ? null : Math.round(system * 1000) / 1000.0);
        }
        out.put("cores", os.getAvailableProcessors());
        return out;
    }

    Map<String, Object> server() {
        Map<String, Object> s = new LinkedHashMap<>();
        MeterRegistry m = meters.getIfAvailable();
        Map<String, Object> lag = new TreeMap<>();
        Map<String, Object> closed = new TreeMap<>();
        Map<String, Object> rejected = new TreeMap<>();
        Map<String, Object> bytesByGame = new TreeMap<>();
        long sendFailed = 0;
        if (m != null) {
            for (Counter c : m.find(RealtimeMeters.WS_SEND_FAILED).counters()) sendFailed += (long) c.count();
            for (Timer t : m.find(RealtimeMeters.TICK_LAG).timers()) {
                double p99 = 0;
                for (ValueAtPercentile v : t.takeSnapshot().percentileValues()) {
                    if (Math.abs(v.percentile() - 0.99) < 1e-6) {
                        p99 = v.value(TimeUnit.MILLISECONDS);
                    }
                }
                lag.put(t.getId().getTag("game"), Math.round(p99 * 10) / 10.0);
            }
            for (Counter c : m.find(RealtimeMeters.WS_SERVER_CLOSED).counters()) {
                String reason = c.getId().getTag("reason");
                closed.merge(reason == null ? "?" : reason, (long) c.count(), (x, y) -> (Long) x + (Long) y);
            }
            for (Counter c : m.find("game.submit.rejected").counters()) {
                String reason = c.getId().getTag("reason");
                rejected.merge(reason == null ? "?" : reason, (long) c.count(), (x, y) -> (Long) x + (Long) y);
            }
            for (Counter c : m.find(RealtimeMeters.WS_SENT_BYTES).counters()) {
                bytesByGame.put(c.getId().getTag("game"), (long) c.count());
            }
        }
        s.put("tickLagP99Ms", lag);
        s.put("wsSendFailed", sendFailed);
        s.put("cpu", cpu());
        s.put("wsServerClosed", closed);
        s.put("bytesPerSec", bytesPerSec == null ? null : Math.round(bytesPerSec));
        s.put("sentBytesTotal", bytesByGame);
        s.put("submitRejected", rejected);
        GenerationQueueInspector q = queue.getIfAvailable();
        if (q != null) {
            try {
                var snap = q.inspect();
                s.put("generationQueue", Map.of("queued", snap.queued(), "running", snap.running(),
                        "staleQueued", snap.staleQueued(), "stuckRunning", snap.stuckRunning()));
            } catch (RuntimeException e) {
                s.put("generationQueue", null);
            }
        }
        NpcChatService chat = npc.getIfAvailable();
        if (chat != null) {
            s.put("npcMode", chat.statsSnapshot().get("mode"));
        }
        return s;
    }
}

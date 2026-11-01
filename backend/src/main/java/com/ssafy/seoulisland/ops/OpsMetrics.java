package com.ssafy.seoulisland.ops;

import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.TimeUnit;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Component;

import com.ssafy.seoulisland.island.Island;

import io.micrometer.core.instrument.Meter;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Measurement;
import io.micrometer.core.instrument.Statistic;
import io.micrometer.core.instrument.Tags;
import io.micrometer.core.instrument.TimeGauge;
import io.micrometer.core.instrument.Timer;
import io.micrometer.core.instrument.distribution.ValueAtPercentile;

/**
 * 이 노드의 운영 숫자 묶음 (9번 2-e). <b>이미 있는</b> {@link MeterRegistry} 지표를 요청 때 읽기만 한다 —
 * 새 수집기 · 스레드 · 외부 호출 없음. 지표가 없으면 그 칸은 {@code null} (오류 아님, 역할 분리로 없는 노드도 있다).
 *
 * <p>칸 이름은 고정 ({@link #FIELDS}). drain status 응답의 {@code metrics} 로 나가 main 이 피어 노드 것을 모은다.
 */
@Component
public class OpsMetrics {

    /** 응답 칸 이름 (순서 고정). 화면 · 테스트가 이 이름에 기댄다 */
    public static final String[] FIELDS = {
            "cpuProcess", "cpuSystem", "heapUsed", "heapMax", "heapRatio", "uptimeSeconds",
            "wsConnections", "wsServerClosed", "wsSendFailed",
            "tickLagP99Ms", "tickTimeP99Ms", "tickDbAccess", "roomTickErrors",
            "dbActive", "dbIdle", "dbPending", "dbMax",
            "rooms", "roomPlayers", "battleRooms", "battlePlayers",
            "workerAlive", "queueDepth", "jobsRunning", "queueOldestSeconds", "jobsStale",
            "islandOnline", "islandMax"};

    private final MeterRegistry meters;
    private final ObjectProvider<Island> island;

    public OpsMetrics(MeterRegistry meters, ObjectProvider<Island> island) {
        this.meters = meters;
        this.island = island;
    }

    public Map<String, Object> snapshot() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("cpuProcess", sum("process.cpu.usage", Tags.empty()));
        m.put("cpuSystem", sum("system.cpu.usage", Tags.empty()));
        Double used = sum("jvm.memory.used", Tags.of("area", "heap"));
        Double max = sum("jvm.memory.max", Tags.of("area", "heap"));
        m.put("heapUsed", used);
        m.put("heapMax", max);
        m.put("heapRatio", used == null || max == null || max <= 0 ? null : used / max);
        TimeGauge uptime = meters.find("process.uptime").timeGauge();
        m.put("uptimeSeconds", uptime == null ? null : uptime.value(TimeUnit.SECONDS));
        m.put("wsConnections", sum(RealtimeMeters.WS_CONNECTIONS, Tags.empty()));
        m.put("wsServerClosed", sum(RealtimeMeters.WS_SERVER_CLOSED, Tags.empty()));
        m.put("wsSendFailed", sum(RealtimeMeters.WS_SEND_FAILED, Tags.empty()));
        m.put("tickLagP99Ms", p99(RealtimeMeters.TICK_LAG));
        m.put("tickTimeP99Ms", p99(RealtimeMeters.TICK_TIME));
        m.put("tickDbAccess", sum("realtime.tick.db_access", Tags.empty()));
        m.put("roomTickErrors", sum(RealtimeMeters.ROOM_TICK_ERRORS, Tags.empty()));
        m.put("dbActive", sum("hikaricp.connections.active", Tags.empty()));
        m.put("dbIdle", sum("hikaricp.connections.idle", Tags.empty()));
        m.put("dbPending", sum("hikaricp.connections.pending", Tags.empty()));
        m.put("dbMax", sum("hikaricp.connections.max", Tags.empty()));
        m.put("rooms", sum(RealtimeMeters.ROOM_COUNT, Tags.empty()));
        m.put("roomPlayers", sum(RealtimeMeters.ROOM_PLAYERS, Tags.empty()));
        m.put("battleRooms", sum(RealtimeMeters.ROOM_COUNT, Tags.of("game", "battle")));
        m.put("battlePlayers", sum(RealtimeMeters.ROOM_PLAYERS, Tags.of("game", "battle")));
        m.put("workerAlive", sum("ai.worker.alive", Tags.empty()));
        m.put("queueDepth", sum("generation.queue.depth", Tags.empty()));
        m.put("jobsRunning", sum("generation.jobs.running", Tags.empty()));
        m.put("queueOldestSeconds", sum("generation.queue.oldest.age", Tags.empty()));
        m.put("jobsStale", sum("generation.jobs.stale", Tags.empty()));
        Island live = island.getIfAvailable();
        m.put("islandOnline", live == null ? null : (double) live.liveList().size());
        m.put("islandMax", live == null ? null : (double) live.maxPlayers());
        return m;
    }

    /** 이름(+태그)이 같은 지표의 값 합 (태그별로 나뉜 게이지 · 카운터). 없거나 모두 NaN 이면 null */
    Double sum(String name, Tags tags) {
        Collection<Meter> found = meters.find(name).tags(tags).meters();
        double total = 0;
        boolean any = false;
        for (Meter meter : found) {
            for (Measurement x : meter.measure()) {
                Statistic s = x.getStatistic();
                if (s == Statistic.VALUE || s == Statistic.COUNT) {
                    double v = x.getValue();
                    if (!Double.isNaN(v) && !Double.isInfinite(v)) {
                        total += v;
                        any = true;
                    }
                    break;
                }
            }
        }
        return any ? total : null;
    }

    /** Timer p99 의 게임별 최댓값 (밀리초). 퍼센타일을 내보내지 않는 Timer 뿐이면 null */
    Double p99(String name) {
        Double worst = null;
        for (Timer t : meters.find(name).timers()) {
            for (ValueAtPercentile v : t.takeSnapshot().percentileValues()) {
                if (Math.abs(v.percentile() - 0.99) < 1e-9) {
                    double ms = v.value(TimeUnit.MILLISECONDS);
                    if (!Double.isNaN(ms)) worst = worst == null ? ms : Math.max(worst, ms);
                }
            }
        }
        return worst;
    }
}

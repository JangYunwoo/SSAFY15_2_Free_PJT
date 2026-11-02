package com.ssafy.seoulisland.ops;

import static org.assertj.core.api.Assertions.assertThat;

import com.ssafy.seoulisland.island.Island;
import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.Gauge;
import io.micrometer.core.instrument.Tags;
import io.micrometer.core.instrument.Timer;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;

/** 운영 개요 (9번 2-e): 있는 지표 읽기 · 임계치별 status · 지표 없으면 null */
@SuppressWarnings("unchecked")
class OpsOverviewServiceTest {

    private static OpsMetrics metrics(SimpleMeterRegistry r) {
        return new OpsMetrics(r, new DefaultListableBeanFactory().getBeanProvider(Island.class));
    }

    private static Map<String, Object> peer(Map<String, Object> m, Object capacity) {
        Map<String, Object> raw = new LinkedHashMap<>();
        raw.put("url", "http://n1");
        raw.put("ok", true);
        raw.put("metrics", m);
        raw.put("capacity", capacity);
        return raw;
    }

    private static Map<String, Object> evalNode(Map<String, Object> m, OpsThresholds t, List<Map<String, Object>> warnings) {
        return OpsOverviewService.node(peer(m, null), t, warnings);
    }

    private static List<String> codes(List<Map<String, Object>> warnings) {
        return warnings.stream().map(w -> w.get("level") + ":" + w.get("code")).toList();
    }

    @Test
    @DisplayName("지표가 하나도 없으면 칸은 모두 null (오류 아님) · 등급 판단 없음 → ok")
    void 지표_없음() {
        Map<String, Object> snap = metrics(new SimpleMeterRegistry()).snapshot();
        assertThat(snap.keySet()).containsExactly(OpsMetrics.FIELDS);
        assertThat(snap.values()).allMatch(v -> v == null);

        List<Map<String, Object>> warnings = new ArrayList<>();
        Map<String, Object> node = evalNode(snap, OpsThresholds.DEFAULTS, warnings);
        assertThat(node).containsEntry("status", "ok").containsEntry("ok", true);
        assertThat((Map<String, Object>) node.get("levels")).isEmpty();
        assertThat(warnings).isEmpty();
    }

    @Test
    @DisplayName("SimpleMeterRegistry 값: 태그별 합 · 힙 비율 · tick p99(게임 중 최댓값) · 배틀 방만 따로")
    void 지표_읽기() {
        SimpleMeterRegistry r = new SimpleMeterRegistry();
        Gauge.builder("jvm.memory.used", () -> 300).tags(Tags.of("area", "heap", "id", "eden")).register(r);
        Gauge.builder("jvm.memory.used", () -> 100).tags(Tags.of("area", "heap", "id", "old")).register(r);
        Gauge.builder("jvm.memory.used", () -> 999).tags(Tags.of("area", "nonheap", "id", "meta")).register(r);
        Gauge.builder("jvm.memory.max", () -> 1000).tags(Tags.of("area", "heap", "id", "old")).register(r);
        r.gauge(RealtimeMeters.WS_CONNECTIONS, Tags.of("endpoint", "/ws/island"), new AtomicInteger(5));
        r.gauge(RealtimeMeters.WS_CONNECTIONS, Tags.of("endpoint", "/ws/soccer"), new AtomicInteger(2));
        Gauge.builder(RealtimeMeters.ROOM_COUNT, () -> 3).tag("game", "soccer").register(r);
        Gauge.builder(RealtimeMeters.ROOM_COUNT, () -> 4).tag("game", "battle").register(r);
        Gauge.builder("hikaricp.connections.pending", () -> Double.NaN).tag("pool", "p").register(r);
        Counter.builder("realtime.tick.db_access").register(r).increment(2);
        Timer soccer = Timer.builder(RealtimeMeters.TICK_LAG).tag("game", "soccer").publishPercentiles(0.5, 0.99).register(r);
        Timer kart = Timer.builder(RealtimeMeters.TICK_LAG).tag("game", "kart").publishPercentiles(0.5, 0.99).register(r);
        for (int i = 0; i < 50; i++) {
            soccer.record(Duration.ofMillis(10));
            kart.record(Duration.ofMillis(120));
        }

        Map<String, Object> s = metrics(r).snapshot();
        assertThat(s.get("heapUsed")).isEqualTo(400.0);
        assertThat(s.get("heapMax")).isEqualTo(1000.0);
        assertThat(s.get("heapRatio")).isEqualTo(0.4);
        assertThat(s.get("wsConnections")).isEqualTo(7.0);
        assertThat(s.get("rooms")).isEqualTo(7.0);
        assertThat(s.get("battleRooms")).isEqualTo(4.0);
        assertThat(s.get("dbPending")).as("NaN 만 있으면 null").isNull();
        assertThat(s.get("tickDbAccess")).isEqualTo(2.0);
        assertThat((Double) s.get("tickLagP99Ms")).isGreaterThan(100.0);
        assertThat(s.get("tickTimeP99Ms")).isNull();
        assertThat(s.get("cpuProcess")).isNull();
    }

    @Test
    @DisplayName("임계치 경계: CPU 80/95% · 힙 85/95% · tick p99 > 33/100ms · DB pending / active=max · Worker 0 · 대기열 10분 · tick DB")
    void 임계치() {
        OpsThresholds t = OpsThresholds.DEFAULTS;
        Map<String, Object> m = new HashMap<>();
        m.put("cpuProcess", 0.79);
        m.put("cpuSystem", 0.5);
        m.put("heapRatio", 0.84);
        m.put("tickLagP99Ms", 33.0);
        m.put("dbActive", 3.0);
        m.put("dbMax", 10.0);
        m.put("dbPending", 0.0);
        m.put("workerAlive", 1.0);
        m.put("queueOldestSeconds", 600.0);
        m.put("tickDbAccess", 0.0);
        List<Map<String, Object>> w = new ArrayList<>();
        Map<String, Object> node = evalNode(m, t, w);
        assertThat(node.get("status")).isEqualTo("ok");
        assertThat(w).isEmpty();
        assertThat((Map<String, Object>) node.get("levels")).containsEntry("cpu", "ok").containsEntry("heap", "ok")
                .containsEntry("tick", "ok").containsEntry("db", "ok").containsEntry("worker", "ok").containsEntry("queue", "ok");

        m.put("cpuSystem", 0.80);
        m.put("heapRatio", 0.85);
        m.put("tickLagP99Ms", 34.0);
        m.put("dbPending", 1.0);
        m.put("queueOldestSeconds", 601.0);
        m.put("tickDbAccess", 1.0);
        w = new ArrayList<>();
        node = evalNode(m, t, w);
        assertThat(node.get("status")).isEqualTo("warn");
        assertThat(codes(w)).containsExactlyInAnyOrder("warn:CPU_HIGH", "warn:HEAP_HIGH", "warn:TICK_SLOW", "warn:DB_POOL_PENDING",
                "warn:QUEUE_OLD", "warn:TICK_DB_ACCESS");
        assertThat(w).allMatch(x -> "http://n1".equals(x.get("node")));

        m.put("cpuProcess", 0.95);
        m.put("heapRatio", 0.95);
        m.put("tickLagP99Ms", 101.0);
        m.put("dbActive", 10.0);
        m.put("workerAlive", 0.0);
        w = new ArrayList<>();
        node = evalNode(m, t, w);
        assertThat(node.get("status")).isEqualTo("critical");
        assertThat(codes(w)).contains("critical:CPU_HIGH", "critical:HEAP_HIGH", "critical:TICK_SLOW", "critical:DB_POOL_EXHAUSTED",
                "critical:WORKER_DOWN");
        assertThat(OpsOverviewService.worst(w)).isEqualTo("critical");
    }

    @Test
    @DisplayName("설정으로 임계치를 바꾼다 (app.ops.thresholds.*) · 0 이하 값은 기본값")
    void 설정_임계치() {
        OpsThresholds loose = new OpsThresholds(0.99, 0.999, null, null, 200.0, 500.0, Duration.ofHours(1), null, null, null);
        Map<String, Object> m = new HashMap<>();
        m.put("cpuProcess", 0.96);
        m.put("tickTimeP99Ms", 150.0);
        m.put("queueOldestSeconds", 1800.0);
        List<Map<String, Object>> w = new ArrayList<>();
        assertThat(evalNode(m, loose, w).get("status")).isEqualTo("ok");
        assertThat(w).isEmpty();

        OpsThresholds zero = new OpsThresholds(0.0, -1.0, 0.0, 0.0, 0.0, 0.0, Duration.ZERO, null, null, null);
        assertThat(zero).isEqualTo(OpsThresholds.DEFAULTS);
    }

    @Test
    @DisplayName("서버 방 한도가 차면 위험 · 응답 없는 노드는 ok:false 경고만 (metrics null) · 모르는 칸 · 문자열 값은 버린다")
    void 한도_죽은노드_정리() {
        Map<String, Object> cap = Map.of("arena", Map.of("used", 2190, "budget", 2190, "unit", "KB/s"),
                "racing", Map.of("used", 10, "budget", 100));
        List<Map<String, Object>> w = new ArrayList<>();
        Map<String, Object> node = OpsOverviewService.node(peer(Map.of("rooms", 3, "evil", 1, "cpuProcess", "0.99"), cap),
                OpsThresholds.DEFAULTS, w);
        assertThat(codes(w)).containsExactly("critical:ROOMS_FULL");
        Map<String, Object> m = (Map<String, Object>) node.get("metrics");
        assertThat(m).doesNotContainKey("evil").containsEntry("rooms", 3.0).containsEntry("cpuProcess", null);

        List<Map<String, Object>> w2 = new ArrayList<>();
        Map<String, Object> dead = OpsOverviewService.node(Map.of("url", "http://n2", "ok", false, "error", "ResourceAccessException"),
                OpsThresholds.DEFAULTS, w2);
        assertThat(dead).containsEntry("ok", false).containsEntry("status", "warn").containsEntry("metrics", null);
        assertThat(codes(w2)).containsExactly("warn:NODE_UNREACHABLE");
    }

    @Test
    @DisplayName("NPC: 릴레이 0 · 차단기 열림은 위험, 대화 끔은 info (등급에 안 들어감)")
    void npc_경고() {
        List<Map<String, Object>> w = new ArrayList<>();
        OpsOverviewService.npcWarnings(Map.of("relayMode", true, "relayCount", 0, "breaker", "open", "control", "auto"), w);
        assertThat(codes(w)).containsExactly("critical:NPC_RELAY_OFFLINE", "critical:NPC_BREAKER_OPEN");

        List<Map<String, Object>> off = new ArrayList<>();
        OpsOverviewService.npcWarnings(Map.of("relayMode", false, "breaker", "closed", "control", "off"), off);
        assertThat(codes(off)).containsExactly("info:NPC_OFF");
        assertThat(OpsOverviewService.worst(off)).isEqualTo("ok");
    }
}

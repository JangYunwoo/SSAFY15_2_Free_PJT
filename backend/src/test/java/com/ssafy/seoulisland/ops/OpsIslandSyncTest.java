package com.ssafy.seoulisland.ops;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;

import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.island.IslandOwnership;

import io.micrometer.core.instrument.Gauge;
import io.micrometer.core.instrument.Timer;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;

/** 운영 개요의 "섬 동기화" 칸 (14번 T8): 지표 읽기 · 임계치 · 섬 소유자 합 */
@SuppressWarnings("unchecked")
class OpsIslandSyncTest {

    private static Map<String, Object> node(Map<String, Object> m) {
        Map<String, Object> raw = new LinkedHashMap<>();
        raw.put("url", "http://n1");
        raw.put("ok", true);
        raw.put("metrics", m);
        return raw;
    }

    private static List<String> codes(List<Map<String, Object>> warnings) {
        return warnings.stream().map(w -> w.get("level") + ":" + w.get("code")).toList();
    }

    @Test
    @DisplayName("섬 지표 읽기: 빠른 길 p95 (ms) · 화면 보고 p95 · 재접속 · 끝 이유 · 유실 · 넘기기 · owner · 섬 tick p99. 기록 없으면 null")
    void 지표_읽기() {
        SimpleMeterRegistry r = new SimpleMeterRegistry();
        RealtimeMeters meters = new RealtimeMeters(r);
        RealtimeMeters.Channel net = meters.channel("island");
        OpsMetrics ops = new OpsMetrics(r, new DefaultListableBeanFactory().getBeanProvider(Island.class));
        Map<String, Object> empty = ops.snapshot();
        assertThat(empty.get("islandFastLagP95Ms")).as("등록만 되고 기록 없음 → 0 이 아니라 null").isNull();
        assertThat(empty.get("islandRideLagP95Ms")).isNull();

        for (int i = 0; i < 100; i++) {
            net.rideFastLag(Duration.ofMillis(2).toNanos());
            net.rideClientLag(150);
        }
        net.resumed();
        net.resumed();
        net.resumeExpired();
        net.resumedCrossProcess();
        net.rideEnded("restart", 2);
        net.rideEnded("grace", 1);
        net.rideEnded("leave", 3);
        net.rideDenied("full");
        net.islandLost();
        net.islandHandoff();
        net.moveFlag("walk_speed");
        Gauge.builder(IslandOwnership.METRIC, () -> 1).tag("color", "blue").register(r);
        meters.tick("island", 100, true);
        Timer tick = r.find(RealtimeMeters.TICK_TIME).tag("game", "island").timer();
        tick.record(Duration.ofMillis(7));

        Map<String, Object> s = ops.snapshot();
        assertThat((Double) s.get("islandFastLagP95Ms")).isBetween(1.0, 3.0);
        assertThat((Double) s.get("islandRideLagP95Ms")).isBetween(140.0, 160.0);
        assertThat(s.get("islandResume")).isEqualTo(2.0);
        assertThat(s.get("islandResumeExpired")).isEqualTo(1.0);
        assertThat(s.get("islandResumeCross")).isEqualTo(1.0);
        assertThat(s.get("islandRideEnded")).isEqualTo(6.0);
        assertThat(s.get("islandRideRestart")).isEqualTo(2.0);
        assertThat(s.get("islandRideGrace")).isEqualTo(1.0);
        assertThat(s.get("islandRideDenied")).isEqualTo(1.0);
        assertThat(s.get("islandLost")).isEqualTo(1.0);
        assertThat(s.get("islandHandoff")).isEqualTo(1.0);
        assertThat(s.get("islandMoveFlag")).isEqualTo(1.0);
        assertThat(s.get("islandOwner")).isEqualTo(1.0);
        assertThat((Double) s.get("islandTickP99Ms")).isGreaterThan(5.0);
        assertThat(OpsOverviewService.metricsOf(s).keySet()).containsExactly(OpsMetrics.FIELDS);
    }

    @Test
    @DisplayName("임계치: 화면 지연 p95 ≥ 200ms · 빠른 길 ≥ 5ms · 재접속 성공률 < 95% (표본 20 이상만) · 섬 유실 > 0 → warn")
    void 임계치() {
        OpsThresholds t = OpsThresholds.DEFAULTS;
        Map<String, Object> m = new HashMap<>();
        m.put("islandRideLagP95Ms", 199.0);
        m.put("islandFastLagP95Ms", 4.9);
        m.put("islandResume", 95.0);
        m.put("islandResumeExpired", 5.0);
        m.put("islandLost", 0.0);
        List<Map<String, Object>> w = new ArrayList<>();
        Map<String, Object> n = OpsOverviewService.node(node(m), t, w);
        assertThat(w).isEmpty();
        assertThat((Map<String, Object>) n.get("levels")).containsEntry("islandRideLag", "ok").containsEntry("islandFastLag", "ok")
                .containsEntry("islandResume", "ok").containsEntry("islandLost", "ok");

        m.put("islandRideLagP95Ms", 200.0);
        m.put("islandFastLagP95Ms", 5.0);
        m.put("islandResume", 94.0);
        m.put("islandResumeExpired", 6.0);
        m.put("islandLost", 1.0);
        w.clear();
        n = OpsOverviewService.node(node(m), t, w);
        assertThat(codes(w)).containsExactly("warn:ISLAND_RIDE_LAG", "warn:ISLAND_FAST_LAG", "warn:ISLAND_RESUME_LOW", "warn:ISLAND_LOST");
        assertThat(n.get("status")).isEqualTo("warn");

        m.put("islandResume", 1.0); // 표본 적음 (1 + 6 < 20) → 판단 안 함
        w.clear();
        n = OpsOverviewService.node(node(m), t, w);
        assertThat((Map<String, Object>) n.get("levels")).doesNotContainKey("islandResume");

        OpsThresholds loose = new OpsThresholds(null, null, null, null, null, null, null, 500.0, 50.0, 0.5);
        w.clear();
        OpsOverviewService.node(node(m), loose, w);
        assertThat(codes(w)).containsExactly("warn:ISLAND_LOST");
        assertThat(new OpsThresholds(null, null, null, null, null, null, null, -1.0, Double.NaN, 0.0).islandRideLagWarnMs()).isEqualTo(200.0);
    }

    @Test
    @DisplayName("섬 소유자 합: 노드 합 1 이면 조용 · 2 이면 위험 ISLAND_TWO_OWNERS · 지표 없는 노드는 빼고 셈")
    void 소유자_합() {
        List<Map<String, Object>> nodes = new ArrayList<>();
        nodes.add(Map.of("metrics", Map.of("islandOwner", 1.0)));
        nodes.add(Map.of("metrics", Map.of("islandOwner", 0.0)));
        nodes.add(new HashMap<>(Map.of("ok", false)));
        List<Map<String, Object>> w = new ArrayList<>();
        OpsOverviewService.islandOwners(nodes, w);
        assertThat(w).isEmpty();

        nodes.add(Map.of("metrics", Map.of("islandOwner", 1.0)));
        OpsOverviewService.islandOwners(nodes, w);
        assertThat(codes(w)).containsExactly("critical:ISLAND_TWO_OWNERS");
    }
}

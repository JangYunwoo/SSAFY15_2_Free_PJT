package com.ssafy.seoulisland.vehicle;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.Map;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.config.GenerationProperties;
import com.ssafy.seoulisland.ops.WorkerPresence;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;

/**
 * 내 자동차 만들기 진입 화면 설정 (GET /api/v1/vehicle-creation/options).
 *
 * <p>worker 기록은 다른 테스트와 같은 컨테이너를 쓰므로 비우고 시작한다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class VehicleCreationOptionsApiTest {

    @Value("${local.server.port}")
    private int port;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private WorkerPresence presence;

    @Autowired
    private GenerationProperties generation;

    private ApiClient api;

    @BeforeEach
    void setUp() {
        api = new ApiClient(port);
        jdbc.update("DELETE FROM worker_heartbeats");
        jdbc.update("DELETE FROM vehicle_worker_capabilities");
    }

    @Test
    @DisplayName("worker 가 없으면 AI 는 쓸 수 없고, 비용은 생성 접수와 같은 서버 설정값이다")
    void worker_없음() {
        Res res = api.send("GET", "/api/v1/vehicle-creation/options", null, api.newSession());

        assertThat(res.status()).isEqualTo(200);
        assertThat(res.body()).containsEntry("flowEnabled", true);
        Map<String, Object> ai = res.child("ai");
        assertThat(ai).containsEntry("available", false)
                .containsEntry("costCoins", (int) generation.costCoins())
                .containsEntry("estimatedSeconds", 60);
        assertThat(ai).as("운영 상세는 내보내지 않는다").doesNotContainKeys("workers", "aliveWorkers", "reason");
        // AI 자동차 2단계 베타는 기본으로 꺼져 있다 (VEHICLE_AI_V2_ENABLED=false) — 기존 화면 그대로
        assertThat(res.child("ai").get("v2")).isEqualTo(Map.of("enabled", false, "modes", java.util.List.of()));
    }

    @Test
    @DisplayName("최근에 활동한 worker 가 있으면 AI 를 쓸 수 있고, 오래 조용하면 다시 쓸 수 없다")
    void worker_생존() {
        presence.seen("creation-test-worker", WorkerPresence.Action.IDLE, null);
        String session = api.newSession();

        assertThat(api.send("GET", "/api/v1/vehicle-creation/options", null, session).child("ai")).containsEntry("available", false);
        com.ssafy.seoulisland.support.GenerationFixtures.ready(api);

        assertThat(api.send("GET", "/api/v1/vehicle-creation/options", null, session).child("ai"))
                .containsEntry("available", true);

        jdbc.update("UPDATE vehicle_worker_capabilities SET last_seen_at = now() - interval '10 minutes'");
        assertThat(api.send("GET", "/api/v1/vehicle-creation/options", null, session).child("ai"))
                .containsEntry("available", false);
    }

    @Test
    @DisplayName("로그인 세션이 없으면 401")
    void 세션_없음() {
        assertThat(api.send("GET", "/api/v1/vehicle-creation/options", null, null).status()).isEqualTo(401);
    }

    @Test
    @DisplayName("설정을 비우면 새 화면 켜짐 · 60초, 끄면 false 그대로")
    void 설정_기본값() {
        assertThat(new VehicleCreationProperties(null, null))
                .isEqualTo(new VehicleCreationProperties(true, Duration.ofSeconds(60)));
        assertThat(new VehicleCreationProperties(false, Duration.ZERO).flowEnabled()).isFalse();
        assertThat(new VehicleCreationProperties(false, Duration.ZERO).estimatedTime()).isEqualTo(Duration.ofSeconds(60));
    }
}

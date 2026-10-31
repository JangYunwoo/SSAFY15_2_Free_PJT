package com.ssafy.seoulisland.ops.role;

import static org.assertj.core.api.Assertions.assertThat;

import com.ssafy.seoulisland.duckboat.DuckboatService;
import com.ssafy.seoulisland.racing.league.RacingRoomService;
import com.ssafy.seoulisland.racing.multi.KartRoomService;
import com.ssafy.seoulisland.soccer.SoccerService;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;
import com.ssafy.seoulisland.survival.BattleService;
import com.ssafy.seoulisland.survival.SurvivalService;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.ApplicationContext;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

/**
 * 역할별 Spring context (1번 작업 필수 자동 테스트): 있어야 할 Bean · 없어야 할 Bean · 예약 작업 관문 · 잘못된 노드 요청.
 * 통합 모드 회귀는 다른 모든 SpringBootTest 가 APP_ROLES 없이 돌아 함께 확인한다.
 */
class AppRoleContextTest {

    static final List<Class<?>> ARENA = List.of(SoccerService.class, SurvivalService.class, BattleService.class,
            DuckboatService.class);
    static final List<Class<?>> RACING = List.of(KartRoomService.class, RacingRoomService.class);

    static void present(ApplicationContext ctx, List<Class<?>> types, boolean expected) {
        for (Class<?> t : types) {
            assertThat(ctx.getBeanNamesForType(t)).as(t.getSimpleName()).hasSize(expected ? 1 : 0);
        }
    }

    @Nested
    @SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = "app.roles=arena")
    @ActiveProfiles("test")
    @ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
    class Arena {
        @Autowired
        ApplicationContext ctx;
        @Autowired
        MainJobGate gate;
        @Value("${local.server.port}")
        int port;

        @Test
        @DisplayName("arena 노드: 축구 · 서바이벌 · 배틀 · 오리배만, 카트 · 레이싱 방 없음, 예약 작업 안 돎")
        void arena() {
            present(ctx, ARENA, true);
            present(ctx, RACING, false);
            assertThat(gate.enabled()).isFalse();
            AtomicInteger ran = new AtomicInteger();
            assertThat(gate.runExclusive("test-job", ran::incrementAndGet)).isFalse();
            assertThat(ran).hasValue(0);

            ApiClient api = new ApiClient(port);
            assertThat(api.send("GET", "/api/v1/kart-rooms", null, null).status()).isEqualTo(421);
            assertThat(api.send("GET", "/api/v1/lottery", null, null).status()).isEqualTo(421);
            assertThat(api.send("GET", "/actuator/health/role", null, null).status()).isEqualTo(200);
        }
    }

    @Nested
    @SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = "app.roles=racing")
    @ActiveProfiles("test")
    @ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
    class Racing {
        @Autowired
        ApplicationContext ctx;
        @Autowired
        MainJobGate gate;
        @Value("${local.server.port}")
        int port;

        @Test
        @DisplayName("racing 노드: 카트 · 레이싱 방만, arena 방 없음, 예약 작업 안 돎")
        void racing() {
            present(ctx, RACING, true);
            present(ctx, ARENA, false);
            assertThat(gate.enabled()).isFalse();
            assertThat(new ApiClient(port).send("GET", "/api/v1/soccer/rooms", null, null).status()).isEqualTo(421);
        }
    }

    @Nested
    @SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = "app.roles=main")
    @ActiveProfiles("test")
    @ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
    class Main {
        @Autowired
        ApplicationContext ctx;
        @Autowired
        MainJobGate gate;
        @Value("${local.server.port}")
        int port;

        @Test
        @DisplayName("main 노드: 게임방 Bean 없음, 예약 작업 돎, 게임방 경로 421")
        void main() {
            present(ctx, ARENA, false);
            present(ctx, RACING, false);
            assertThat(gate.enabled()).isTrue();
            AtomicInteger ran = new AtomicInteger();
            assertThat(gate.runExclusive("test-job-main", ran::incrementAndGet)).isTrue();
            assertThat(ran).hasValue(1);
            assertThat(new ApiClient(port).send("GET", "/api/v1/survival/rankings", null, null).status()).isEqualTo(421);
        }
    }
}

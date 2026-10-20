package com.ssafy.seoulisland.ops;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.doThrow;

import java.sql.SQLException;

import javax.sql.DataSource;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;

import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;

/**
 * 필수 의존성이 죽었을 때의 health (8/12).
 *
 * <p>오브젝트 스토리지 컨테이너를 일부러 붙이지 않는다. 테스트 설정의 스토리지 주소
 * ({@code localhost:19000})에는 아무도 없으므로 실제 연결 실패가 난다.
 *
 * <p>DB 장애는 컨테이너를 내리면 다른 테스트가 함께 죽으므로, 실제 DataSource 를 감싸
 * 이 테스트 동안만 연결을 실패시킨다. 스파이는 테스트마다 초기화된다.
 *
 * <p>확인하는 것은 한 가지 원칙이다. <b>의존성 장애는 readiness 를 내리고 liveness 는 건드리지
 * 않는다.</b> liveness 가 DB 를 따라 내려가면 오케스트레이터가 멀쩡한 프로세스를 계속 재시작한다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class DependencyOutageHealthTest {

    @Value("${local.server.port}")
    private int port;

    @MockitoSpyBean
    private DataSource dataSource;

    @Autowired
    private OpsMonitor monitor;

    private ApiClient api() {
        return new ApiClient(port);
    }

    @Test
    @DisplayName("스토리지에 닿지 못하면 readiness 503, liveness 는 200")
    void 스토리지_장애() {
        Res readiness = api().send("GET", "/actuator/health/readiness", null, null);
        Res liveness = api().send("GET", "/actuator/health/liveness", null, null);

        assertThat(readiness.status()).isEqualTo(503);
        assertThat(readiness.body()).containsEntry("status", "DOWN");
        assertThat(liveness.status()).isEqualTo(200);
        assertThat(liveness.body()).containsEntry("status", "UP");
    }

    @Test
    @DisplayName("DB 연결이 실패하면 readiness 503, liveness 는 200")
    void DB_연결_실패() throws SQLException {
        doThrow(new SQLException("connection refused (테스트)")).when(dataSource).getConnection();

        Res readiness = api().send("GET", "/actuator/health/readiness", null, null);
        Res liveness = api().send("GET", "/actuator/health/liveness", null, null);

        assertThat(readiness.status()).isEqualTo(503);
        assertThat(readiness.body()).containsEntry("status", "DOWN");
        assertThat(liveness.status()).isEqualTo(200);
    }

    @Test
    @DisplayName("DB 가 죽어도 감시 스케줄러는 예외로 멈추지 않는다")
    void DB_장애에도_감시_계속() throws SQLException {
        doThrow(new SQLException("connection refused (테스트)")).when(dataSource).getConnection();

        monitor.scheduled();
    }
}

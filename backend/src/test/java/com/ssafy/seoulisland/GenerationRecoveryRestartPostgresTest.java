package com.ssafy.seoulisland;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.MethodOrderer;
import org.junit.jupiter.api.Order;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestMethodOrder;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.GenerationFixtures;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;

/**
 * 첫 테스트 뒤 서버를 실제로 내리고, 새 서버에서 같은 세션으로 생성 작업을 복구한다.
 *
 * <p>복구의 정본은 서버 메모리나 브라우저가 아니라 DB 다. 진행 중 작업과 저장하지 않은 성공
 * 결과 모두 재시작 뒤에 같은 jobId 로 돌아와야 하고, 성공 결과는 새로 서명한 미리보기 주소를 받는다.
 */
@Tag("postgres")
@TestMethodOrder(MethodOrderer.OrderAnnotation.class)
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class GenerationRecoveryRestartPostgresTest {

    private static final String RECOVERABLE = "/api/v1/generation-jobs/recoverable";

    @LocalServerPort
    int port;

    @Autowired
    JdbcTemplate jdbc;

    static String activeSession;
    static String activeJobId;
    static String succeededSession;
    static String succeededJobId;

    @Test
    @Order(1)
    @DirtiesContext(methodMode = DirtiesContext.MethodMode.AFTER_METHOD)
    @DisplayName("재시작 전: 진행 중 작업과 저장하지 않은 성공 작업을 만든다")
    void 재시작_전_작업_생성() {
        ApiClient api = new ApiClient(port);
        GenerationFixtures fixtures = new GenerationFixtures(api, jdbc);

        succeededSession = api.newSession();
        succeededJobId = fixtures.succeededJob(succeededSession);

        activeSession = api.newSession();
        activeJobId = fixtures.queueJob(activeSession);
        jdbc.update("UPDATE generation_jobs SET status = 'GENERATING', progress_percent = 55 WHERE id = ?::uuid",
                activeJobId);

        assertThat(api.send("GET", RECOVERABLE, null, activeSession).body().get("jobId")).isEqualTo(activeJobId);
        assertThat(api.send("GET", RECOVERABLE, null, succeededSession).body().get("jobId")).isEqualTo(succeededJobId);
    }

    @Test
    @Order(2)
    @DisplayName("재시작 후: 같은 세션으로 같은 작업과 결과를 되찾는다")
    void 재시작_후_복구() {
        ApiClient api = new ApiClient(port);

        Res active = api.send("GET", RECOVERABLE, null, activeSession);
        assertThat(active.status()).isEqualTo(200);
        assertThat(active.body().get("jobId")).isEqualTo(activeJobId);
        assertThat(active.body().get("status")).isEqualTo("GENERATING");
        assertThat(((Number) active.body().get("progressPercent")).intValue()).isEqualTo(55);

        Res succeeded = api.send("GET", RECOVERABLE, null, succeededSession);
        assertThat(succeeded.status()).isEqualTo(200);
        assertThat(succeeded.body().get("jobId")).isEqualTo(succeededJobId);
        assertThat(succeeded.body().get("status")).isEqualTo("SUCCEEDED");
        assertThat((String) succeeded.child("artifact").get("previewUrl")).isNotBlank();
    }
}

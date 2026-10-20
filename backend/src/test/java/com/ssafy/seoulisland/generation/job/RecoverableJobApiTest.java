package com.ssafy.seoulisland.generation.job;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.GenerationFixtures;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;

/**
 * 차고를 다시 열었을 때 이어서 보여 줄 작업 (GET /api/v1/generation-jobs/recoverable).
 *
 * <p>브라우저는 jobId 를 들고 있지 않는다. 새로고침·재로그인 뒤 복구의 정본은 서버 DB 다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class RecoverableJobApiTest {

    private static final String RECOVERABLE = "/api/v1/generation-jobs/recoverable";

    @Value("${local.server.port}")
    private int port;

    @Autowired
    private JdbcTemplate jdbc;

    private ApiClient api;
    private GenerationFixtures fixtures;

    private ApiClient api() {
        if (api == null) {
            api = new ApiClient(port);
            fixtures = new GenerationFixtures(api, jdbc);
        }
        return api;
    }

    private GenerationFixtures fixtures() {
        api();
        return fixtures;
    }

    @Test
    @DisplayName("작업을 한 번도 안 만든 사용자는 204 다")
    void 작업_없으면_204() {
        Res res = recoverable(api().newSession());

        assertThat(res.status()).isEqualTo(204);
    }

    @Test
    @DisplayName("진행 중 작업을 같은 jobId 로 돌려준다")
    void 진행중_작업_복구() {
        String session = api().newSession();
        String jobId = fixtures().queueJob(session);
        jdbc.update("UPDATE generation_jobs SET status = 'GENERATING', progress_percent = 40 WHERE id = ?::uuid", jobId);

        Res res = recoverable(session);

        assertThat(res.status()).isEqualTo(200);
        assertThat(res.body().get("jobId")).isEqualTo(jobId);
        assertThat(res.body().get("status")).isEqualTo("GENERATING");
        assertThat(((Number) res.body().get("progressPercent")).intValue()).isEqualTo(40);
    }

    @Test
    @DisplayName("취소를 요청한 실행 중 작업도 끝날 때까지는 진행 중으로 돌려준다")
    void 취소요청_중인_작업도_복구() {
        String session = api().newSession();
        String jobId = fixtures().queueJob(session);
        jdbc.update("UPDATE generation_jobs SET status = 'GENERATING' WHERE id = ?::uuid", jobId);
        api().send("POST", "/api/v1/generation-jobs/" + jobId + "/cancel", null, session);

        Res res = recoverable(session);

        assertThat(res.body().get("jobId")).isEqualTo(jobId);
        assertThat(res.body().get("cancelRequested")).isEqualTo(true);
    }

    @Test
    @DisplayName("성공했지만 아직 저장하지 않은 결과는 새 미리보기 주소와 함께 돌려준다")
    void 미저장_성공_복구() {
        String session = api().newSession();
        String jobId = fixtures().succeededJob(session);

        Res res = recoverable(session);

        assertThat(res.status()).isEqualTo(200);
        assertThat(res.body().get("jobId")).isEqualTo(jobId);
        assertThat(res.body().get("status")).isEqualTo("SUCCEEDED");
        assertThat(res.child("artifact").get("validationStatus")).isEqualTo("PASSED");
        assertThat((String) res.child("artifact").get("previewUrl")).isNotBlank();
        assertThat(res.child("artifact").get("previewUrlExpiresAt")).isNotNull();
    }

    @Test
    @DisplayName("복구한 성공 결과는 그대로 저장할 수 있고, 저장한 뒤에는 더 이상 복구 대상이 아니다")
    void 복구후_저장하면_제외() {
        String session = api().newSession();
        String jobId = (String) recoverableAfter(session, fixtures().succeededJob(session)).get("jobId");

        Res saved = api().sendWithHeaders("POST", "/api/v1/generation-jobs/" + jobId + "/save", null,
                Map.of("Idempotency-Key", UUID.randomUUID().toString(), "Cookie", session));

        assertThat(saved.status()).isEqualTo(201);
        assertThat(recoverable(session).status()).isEqualTo(204);
    }

    @Test
    @DisplayName("최근 FAILED 작업은 실패 이유와 함께 돌려준다")
    void 실패_작업_복구() {
        String session = api().newSession();
        String jobId = fixtures().queueJob(session);
        fixtures().markFailed(jobId);

        Res res = recoverable(session);

        assertThat(res.status()).isEqualTo(200);
        assertThat(res.body().get("jobId")).isEqualTo(jobId);
        assertThat(res.body().get("status")).isEqualTo("FAILED");
        assertThat(res.body().get("errorCode")).isEqualTo("WORKER_CRASHED");
        assertThat(res.body().get("errorMessage")).isNotNull();
    }

    @Test
    @DisplayName("최근 TIMEOUT 작업도 돌려준다")
    void TIMEOUT_작업_복구() {
        String session = api().newSession();
        String jobId = fixtures().queueJob(session);
        fixtures().markTerminal(jobId, "TIMEOUT");

        Res res = recoverable(session);

        assertThat(res.body().get("jobId")).isEqualTo(jobId);
        assertThat(res.body().get("status")).isEqualTo("TIMEOUT");
    }

    @Test
    @DisplayName("하루가 지난 실패는 다시 띄우지 않는다")
    void 오래된_실패는_제외() {
        String session = api().newSession();
        String jobId = fixtures().queueJob(session);
        fixtures().markFailed(jobId);
        jdbc.update("UPDATE generation_jobs SET finished_at = now() - interval '25 hours' WHERE id = ?::uuid", jobId);

        assertThat(recoverable(session).status()).isEqualTo(204);
    }

    @Test
    @DisplayName("사용자가 취소한 작업은 복구하지 않는다")
    void 취소된_작업은_제외() {
        String session = api().newSession();
        String jobId = fixtures().queueJob(session);
        api().send("POST", "/api/v1/generation-jobs/" + jobId + "/cancel", null, session);

        assertThat(recoverable(session).status()).isEqualTo(204);
    }

    @Test
    @DisplayName("가장 최근 결과가 취소면 그 전의 실패를 거슬러 올라가 보여 주지 않는다")
    void 최근이_취소면_이전_실패도_제외() {
        String session = api().newSession();
        String failed = fixtures().queueJob(session);
        fixtures().markFailed(failed);
        jdbc.update("UPDATE generation_jobs SET finished_at = now() - interval '1 minute' WHERE id = ?::uuid", failed);
        String cancelled = fixtures().queueJob(session);
        api().send("POST", "/api/v1/generation-jobs/" + cancelled + "/cancel", null, session);

        assertThat(recoverable(session).status()).isEqualTo(204);
    }

    @Test
    @DisplayName("남의 작업은 어떤 상태여도 내 복구 결과에 나오지 않는다")
    void 타인_작업_미노출() {
        String owner = api().newSession();
        String stranger = api().newSession();
        String active = fixtures().queueJob(owner);

        assertThat(recoverable(stranger).status()).isEqualTo(204);

        fixtures().markFailed(active);
        assertThat(recoverable(stranger).status()).isEqualTo(204);
        assertThat(recoverable(owner).body().get("jobId")).isEqualTo(active);
    }

    @Test
    @DisplayName("진행 중 작업이 있으면 더 늦게 끝난 실패보다 먼저 돌려준다")
    void 진행중_작업이_우선() {
        String session = api().newSession();
        String failed = fixtures().queueJob(session);
        fixtures().markFailed(failed);
        String active = fixtures().queueJob(session);
        // 진행 중 작업이 만들어진 뒤에 끝난 실패여도 진행 중 작업이 이긴다
        jdbc.update("UPDATE generation_jobs SET finished_at = now() + interval '1 minute' WHERE id = ?::uuid", failed);

        Res res = recoverable(session);

        assertThat(res.body().get("jobId")).isEqualTo(active);
    }

    @Test
    @DisplayName("다시 시도한 작업은 같은 jobId 로 진행 중 복구된다")
    void 재시도한_작업_복구() {
        String session = api().newSession();
        String jobId = fixtures().queueJob(session);
        fixtures().markFailed(jobId);
        api().send("POST", "/api/v1/generation-jobs/" + jobId + "/retry", null, session);

        Res res = recoverable(session);

        assertThat(res.body().get("jobId")).isEqualTo(jobId);
        assertThat(res.body().get("status")).isEqualTo("QUEUED");
    }

    @Test
    @DisplayName("로그인하지 않으면 401 이다")
    void 비로그인은_401() {
        assertThat(recoverable(null).status()).isEqualTo(401);
    }

    private Res recoverable(String session) {
        return api().send("GET", RECOVERABLE, null, session);
    }

    private Map<String, Object> recoverableAfter(String session, String expectedJobId) {
        Res res = recoverable(session);
        assertThat(res.body().get("jobId")).isEqualTo(expectedJobId);
        return res.body();
    }
}

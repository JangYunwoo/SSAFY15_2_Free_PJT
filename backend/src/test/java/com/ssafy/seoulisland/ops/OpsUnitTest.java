package com.ssafy.seoulisland.ops;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.slf4j.MDC;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.servlet.HandlerMapping;

import com.ssafy.seoulisland.generation.worker.WorkerAuthFilter;
import com.ssafy.seoulisland.ops.logging.JobMdcInterceptor;
import com.ssafy.seoulisland.ops.logging.LogMasker;
import com.ssafy.seoulisland.ops.logging.MaskingMessageConverter;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.LoggerContext;
import ch.qos.logback.classic.spi.LoggingEvent;

/** 컨테이너 없이 도는 운영 기반 단위 테스트 (8/12). */
class OpsUnitTest {

    @AfterEach
    void MDC_비우기() {
        MDC.clear();
    }

    // --- 민감정보 마스킹 ----------------------------------------------------

    @Test
    @DisplayName("비밀번호·secret·토큰·키·쿠키 값을 가린다")
    void 키_값_마스킹() {
        String masked = LogMasker.mask(
                "password=p@ss1 \"secretKey\":\"s3cr3t\" X-Worker-Secret: wsecret X-Lease-Token: lt-123 "
                        + "leaseToken=abc STORAGE_SECRET_KEY=sk access-key=ak Cookie: SESSION=sess-1 "
                        + "Authorization: Bearer eyJhbGciOi.payload.sig");

        assertThat(masked).doesNotContain("p@ss1", "s3cr3t", "wsecret", "lt-123", "=abc", "=sk", "=ak",
                "sess-1", "eyJhbGciOi");
        assertThat(masked).contains("password=****", "\"secretKey\":\"****", "X-Lease-Token: ****");
    }

    @Test
    @DisplayName("presigned URL 의 서명·자격 증명, 원본 이미지 바이트, 이메일을 가린다")
    void URL_이미지_이메일_마스킹() {
        String blob = "A".repeat(500);
        String masked = LogMasker.mask(
                "GET https://bucket.s3/uploads/source/x.png?X-Amz-Credential=AKIA%2F20261020&X-Amz-Signature=abcd1234 "
                        + "body=data:image/jpeg;base64,/9j/4AAQSkZJRg== raw=" + blob + " user=hong.gildong@example.com");

        assertThat(masked).doesNotContain("AKIA", "abcd1234", "/9j/4AAQ", blob, "hong.gildong");
        assertThat(masked).contains("X-Amz-Signature=****", "data:<omitted>", "<binary omitted>", "****@example.com");
    }

    @Test
    @DisplayName("일반 운영 로그는 그대로 둔다")
    void 일반_로그_유지() {
        String line = "event=job_failed jobId=3f2b1c9e-0000-4000-8000-000000000000 status=FAILED worker=gpu-01 "
                + "reason=GLB_VALIDATION_FAILED durationMs=51002 requestId=abc-123";

        assertThat(LogMasker.mask(line)).isEqualTo(line);
        assertThat(LogMasker.mask(null)).isNull();
    }

    @Test
    @DisplayName("평문 로그 변환기는 포맷된 메시지(인자 포함)를 가린다")
    void 메시지_변환기() {
        LoggingEvent event = new LoggingEvent("x", new LoggerContext().getLogger("t"), Level.WARN,
                "login password={} ok", null, new Object[] {"hunter2"});
        MaskingMessageConverter converter = new MaskingMessageConverter();

        assertThat(converter.convert(event)).isEqualTo("login password=**** ok");
    }

    // --- 필수 환경 변수 ----------------------------------------------------

    private static MockEnvironment complete() {
        return new MockEnvironment()
                .withProperty("spring.datasource.url", "jdbc:postgresql://db:5432/seoulisland")
                .withProperty("spring.datasource.username", "seoulisland")
                .withProperty("spring.datasource.password", "real-db-password")
                .withProperty("app.storage.endpoint", "https://s3.example")
                .withProperty("app.storage.bucket", "seoulisland")
                .withProperty("app.storage.access-key", "real-access")
                .withProperty("app.storage.secret-key", "real-secret")
                .withProperty("app.worker.credentials", "gpu-01:real-worker-secret")
                .withProperty("app.analytics.actor-secret", "real-actor-secret");
    }

    @Test
    @DisplayName("다 채워져 있으면 엄격 모드에서도 통과")
    void 환경변수_정상() {
        MockEnvironment env = complete();
        env.setActiveProfiles("prod");

        assertThat(RequiredConfigValidator.validate(env)).isEmpty();
    }

    @Test
    @DisplayName("prod 에서 필수 값이 비면 빠진 것을 모두 환경 변수 이름으로 알리며 기동을 멈춘다")
    void 환경변수_누락_prod() {
        MockEnvironment env = complete()
                .withProperty("spring.datasource.password", "")
                .withProperty("app.storage.secret-key", " ")
                .withProperty("app.worker.credentials", "");
        env.setActiveProfiles("prod");

        assertThatThrownBy(() -> RequiredConfigValidator.validate(env))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("DB_PASSWORD(비어 있음)")
                .hasMessageContaining("STORAGE_SECRET_KEY(비어 있음)")
                .hasMessageContaining("WORKER_CREDENTIALS(비어 있음)")
                .message().doesNotContain("real-");
    }

    @Test
    @DisplayName(".env.example 의 예시값을 그대로 쓰면 막는다")
    void 환경변수_예시값() {
        MockEnvironment env = complete()
                .withProperty("spring.datasource.password", "change-me")
                .withProperty("app.worker.credentials", "gpu-01:change-me");
        env.setProperty("app.ops.strict-config", "true");

        assertThatThrownBy(() -> RequiredConfigValidator.validate(env))
                .hasMessageContaining("DB_PASSWORD(예시값)")
                .hasMessageContaining("WORKER_CREDENTIALS(");
    }

    @Test
    @DisplayName("worker 자격 증명 중 하나라도 예시값이면 진짜 값이 섞여 있어도 막는다")
    void 워커_자격증명_섞인_예시값() {
        MockEnvironment env = complete()
                .withProperty("app.worker.credentials", "real:real-worker-secret,local-gpu:change-me");
        env.setActiveProfiles("prod");

        assertThatThrownBy(() -> RequiredConfigValidator.validate(env))
                .hasMessageContaining("WORKER_CREDENTIALS(");
        assertThat(RequiredConfigValidator.hasValidWorkerCredential("a:secret-1, b:secret-2,")).isTrue();
        assertThat(RequiredConfigValidator.hasValidWorkerCredential("a:secret-1,broken")).isFalse();
        assertThat(RequiredConfigValidator.hasValidWorkerCredential(" , ")).isFalse();
    }

    @Test
    @DisplayName("분석 모듈이 없거나 꺼져 있으면 분석 비밀값은 요구하지 않는다")
    void 분석_꺼짐() {
        MockEnvironment env = complete().withProperty("app.analytics.actor-secret", "");
        assertThat(RequiredConfigValidator.problems(env)).as("모듈 없음").isEmpty();

        env.withProperty("app.analytics.enabled", "false");
        assertThat(RequiredConfigValidator.problems(env)).as("꺼짐").isEmpty();
        assertThat(RequiredConfigValidator.problems(env.withProperty("app.analytics.enabled", "true")))
                .containsExactly("ANALYTICS_ACTOR_SECRET(비어 있음)");
    }

    @Test
    @DisplayName("보이스를 켰을 때만 LiveKit 주소·키를 요구하고 값은 메시지에 싣지 않는다")
    void 보이스_설정() {
        MockEnvironment env = complete();
        assertThat(RequiredConfigValidator.problems(env)).as("꺼짐(기본)").isEmpty();

        env.withProperty("app.voice.enabled", "true").withProperty("app.voice.api-secret", "real-voice-secret");
        env.setActiveProfiles("prod");
        assertThatThrownBy(() -> RequiredConfigValidator.validate(env))
                .hasMessageContaining("LIVEKIT_URL(비어 있음)")
                .hasMessageContaining("LIVEKIT_API_KEY(비어 있음)")
                .message().doesNotContain("LIVEKIT_API_SECRET").doesNotContain("real-voice-secret");
    }

    @Test
    @DisplayName("로컬(엄격 모드 아님)에서는 빠져도 경고만 하고 기동한다")
    void 환경변수_누락_로컬() {
        MockEnvironment env = new MockEnvironment();
        env.setActiveProfiles("local");

        List<String> problems = RequiredConfigValidator.validate(env);

        assertThat(problems).contains("DB_PASSWORD(비어 있음)", "WORKER_CREDENTIALS(비어 있음)");
    }

    // --- 로그 문맥 ---------------------------------------------------------

    @Test
    @DisplayName("경로의 jobId 와 인증된 workerId 를 로그 문맥에 넣고, 끝나면 지운다")
    void 로그_문맥_인터셉터() {
        String jobId = UUID.randomUUID().toString();
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setAttribute(HandlerMapping.URI_TEMPLATE_VARIABLES_ATTRIBUTE, Map.of("jobId", jobId));
        request.setAttribute(WorkerAuthFilter.WORKER_ID_ATTRIBUTE, "gpu-01");
        JobMdcInterceptor interceptor = new JobMdcInterceptor();

        interceptor.preHandle(request, new MockHttpServletResponse(), new Object());
        assertThat(MDC.get("jobId")).isEqualTo(jobId);
        assertThat(MDC.get("workerId")).isEqualTo("gpu-01");

        interceptor.afterCompletion(request, new MockHttpServletResponse(), new Object(), null);
        assertThat(MDC.get("jobId")).isNull();
        assertThat(MDC.get("workerId")).isNull();
    }

    @Test
    @DisplayName("UUID 가 아닌 경로 값은 로그 문맥에 넣지 않는다 (로그 위조 방지)")
    void 로그_문맥_위조_차단() {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setAttribute(HandlerMapping.URI_TEMPLATE_VARIABLES_ATTRIBUTE,
                Map.of("jobId", "x\nlevel=ERROR fake=1"));

        new JobMdcInterceptor().preHandle(request, new MockHttpServletResponse(), new Object());

        assertThat(MDC.get("jobId")).isNull();
    }

    // --- 기준값 ------------------------------------------------------------

    @Test
    @DisplayName("감시 기준값이 비거나 0 이하면 기본값을 쓴다")
    void 기준값_기본() {
        OpsProperties defaults = new OpsProperties(null, java.time.Duration.ZERO, java.time.Duration.ofSeconds(-1));

        assertThat(defaults.workerStaleAfter()).hasMinutes(2);
        assertThat(defaults.queueStaleAfter()).hasMinutes(10);
        assertThat(defaults.runningStaleAfter()).hasMinutes(15);
    }
}

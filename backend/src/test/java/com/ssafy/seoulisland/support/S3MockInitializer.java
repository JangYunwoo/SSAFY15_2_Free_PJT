package com.ssafy.seoulisland.support;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Map;

import org.springframework.context.ApplicationContextInitializer;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.core.env.MapPropertySource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.utility.DockerImageName;

/**
 * 테스트용 S3 호환 Object Storage 를 띄우고 접속 정보를 주입한다.
 *
 * <p>compose 와 같은 이미지를 쓴다. MinIO 는 공개 레지스트리에서 익명으로 받을 수 없어
 * S3Mock 으로 대체했다 (ERROR_LOG ERR-20261019-009).
 *
 * <p>S3Mock 은 서명을 검증하지 않는다. 그래서 오히려 이 테스트가 의미가 있다 —
 * 스토리지가 막아 주지 않는 상황에서도 <b>서버의 finalize 재검증</b>이 크기·checksum·형식
 * 위조를 잡아내는지 확인할 수 있다. 운영의 실제 S3 는 서명 검증이 한 겹 더 있다.
 */
public class S3MockInitializer implements ApplicationContextInitializer<ConfigurableApplicationContext> {

    public static final String BUCKET = "seoulisland-test";

    private static final GenericContainer<?> S3 = start();

    private static GenericContainer<?> start() {
        GenericContainer<?> container = new GenericContainer<>(DockerImageName.parse("adobe/s3mock:5.2.3"))
                .withExposedPorts(9090)
                .waitingFor(Wait.forListeningPort())
                .withStartupTimeout(Duration.ofMinutes(5));
        container.start();
        createBucket(endpoint(container));
        return container;
    }

    private static String endpoint(GenericContainer<?> container) {
        return "http://" + container.getHost() + ":" + container.getMappedPort(9090);
    }

    /** S3Mock 의 initialBuckets 환경 변수는 이 버전에서 동작하지 않아 S3 API 로 직접 만든다. */
    private static void createBucket(String endpoint) {
        try {
            HttpResponse<Void> response = HttpClient.newHttpClient().send(
                    HttpRequest.newBuilder(URI.create(endpoint + "/" + BUCKET))
                            .PUT(HttpRequest.BodyPublishers.noBody())
                            .timeout(Duration.ofSeconds(30))
                            .build(),
                    HttpResponse.BodyHandlers.discarding());
            if (response.statusCode() >= 300) {
                throw new IllegalStateException("테스트 버킷을 만들지 못했습니다: " + response.statusCode());
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException(e);
        } catch (Exception e) {
            throw new IllegalStateException("테스트 버킷을 만들지 못했습니다", e);
        }
    }

    @Override
    public void initialize(ConfigurableApplicationContext context) {
        String endpoint = endpoint(S3);
        context.getEnvironment().getPropertySources().addFirst(new MapPropertySource(
                "testcontainers-s3",
                Map.of(
                        "app.storage.endpoint", endpoint,
                        "app.storage.public-endpoint", endpoint,
                        "app.storage.bucket", BUCKET)));
    }
}

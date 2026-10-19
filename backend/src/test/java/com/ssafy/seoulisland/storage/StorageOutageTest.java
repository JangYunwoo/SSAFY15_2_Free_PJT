package com.ssafy.seoulisland.storage;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.net.URI;
import java.time.Duration;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.core.client.config.ClientOverrideConfiguration;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.S3Configuration;
import software.amazon.awssdk.services.s3.presigner.S3Presigner;

/**
 * 스토리지가 죽었을 때.
 *
 * <p>여기서 가르는 것은 "파일이 없다"와 "저장소가 없다"이다. 둘을 같은 500 으로 묶으면
 * 클라이언트가 재시도할지 포기할지 정할 수 없다 (ERROR_LOG ERR-20261019-017).
 *
 * <p>아무도 듣고 있지 않은 포트를 향하게 해서 실제 연결 실패를 만든다. 모의 객체로
 * 예외를 던지면 AWS SDK 가 실제로 어떤 예외를 주는지는 검증되지 않는다 — 그 부분이
 * 바로 조용히 깨질 수 있는 지점이다.
 */
class StorageOutageTest {

    /** 비어 있을 가능성이 높은 포트. 연결 자체가 거부되어야 한다. */
    private static final URI DEAD = URI.create("http://127.0.0.1:1");

    private final StorageProperties properties = new StorageProperties(
            DEAD.toString(), DEAD.toString(), "ap-northeast-2", "test-bucket", "ak", "sk", true,
            "sources/", "results/", "thumbnails/",
            Duration.ofMinutes(10), Duration.ofMinutes(10));

    private ObjectStorage storage() {
        S3Client client = S3Client.builder()
                .endpointOverride(DEAD)
                .region(Region.of(properties.region()))
                .credentialsProvider(StaticCredentialsProvider.create(
                        AwsBasicCredentials.create(properties.accessKey(), properties.secretKey())))
                .serviceConfiguration(S3Configuration.builder().pathStyleAccessEnabled(true).build())
                .overrideConfiguration(ClientOverrideConfiguration.builder()
                        .apiCallTimeout(Duration.ofSeconds(5))
                        .build())
                .build();
        S3Presigner presigner = S3Presigner.builder()
                .endpointOverride(DEAD)
                .region(Region.of(properties.region()))
                .credentialsProvider(StaticCredentialsProvider.create(
                        AwsBasicCredentials.create(properties.accessKey(), properties.secretKey())))
                .serviceConfiguration(S3Configuration.builder().pathStyleAccessEnabled(true).build())
                .build();
        return new S3ObjectStorage(client, presigner, properties);
    }

    @Test
    @DisplayName("스토리지에 닿지 못하면 '없는 파일'이 아니라 '없는 저장소'로 알린다")
    void 연결_실패는_전용_예외() {
        ObjectStorage storage = storage();
        String key = storage.sourceKey(UUID.randomUUID(), UUID.randomUUID(), "png");

        assertThatThrownBy(() -> storage.head(key))
                .isInstanceOf(ObjectStorageUnavailableException.class);
        assertThatThrownBy(() -> storage.read(key, 1024))
                .isInstanceOf(ObjectStorageUnavailableException.class);
        assertThatThrownBy(() -> storage.write(key, new byte[] {1, 2, 3}, "image/png"))
                .isInstanceOf(ObjectStorageUnavailableException.class);
        assertThatThrownBy(() -> storage.delete(key))
                .isInstanceOf(ObjectStorageUnavailableException.class);
    }

    @Test
    @DisplayName("그 예외는 503 으로 번역되어 재시도해도 된다고 알려 준다")
    void 전용_예외는_503() {
        assertThat(com.ssafy.seoulisland.global.error.ErrorCode.STORAGE_UNAVAILABLE.status().value())
                .isEqualTo(503);
    }

    @Test
    @DisplayName("서명 발급은 네트워크를 쓰지 않으므로 스토리지가 죽어도 된다")
    void 서명은_스토리지_없이도_발급된다() {
        // presign 이 네트워크를 타면 스토리지 장애가 업로드 시작까지 막는다.
        // 지금 구조에서는 서명만 먼저 주고, 실제 전송은 클라이언트가 직접 한다.
        ObjectStorage storage = storage();
        String key = storage.sourceKey(UUID.randomUUID(), UUID.randomUUID(), "png");

        URI url = storage.presignDownload(key, Duration.ofMinutes(5));

        assertThat(url.toString()).contains(key);
    }
}

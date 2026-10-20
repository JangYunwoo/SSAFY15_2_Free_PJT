package com.ssafy.seoulisland.ops.health;

import java.time.Duration;

import org.springframework.boot.health.contributor.AbstractHealthIndicator;
import org.springframework.boot.health.contributor.Health;
import org.springframework.stereotype.Component;

import com.ssafy.seoulisland.storage.StorageProperties;

import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.HeadBucketRequest;

/**
 * 오브젝트 스토리지 연결 (health 이름 {@code objectStorage}).
 *
 * <p>버킷에 HEAD 한 번을 보낸다. 업로드·미리보기·저장이 모두 이 버킷에 의존하므로
 * readiness 에 넣는다. 짧은 시간 제한을 둬서 스토리지가 응답하지 않을 때 health 요청까지
 * 같이 묶이지 않게 한다.
 *
 * <p>상세에는 버킷 이름만 싣는다. endpoint 주소·자격 증명·예외 메시지는 싣지 않는다
 * (메시지에 내부 주소가 섞일 수 있다). 예외 종류만 남겨 원인을 가늠하게 한다.
 */
@Component("objectStorageHealthIndicator")
public class ObjectStorageHealthIndicator extends AbstractHealthIndicator {

    static final Duration TIMEOUT = Duration.ofSeconds(3);

    private final S3Client s3;
    private final StorageProperties storage;

    public ObjectStorageHealthIndicator(S3Client s3, StorageProperties storage) {
        super("오브젝트 스토리지 상태 확인 실패");
        this.s3 = s3;
        this.storage = storage;
    }

    @Override
    protected void doHealthCheck(Health.Builder builder) {
        try {
            s3.headBucket(HeadBucketRequest.builder()
                    .bucket(storage.bucket())
                    .overrideConfiguration(o -> o.apiCallTimeout(TIMEOUT))
                    .build());
            builder.up().withDetail("bucket", storage.bucket());
        } catch (RuntimeException e) {
            builder.down()
                    .withDetail("bucket", storage.bucket())
                    .withDetail("error", e.getClass().getSimpleName());
        }
    }
}

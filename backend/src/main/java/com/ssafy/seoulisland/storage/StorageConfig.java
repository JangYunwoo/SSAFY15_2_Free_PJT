package com.ssafy.seoulisland.storage;

import java.net.URI;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import com.ssafy.seoulisland.config.GenerationProperties;
import com.ssafy.seoulisland.config.WorkerProperties;

import software.amazon.awssdk.auth.credentials.AnonymousCredentialsProvider;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.AwsCredentialsProvider;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.S3Configuration;
import software.amazon.awssdk.services.s3.presigner.S3Presigner;

/**
 * Object Storage 클라이언트 구성. 애플리케이션에 {@code @ConfigurationPropertiesScan} 이 없어서
 * app.storage / app.generation / app.worker 세 묶음을 여기서 켠다.
 */
@Configuration
@EnableConfigurationProperties({StorageProperties.class, GenerationProperties.class, WorkerProperties.class})
public class StorageConfig {

    /** 서버가 직접 읽고 쓰는 클라이언트. 내부 endpoint 를 쓴다. */
    @Bean(destroyMethod = "close")
    public S3Client s3Client(StorageProperties properties) {
        return S3Client.builder()
                .region(Region.of(properties.region()))
                .credentialsProvider(credentialsProvider(properties))
                .endpointOverride(URI.create(properties.endpoint()))
                // MinIO 는 virtual-host 스타일 주소를 쓰지 않는다
                .forcePathStyle(properties.pathStyleAccess())
                .build();
    }

    /**
     * presigned URL 전용. SigV4 서명에는 Host 가 들어가므로, 브라우저가 실제로 접속할
     * public-endpoint 로 서명해야 도커 뒤의 MinIO 에서도 서명이 깨지지 않는다.
     */
    @Bean(destroyMethod = "close")
    public S3Presigner s3Presigner(StorageProperties properties) {
        return S3Presigner.builder()
                .region(Region.of(properties.region()))
                .credentialsProvider(credentialsProvider(properties))
                .endpointOverride(URI.create(properties.effectivePublicEndpoint()))
                .serviceConfiguration(S3Configuration.builder()
                        .pathStyleAccessEnabled(properties.pathStyleAccess())
                        .build())
                .build();
    }

    /** 로컬 기본값처럼 키가 비어 있으면 익명으로 둔다(부팅은 되고, 실제 호출에서만 막힌다). */
    private static AwsCredentialsProvider credentialsProvider(StorageProperties properties) {
        if (!properties.hasStaticCredentials()) {
            return AnonymousCredentialsProvider.create();
        }
        return StaticCredentialsProvider.create(
                AwsBasicCredentials.create(properties.accessKey(), properties.secretKey()));
    }
}

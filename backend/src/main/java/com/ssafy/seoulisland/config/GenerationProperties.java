package com.ssafy.seoulisland.config;

import java.time.Duration;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 3D 생성 파이프라인 한도 설정 (app.generation.*).
 *
 * <p>수치를 코드에 박지 않고 설정으로 뺀다. 운영 중 조정이 필요한 값들이다(docs/mvp.md:376, 454).
 *
 * @param retention             저장하지 않은 원본·artifact 보존 기간
 * @param maxActiveJobsPerPlayer 한 사용자가 동시에 돌릴 수 있는 작업 수
 * @param dailyJobLimit         하루 생성 요청 상한
 * @param maxSystemRetries      시스템 오류 자동 재시도 횟수
 * @param maxUserRetries        사용자 재생성 횟수 상한
 * @param maxImageBytes         입력 이미지 최대 바이트
 * @param maxImagePixels        입력 이미지 최대 픽셀 수
 * @param modelName             생성 모델 이름
 * @param modelVersion          생성 모델 버전
 */
@ConfigurationProperties(prefix = "app.generation")
public record GenerationProperties(
        Duration retention,
        int maxActiveJobsPerPlayer,
        int dailyJobLimit,
        int maxSystemRetries,
        int maxUserRetries,
        long maxImageBytes,
        long maxImagePixels,
        String modelName,
        String modelVersion) {

    public GenerationProperties {
        retention = retention == null || retention.isNegative() ? Duration.ofDays(7) : retention;
        maxActiveJobsPerPlayer = Math.max(1, maxActiveJobsPerPlayer);
        dailyJobLimit = Math.max(1, dailyJobLimit);
        maxSystemRetries = Math.max(0, maxSystemRetries);
        maxUserRetries = Math.max(0, maxUserRetries);
        if (maxImageBytes <= 0) {
            throw new IllegalArgumentException("app.generation.max-image-bytes 는 1 이상이어야 합니다");
        }
        if (maxImagePixels <= 0) {
            throw new IllegalArgumentException("app.generation.max-image-pixels 는 1 이상이어야 합니다");
        }
        modelName = modelName == null ? "" : modelName.trim();
        modelVersion = modelVersion == null ? "" : modelVersion.trim();
    }
}

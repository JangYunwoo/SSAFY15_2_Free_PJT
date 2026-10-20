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
 * @param minImageSidePx        입력 이미지 가로·세로 최소 픽셀. 이보다 작으면 윤곽을 읽을 수 없다
 * @param retryBackoff          첫 시스템 재시도까지 기다리는 시간. 시도마다 두 배가 된다
 * @param retryBackoffMax       시스템 재시도 대기 시간 상한
 * @param modelName             생성 모델 이름
 * @param modelVersion          생성 모델 버전
 * @param costCoins             생성 요청 1회(최초·사용자 재생성 각각) 비용. 0 이면 무료.
 *                              금액의 유일한 출처다 — 클라이언트는 금액을 보내지 않는다 (D-26).
 * @param maxQueueDepth         대기열(QUEUED) 상한. 넘으면 새 생성 요청을 503 으로 돌려보낸다 (backpressure)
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
        int minImageSidePx,
        Duration retryBackoff,
        Duration retryBackoffMax,
        String modelName,
        String modelVersion,
        long costCoins,
        int maxQueueDepth) {

    /** worker 의 {@code inputs.MIN_IMAGE_SIDE_PX} 와 같다. */
    public static final int DEFAULT_MIN_IMAGE_SIDE_PX = 64;

    public GenerationProperties {
        minImageSidePx = minImageSidePx <= 0 ? DEFAULT_MIN_IMAGE_SIDE_PX : minImageSidePx;
        retryBackoff = retryBackoff == null || retryBackoff.isNegative() ? Duration.ofSeconds(10) : retryBackoff;
        if (retryBackoffMax == null || retryBackoffMax.isNegative()) {
            retryBackoffMax = Duration.ofMinutes(2);
        }
        if (retryBackoffMax.compareTo(retryBackoff) < 0) {
            retryBackoffMax = retryBackoff;
        }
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
        if (costCoins < 0) {
            throw new IllegalArgumentException("app.generation.cost-coins 는 0 이상이어야 합니다");
        }
        // 0 이하(설정 누락 포함)는 기본값. GPU worker 처리량에 맞춰 운영에서 조정한다.
        maxQueueDepth = maxQueueDepth <= 0 ? 200 : maxQueueDepth;
    }

    /** 생성에 코인이 드는가. 무료면 차감·정산 행을 아예 만들지 않는다. */
    public boolean paid() {
        return costCoins > 0;
    }

    /**
     * {@code attempt} 번째 시스템 재시도 전에 기다릴 시간 (1부터). 지수 증가, 상한 있음.
     *
     * <p>재시도 "횟수"는 {@link #maxSystemRetries} 가 정하고, 이 값은 그 사이 "간격"만 정한다.
     */
    public Duration systemRetryDelay(int attempt) {
        int doublings = Math.min(Math.max(attempt, 1) - 1, 20);
        Duration delay = retryBackoff.multipliedBy(1L << doublings);
        return delay.compareTo(retryBackoffMax) > 0 ? retryBackoffMax : delay;
    }
}

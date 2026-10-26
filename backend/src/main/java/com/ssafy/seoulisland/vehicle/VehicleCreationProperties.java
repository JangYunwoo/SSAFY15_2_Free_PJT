package com.ssafy.seoulisland.vehicle;

import java.time.Duration;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 내 자동차 만들기 진입 화면 설정 (app.vehicle-creation.*).
 *
 * @param flowEnabled   새 진입 화면("AI로 새 자동차 만들기" / "기존 자동차 꾸미기")을 쓸지.
 *                      false 면 클라이언트는 예전 차고 화면(그리기 탭부터)으로 돌아간다. 비우면 true
 * @param estimatedTime AI 제작 예상 시간 안내값. 실제 진행률이 아니라 카드에 적는 안내 문구용이다. 비우면 60초
 */
@ConfigurationProperties(prefix = "app.vehicle-creation")
public record VehicleCreationProperties(Boolean flowEnabled, Duration estimatedTime) {

    public VehicleCreationProperties {
        flowEnabled = flowEnabled == null || flowEnabled;
        estimatedTime = estimatedTime == null || estimatedTime.isNegative() || estimatedTime.isZero()
                ? Duration.ofSeconds(60) : estimatedTime;
    }
}

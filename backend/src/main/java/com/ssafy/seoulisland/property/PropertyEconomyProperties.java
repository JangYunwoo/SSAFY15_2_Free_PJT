package com.ssafy.seoulisland.property;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;
import org.springframework.validation.annotation.Validated;

/**
 * 부동산 매매 조건 (`app.property.*`, 11번 4-b). 기본값은 모두 예전 동작과 같다 — 값을 바꿀 수 있게만 했다.
 * 범위를 벗어나면 서버가 뜨지 않는다.
 *
 * @param sellBasis             판매 견적 기준 ({@link SellBasis}, `PROPERTY_SELL_BASIS`). 기본 CURRENT
 * @param maxHeld               한 사람이 동시에 가질 수 있는 부동산 수 (텃밭 · 상점 제외, `PROPERTY_MAX_HELD`). 기본 5
 * @param sellRateBp            판매 매입률. 비우면 DB 등급값 (`property_class_configs.sell_rate_bp`), 넣으면 모든 등급에 이 값
 * @param sellFeeBp             판매 수수료율. 비우면 DB 등급값 (`property_class_configs.sell_fee_bp`)
 * @param resaleCooldownMinutes 산 지 이 분 안에는 팔 수 없다 (409 PROPERTY_RESALE_COOLDOWN). 0 = 끔 (기본)
 * @param releaseFloors         아파트 · 오피스텔 건물이 다 팔리면 더 푸는 층 수. 기본 3
 */
@Validated
@ConfigurationProperties(prefix = "app.property")
public record PropertyEconomyProperties(
        @NotNull @DefaultValue("CURRENT") SellBasis sellBasis,
        @Min(1) @Max(1000) @DefaultValue("5") int maxHeld,
        @Min(0) @Max(10_000) Integer sellRateBp,
        @Min(0) @Max(10_000) Integer sellFeeBp,
        @Min(0) @Max(525_600) @DefaultValue("0") long resaleCooldownMinutes,
        @Min(1) @Max(20) @DefaultValue("3") int releaseFloors) {

    /** 기본값 (예전 동작). 스프링 없이 만드는 단위 테스트용. */
    public static PropertyEconomyProperties defaults() {
        return new PropertyEconomyProperties(SellBasis.CURRENT, 5, null, null, 0, 3);
    }

    /** 이 등급의 매입률 (설정이 있으면 설정값). */
    public int sellRateBp(int classValue) { return sellRateBp == null ? classValue : sellRateBp; }

    /** 이 등급의 수수료율 (설정이 있으면 설정값). */
    public int sellFeeBp(int classValue) { return sellFeeBp == null ? classValue : sellFeeBp; }
}

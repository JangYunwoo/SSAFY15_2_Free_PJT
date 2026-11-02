package com.ssafy.seoulisland.economy;

import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;
import org.springframework.validation.annotation.Validated;

/**
 * 집 · 차 주간 유지비 금액 (`app.upkeep.*`, 11번 4-b). 기본값은 예전 상수와 같다 (금액 자체는 13번 · 고나현이 정한다).
 * 범위를 벗어나거나 모르는 공간 등급을 넣으면 서버가 뜨지 않는다.
 *
 * @param homeWeekly        집 공간 등급별 주간 금액 (`UPKEEP_HOME_STUDIO` · `_DELUXE` · `_PENTHOUSE`). 기본 80 / 150 / 400.
 *                          일부만 넣으면 나머지는 기본값
 * @param vehicleWeekly     차 한 대 주간 금액 (`UPKEEP_VEHICLE_WEEKLY`). 기본 60
 * @param maxBilledVehicles 청구하는 차 대수 상한 (`UPKEEP_MAX_BILLED_VEHICLES`). 기본 3
 */
@Validated
@ConfigurationProperties(prefix = "app.upkeep")
public record UpkeepProperties(
        Map<String, Long> homeWeekly,
        @Min(0) @Max(1_000_000) @DefaultValue("60") long vehicleWeekly,
        @Min(0) @Max(100) @DefaultValue("3") int maxBilledVehicles) {

    public static final Map<String, Long> DEFAULT_HOME_WEEKLY = Map.of("STUDIO", 80L, "DELUXE", 150L, "PENTHOUSE", 400L);

    public UpkeepProperties {
        Map<String, Long> merged = new LinkedHashMap<>(DEFAULT_HOME_WEEKLY);
        if (homeWeekly != null) homeWeekly.forEach((type, amount) -> {
            String key = type.toUpperCase(Locale.ROOT);
            if (!DEFAULT_HOME_WEEKLY.containsKey(key))
                throw new IllegalArgumentException("app.upkeep.home-weekly 에 모르는 공간 등급: " + type + " (STUDIO · DELUXE · PENTHOUSE)");
            if (amount == null || amount < 0 || amount > 1_000_000)
                throw new IllegalArgumentException("app.upkeep.home-weekly." + key + " 는 0~1000000 이어야 합니다: " + amount);
            merged.put(key, amount);
        });
        homeWeekly = Map.copyOf(merged);
    }

    /** 기본값 (예전 상수). 스프링 없이 만드는 단위 테스트용. */
    public static UpkeepProperties defaults() {
        return new UpkeepProperties(null, 60, 3);
    }

    /** 이 공간 등급의 주간 금액. 모르는 등급은 STUDIO 값 (예전 동작). */
    public long home(String propertyType) {
        Long v = propertyType == null ? null : homeWeekly.get(propertyType);
        return v != null ? v : homeWeekly.get("STUDIO");
    }
}

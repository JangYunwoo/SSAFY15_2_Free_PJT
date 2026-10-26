package com.ssafy.seoulisland.fishing;

import java.math.BigDecimal;
import java.math.RoundingMode;

/** 어종별 기준값 + 반올림(길이 cm / n). */
public final class FishPricing {
    private FishPricing() {}

    public static long price(long basePrice, int lengthCm, BigDecimal cmDivisor) {
        if (basePrice < 0 || lengthCm <= 0 || cmDivisor == null || cmDivisor.signum() <= 0)
            throw new IllegalArgumentException("올바르지 않은 생선 가격 설정입니다.");
        long bonus = BigDecimal.valueOf(lengthCm).divide(cmDivisor, 0, RoundingMode.HALF_UP).longValueExact();
        return Math.addExact(basePrice, bonus);
    }
}

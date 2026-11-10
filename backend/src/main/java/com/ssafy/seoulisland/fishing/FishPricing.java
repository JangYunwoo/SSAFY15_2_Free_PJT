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

    /**
     * 실제로 받는 판매가. 잡을 때 정해 둔 값(sea_fish_catches.sale_price · 등급/크기 반영)이 있으면 그 값,
     * 없으면(옛 생선) 기본가 + 길이. 노량진 · 생선 카트 · 농부의마켓 건어물 부스가 모두 이 값으로 판다.
     */
    public static long salePrice(Long storedPrice, long basePrice, int lengthCm, BigDecimal cmDivisor) {
        return storedPrice != null ? storedPrice : price(basePrice, lengthCm, cmDivisor);
    }
}

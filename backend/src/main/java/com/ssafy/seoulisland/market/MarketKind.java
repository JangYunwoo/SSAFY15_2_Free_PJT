package com.ssafy.seoulisland.market;

import java.util.Locale;

/**
 * 장터 작품 종류. V10 {@code ck_market_listing_kind} 와 값이 같아야 한다.
 *
 * <p>API 에는 소문자({@code top}·{@code furniture}·{@code car})로 나간다. 프론트가 원래 쓰던 값이다.
 */
public enum MarketKind {
    /** 티셔츠 */
    TOP,
    FURNITURE,
    CAR;

    public String api() {
        return name().toLowerCase(Locale.ROOT);
    }

    /** 소문자 API 값 → 종류. 모르는 값이면 null. */
    public static MarketKind fromApi(String value) {
        if (value == null) {
            return null;
        }
        for (MarketKind kind : values()) {
            if (kind.api().equals(value.trim().toLowerCase(Locale.ROOT))) {
                return kind;
            }
        }
        return null;
    }
}

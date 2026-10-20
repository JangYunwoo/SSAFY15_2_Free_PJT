package com.ssafy.seoulisland.market;

import java.util.Locale;

/** 장터 작품 심사 상태. V10 {@code ck_market_listing_review} 와 값이 같아야 한다. */
public enum ReviewStatus {
    /** 올렸지만 아직 다른 사람에게 보이지 않는다. */
    PENDING,
    APPROVED,
    REJECTED;

    public String api() {
        return name().toLowerCase(Locale.ROOT);
    }
}

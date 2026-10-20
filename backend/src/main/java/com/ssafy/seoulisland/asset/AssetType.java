package com.ssafy.seoulisland.asset;

/** 고유 자산 종류. V1 {@code ck_owned_asset_type} 과 값이 같아야 한다. */
public enum AssetType {
    /** AI 자동차. */
    VEHICLE,
    PROPERTY,
    GENERATED_ART,
    UNIQUE_FURNITURE,
    UNIQUE_COSMETIC
}

package com.ssafy.seoulisland.asset;

/** 고유 자산 종류. V1 {@code ck_owned_asset_type} 과 값이 같아야 한다. */
public enum AssetType {
    /** AI 자동차. */
    VEHICLE,
    PROPERTY,
    GENERATED_ART,
    UNIQUE_FURNITURE,
    UNIQUE_COSMETIC,
    /** 일반 3D 차량의 거래 원장 식별자. */
    DRAWN_VEHICLE
}

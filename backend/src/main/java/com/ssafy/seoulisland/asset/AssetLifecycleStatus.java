package com.ssafy.seoulisland.asset;

/** 자산 생애주기. V1 {@code ck_owned_asset_lifecycle} 과 값이 같아야 한다. */
public enum AssetLifecycleStatus {
    /** 생성 중 (아직 사용할 수 없다). */
    PENDING,
    ACTIVE,
    SUSPENDED,
    BURNED
}

package com.ssafy.seoulisland.asset;

/** 소유권 이전 사유. V1 {@code ck_asset_transfer_type} 과 값이 같아야 한다. */
public enum TransferType {
    /** 최초 생성. 이때 {@code from_player_id} 는 비어 있어야 한다. */
    CREATE,
    PURCHASE,
    SALE,
    GIFT,
    ADMIN_RECOVERY
}

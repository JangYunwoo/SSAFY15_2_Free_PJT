package com.ssafy.seoulisland.catalog;

/** 아이템 종류. V1 {@code ck_item_definition_type} 과 값이 같아야 한다. */
public enum ItemType {
    RESOURCE,
    CONSUMABLE,
    COSMETIC,
    FURNITURE,
    /** AI 자동차가 기능을 빌려오는 차량 템플릿 아이템. */
    VEHICLE_TEMPLATE
}

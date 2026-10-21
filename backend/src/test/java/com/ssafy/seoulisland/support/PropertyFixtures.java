package com.ssafy.seoulisland.support;

import java.util.UUID;

import org.springframework.jdbc.core.JdbcTemplate;

/**
 * 부동산 경제(V27) 이후 차량 보유 한도는 기본 1대다. 차를 여러 대 저장하는 기존 테스트는
 * 이 도우미로 차고 슬롯을 가진 부동산을 먼저 준다 (구매 경로 대신 DB 로 직접 만든다).
 */
public final class PropertyFixtures {
    private PropertyFixtures() {}

    /** WORKSHOP(차고 4칸) 부동산 한 채를 준다. 차량 한도가 1 → 5 가 된다. 부동산 자산 id 를 돌려준다. */
    public static UUID garage(JdbcTemplate jdbc, String playerId) {
        UUID parcel = UUID.randomUUID(), asset = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO property_parcels(id,parcel_code,name,district,property_type,property_class,base_price,sort_order)
                VALUES (?,?,?,'종로구','DELUXE','WORKSHOP',3000,2000)
                """, parcel, "G-" + parcel.toString().substring(0, 8), "테스트 차고 " + parcel.toString().substring(0, 4));
        jdbc.update("INSERT INTO owned_assets(id,asset_type,owner_player_id,lifecycle_status) VALUES (?,'PROPERTY',?::uuid,'ACTIVE')", asset, playerId);
        jdbc.update("INSERT INTO property_instances(owned_asset_id,parcel_id,property_type,purchase_price) VALUES (?,?,'DELUXE',3000)", asset, parcel);
        jdbc.update("INSERT INTO space_instances(id,property_asset_id) VALUES (?,?)", UUID.randomUUID(), asset);
        return asset;
    }
}

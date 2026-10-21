package com.ssafy.seoulisland.vehicle;

import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * 플레이어 차량 보유 한도. 모든 차량 획득 경로(생성 저장 · 시장 구매 · 앞으로의 보상)가 이 정책을 쓴다.
 *
 * <ul>
 *   <li>사용 슬롯 = 차량 소유권 중 PENDING · ACTIVE · SUSPENDED (BURNED 만 제외). 소유권 행이 생기는 순간 예약된다.
 *       주차하지 않은 차도 센다.</li>
 *   <li>제공 슬롯 = 기본 1 + ACTIVE 이고 아직 보유 중(released_at IS NULL)인 부동산의 garage_slots 합. SUSPENDED 부동산은 0.</li>
 *   <li>이미 한도를 넘은 차는 그대로 둔다 (grandfather). 삭제·비활성화·이전하지 않고 새로 얻는 것만 막는다.</li>
 * </ul>
 *
 * <p>호출자는 같은 트랜잭션에서 그 플레이어의 players 행을 먼저 잠근다. 그래서 마지막 한 칸을 동시에
 * 얻으려는 요청은 줄을 서고, 뒤의 요청은 앞의 요청이 만든 소유권을 센다.
 */
@Component
public class VehicleCapacityPolicy {
    public static final int BASE_SLOTS = 1;

    private final JdbcClient db;

    public VehicleCapacityPolicy(JdbcClient db) { this.db = db; }

    public record Capacity(long used, long provided) {
        public boolean hasRoom(int adding) { return used + adding <= provided; }
        public long free() { return Math.max(0, provided - used); }
    }

    /** 사용·제공 슬롯을 한 번의 쿼리로 센다. */
    public Capacity of(UUID player) {
        return db.sql("""
            SELECT (SELECT count(*) FROM owned_assets
                     WHERE owner_player_id=? AND asset_type='VEHICLE' AND lifecycle_status IN ('PENDING','ACTIVE','SUSPENDED')) AS used,
                   ? + COALESCE((SELECT sum(c.garage_slots) FROM owned_assets oa
                     JOIN property_instances pi ON pi.owned_asset_id=oa.id AND pi.released_at IS NULL
                     JOIN property_parcels pp ON pp.id=pi.parcel_id
                     JOIN property_class_configs c ON c.property_class=pp.property_class
                     WHERE oa.owner_player_id=? AND oa.asset_type='PROPERTY' AND oa.lifecycle_status='ACTIVE'), 0) AS provided
            """).params(player, BASE_SLOTS, player)
                .query((rs, i) -> new Capacity(rs.getLong("used"), rs.getLong("provided"))).single();
    }

    /** players 행을 잠근 트랜잭션에서 부른다. 차 {@code adding} 대를 더 가질 수 없으면 그때의 수치를 돌려준다. 가능하면 null. */
    public Capacity shortage(UUID player, int adding) {
        Capacity c = of(player);
        return c.hasRoom(adding) ? null : c;
    }
}

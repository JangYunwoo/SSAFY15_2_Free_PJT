package com.ssafy.seoulisland.customization;

import java.util.List;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * 차량 소유권이 넘어갈 때의 꾸미기 정리 (docs/api/vehicle-customization-api.md §9).
 *
 * <p>거래 트랜잭션 <b>안에서</b> 부른다: 장착 preset 해제 → 그 차의 preset·cache·decal 참조 삭제 →
 * (꾸밀 수 있는 차면) 구매자 소유 기본 preset 생성·장착. 판매자의 decal 파일은 구매자에게 URL 로도
 * 노출되지 않는다 — preset 이 사라지면 응답에 실릴 길이 없고, derivative 는 판매자 소유로 남아 7일 뒤 정리된다.
 */
@Component
public class CustomizationTransfer {

    private final JdbcClient db;
    private final CustomizationStore store;

    public CustomizationTransfer(JdbcClient db, CustomizationStore store) {
        this.db = db;
        this.store = store;
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public void ownershipTransferred(UUID vehicleAssetId, UUID newOwnerId) {
        var instance = db.sql("""
                SELECT vi.appearance_kind, vt.code, vt.version
                  FROM vehicle_instances vi JOIN vehicle_templates vt ON vt.id = vi.vehicle_template_id
                 WHERE vi.owned_asset_id = ? FOR UPDATE OF vi
                """).param(vehicleAssetId)
                .query((rs, n) -> new Object[] {rs.getString(1), rs.getString(2), rs.getInt(3)})
                .optional();
        if (instance.isEmpty()) {
            return;
        }
        store.setActive(vehicleAssetId, null);
        List<UUID> presets = db.sql("SELECT id FROM vehicle_customizations WHERE vehicle_asset_id = ?")
                .param(vehicleAssetId).query(UUID.class).list();
        store.deletePresets(presets);
        Object[] row = instance.get();
        if (CustomizationStore.PROCEDURAL.equals(row[0])) {
            UUID presetId = store.insertDefaultPreset(vehicleAssetId, newOwnerId, (String) row[1], (Integer) row[2]);
            store.setActive(vehicleAssetId, presetId);
        }
    }
}

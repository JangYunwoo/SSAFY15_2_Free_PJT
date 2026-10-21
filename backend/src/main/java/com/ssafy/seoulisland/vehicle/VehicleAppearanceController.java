package com.ssafy.seoulisland.vehicle;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.vehicle.VehicleAppearanceService.AppearanceState;

import tools.jackson.databind.JsonNode;

/**
 * 내 차 외형 저장.
 *
 * <pre>
 * PUT /api/v1/me/vehicles/{vehicleAssetId}/appearance
 *   { "expectedRevision": 3, "appearance": { "schemaVersion": 1, "paint": { "primary": "#5aa9e6" | null } } }
 *   -> 200 { "vehicleAssetId", "appearanceRevision": 4, "appearance": { ...정규화된 값 } }
 * </pre>
 *
 * <p>본문을 {@link JsonNode} 로 받는 이유: v1 이 모르는 키를 정확한 필드 이름과 함께 거절해야 해서다
 * (record 로 받으면 모르는 키가 조용히 사라진다).
 */
@RestController
@RequestMapping("/api/v1/me/vehicles")
public class VehicleAppearanceController {

    private final VehicleAppearanceService appearances;

    public VehicleAppearanceController(VehicleAppearanceService appearances) {
        this.appearances = appearances;
    }

    @PutMapping("/{vehicleAssetId}/appearance")
    public ResponseEntity<Map<String, Object>> save(
            @CurrentPlayer PlayerPrincipal me,
            @PathVariable UUID vehicleAssetId,
            @RequestBody JsonNode body) {
        AppearanceState saved = appearances.save(me.playerId(), vehicleAssetId, body);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("vehicleAssetId", saved.vehicleAssetId());
        out.put("appearanceRevision", saved.appearanceRevision());
        out.put("appearance", saved.appearance().view());
        return ResponseEntity.ok(out);
    }
}

package com.ssafy.seoulisland.vehicle;

import java.util.UUID;

import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.asset.AssetLifecycleStatus;
import com.ssafy.seoulisland.asset.AssetType;
import com.ssafy.seoulisland.asset.OwnedAsset;
import com.ssafy.seoulisland.asset.OwnedAssetRepository;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.vehicle.VehicleAppearance.Appearance;
import com.ssafy.seoulisland.vehicle.VehicleAppearance.Capability;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * 차 외형 저장 (차체 단일 색상 MVP).
 *
 * <p>무료다. 코인·원장·business operation 을 만들지 않는다. 같은 차에 대한 동시 저장은
 * {@code appearance_revision} compare-and-set 으로 하나만 이긴다 — 진 쪽은 409 와 함께 서버의 현재 상태를 받는다.
 *
 * <p>GLB 는 열지 않는다. 색을 바꿀 수 있는지는 생성 결과 검사 때 저장해 둔 능력 값만 본다.
 */
@Service
public class VehicleAppearanceService {

    /** 저장 성공 · 충돌 때 돌려주는 현재 상태 */
    public record AppearanceState(UUID vehicleAssetId, long appearanceRevision, Appearance appearance) {
    }

    /** 저장이 커밋된 뒤 섬(WebSocket)에 알릴 일 */
    public record AppearanceChanged(UUID vehicleAssetId, long appearanceRevision, String primary, String wheels) {
    }

    private final OwnedAssetRepository ownedAssets;
    private final VehicleInstanceRepository vehicleInstances;
    private final ApplicationEventPublisher events;
    private final ObjectMapper json;

    public VehicleAppearanceService(OwnedAssetRepository ownedAssets, VehicleInstanceRepository vehicleInstances,
            ApplicationEventPublisher events, ObjectMapper json) {
        this.ownedAssets = ownedAssets;
        this.vehicleInstances = vehicleInstances;
        this.events = events;
        this.json = json;
    }

    @Transactional
    public AppearanceState save(UUID playerId, UUID vehicleAssetId, JsonNode body) {
        long expectedRevision = expectedRevision(body);
        Appearance appearance = VehicleAppearance.parseWrite(body == null ? null : body.get("appearance"), json);

        // 칠하기는 검증된 마스크가 있는 차만. 바퀴 방식만 바꾸는 저장(색 null)은 칠할 수 없는 차도 된다 (AI 차체가 그런 차)
        boolean paints = appearance.primary() != null;
        VehicleInstance instance = requireEditable(playerId, vehicleAssetId, paints);
        if (instance.getAppearanceRevision() != expectedRevision) {
            throw conflict(instance);
        }
        int updated = vehicleInstances.compareAndSetAppearance(vehicleAssetId, playerId, expectedRevision,
                json.writeValueAsString(appearance.view()), paints);
        if (updated != 1) {
            // 확인한 뒤 갱신하는 사이에 다른 저장 · 거래 · 상태 변경이 끼어들었다. 이유를 다시 가린다.
            throw conflict(requireEditable(playerId, vehicleAssetId, paints));
        }
        long revision = expectedRevision + 1;
        events.publishEvent(new AppearanceChanged(vehicleAssetId, revision, appearance.primary(), appearance.wheels()));
        return new AppearanceState(vehicleAssetId, revision, appearance);
    }

    /** 소유 → 유형 → 인스턴스 → 상태 → (칠할 때만) 능력 순서로 확인한다. */
    private VehicleInstance requireEditable(UUID playerId, UUID vehicleAssetId, boolean paints) {
        OwnedAsset asset = ownedAssets.findByIdAndOwnerPlayerId(vehicleAssetId, playerId)
                .filter(found -> found.getAssetType() == AssetType.VEHICLE)
                .orElseThrow(() -> notFound(vehicleAssetId));
        VehicleInstance instance = vehicleInstances.findByOwnedAssetId(vehicleAssetId)
                .orElseThrow(() -> notFound(vehicleAssetId));
        if (asset.getLifecycleStatus() != AssetLifecycleStatus.ACTIVE) {
            throw ApiV1Exception.detailed(ErrorCode.VEHICLE_NOT_ACTIVE, null,
                    "vehicleAssetId", vehicleAssetId, "lifecycleStatus", asset.getLifecycleStatus().name());
        }
        Capability capability = VehicleAppearance.readCapability(instance.getAppearanceCapabilityJson(), json);
        if (paints && !capability.supportsPrimaryPaint()) {
            throw ApiV1Exception.detailed(ErrorCode.APPEARANCE_NOT_SUPPORTED, null,
                    "vehicleAssetId", vehicleAssetId, "appearanceCapability", capability.view());
        }
        return instance;
    }

    private ApiV1Exception conflict(VehicleInstance current) {
        Appearance appearance = VehicleAppearance.read(current.getAppearanceConfigJson(), json);
        return ApiV1Exception.detailed(ErrorCode.APPEARANCE_REVISION_CONFLICT, null,
                "vehicleAssetId", current.getOwnedAssetId(),
                "appearanceRevision", current.getAppearanceRevision(),
                "appearance", appearance.view());
    }

    private static ApiV1Exception notFound(UUID vehicleAssetId) {
        return ApiV1Exception.detailed(ErrorCode.VEHICLE_NOT_FOUND, null, "vehicleAssetId", vehicleAssetId);
    }

    private static long expectedRevision(JsonNode body) {
        JsonNode value = body == null ? null : body.get("expectedRevision");
        if (value == null || !value.isIntegralNumber() || !value.canConvertToLong() || value.asLong() < 0) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_APPEARANCE,
                    "expectedRevision 은 0 이상의 정수여야 합니다.", "field", "expectedRevision");
        }
        return value.asLong();
    }
}

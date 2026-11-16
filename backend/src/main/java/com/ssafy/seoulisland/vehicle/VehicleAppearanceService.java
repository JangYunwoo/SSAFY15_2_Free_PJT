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
    public record AppearanceChanged(UUID vehicleAssetId, long appearanceRevision, String primary, String wheels, VehicleSeat.Config seat, VehicleVisual.Config visual) {
        public AppearanceChanged(UUID id, long revision, String primary, String wheels, VehicleSeat.Config seat) { this(id,revision,primary,wheels,seat,null); }
        public AppearanceChanged(UUID id, long revision, String primary, String wheels) { this(id, revision, primary, wheels, null); }
    }

    private final OwnedAssetRepository ownedAssets;
    private final VehicleInstanceRepository vehicleInstances;
    private final ApplicationEventPublisher events;
    private final ObjectMapper json;
    private final VehicleSeatAccess seatAccess;
    private final com.ssafy.seoulisland.generation.GeneratedAssetRepository generatedAssets;
    @org.springframework.beans.factory.annotation.Value("${app.vehicle-seat.appearance-enabled:${VEHICLE_APPEARANCE_CHAT_ENABLED:false}}")
    private boolean appearanceEnabled;
    /** 생성 결과 화면에서 저장 전 편집 + AI 몸통 전체 색 (1116 기능 2). 끄면 결과 화면 편집 · 새 전체 색 변경만 막고 저장된 외형은 그대로 */
    @org.springframework.beans.factory.annotation.Value("${app.vehicle-seat.result-edit-enabled:true}")
    private boolean resultEditEnabled;

    public boolean appearanceEnabled() { return appearanceEnabled; }
    public boolean resultEditEnabled() { return resultEditEnabled; }

    public VehicleAppearanceService(OwnedAssetRepository ownedAssets, VehicleInstanceRepository vehicleInstances,
            ApplicationEventPublisher events, ObjectMapper json, VehicleSeatAccess seatAccess,
            com.ssafy.seoulisland.generation.GeneratedAssetRepository generatedAssets) {
        this.seatAccess = seatAccess;
        this.generatedAssets = generatedAssets;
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
        // Legacy paint/wheel clients must preserve the seat; only /seat may change it.
        Appearance current = VehicleAppearance.read(instance.getAppearanceConfigJson(), json);
        if (body.path("appearance").has("seat") && !java.util.Objects.equals(appearance.seat(), current.seat())) {
            throw ApiV1Exception.of(ErrorCode.INVALID_APPEARANCE);
        }
        if (body.path("appearance").has("visual") && !java.util.Objects.equals(appearance.visual(),current.visual()))
            throw ApiV1Exception.of(ErrorCode.INVALID_APPEARANCE);
        appearance = new Appearance(appearance.primary(), appearance.wheels(), current.seat(),current.visual());
        return persist(playerId, vehicleAssetId, expectedRevision, appearance, instance, paints);
    }

    @Transactional(readOnly = true)
    public AppearanceState readSeat(UUID playerId, UUID vehicleAssetId) {
        VehicleInstance instance = requireSeatEditable(playerId, vehicleAssetId);
        return new AppearanceState(vehicleAssetId, instance.getAppearanceRevision(),
                VehicleAppearance.read(instance.getAppearanceConfigJson(), json));
    }

    @Transactional
    public AppearanceState saveSeat(UUID playerId, UUID vehicleAssetId, JsonNode body) {
        VehicleInstance instance = requireSeatEditable(playerId, vehicleAssetId);
        if (body == null || !body.isObject() || !body.has("seat") || !body.has("expectedRevision")
            || (body.size()!=2 && !(body.size()==3 && body.has("appearance")))) {
            throw ApiV1Exception.of(ErrorCode.INVALID_APPEARANCE);
        }
        long revision = expectedRevision(body);
        VehicleSeat.Config seat = VehicleSeat.parse(body.get("seat"));
        Appearance current = VehicleAppearance.read(instance.getAppearanceConfigJson(), json);
        Appearance next = new Appearance(current.primary(), current.wheels(), seat,current.visual());
        if(body.has("appearance")) {
            next=VehicleAppearance.parseWrite(body.get("appearance"),json);
            if(!java.util.Objects.equals(next.seat(),seat) || !java.util.Objects.equals(next.wheels(),current.wheels()))
                throw ApiV1Exception.of(ErrorCode.INVALID_APPEARANCE);
            boolean changesVisual=!java.util.Objects.equals(next.primary(),current.primary()) || !java.util.Objects.equals(next.visual(),current.visual());
            if(changesVisual && !appearanceEnabled) throw VehicleVisual.unsupported("외형 편집이 비활성화되어 있습니다. 착석은 계속 편집할 수 있습니다.");
            var capability=effectiveCapability(instance);
            if(!java.util.Objects.equals(next.primary(),current.primary()) && next.primary()!=null && !capability.supportsPrimaryPaint()) throw VehicleVisual.unsupported("차체 재질을 창문과 구분할 수 없어 색을 바꾸지 않았습니다.");
            VehicleVisual.requireSupported(next.visual(),capability.visual());
            // 전체 물들이기는 저장된 능력(unsupported)과 다른 파생 능력이라 SQL 의 능력 조건 대신 위에서 확인했다.
            // 소유 · 상태 · 리비전은 그대로 같은 UPDATE 문이 확인한다.
            boolean paints=next.primary()!=null && !java.util.Objects.equals(next.primary(),current.primary());
            return persist(playerId, vehicleAssetId, revision, next, instance, paints && !capability.tint());
        }
        return persist(playerId, vehicleAssetId, revision, next, instance, false);
    }

    @Transactional(readOnly=true)
    public Capability editCapability(UUID playerId,UUID id) {
        return effectiveCapability(requireSeatEditable(playerId,id));
    }

    /** 저장된 능력 + (결과 화면 편집이 켜져 있으면) 칠할 자리를 모르는 AI 몸통의 전체 물들이기. requireSeatEditable 을 지난 차만 */
    private Capability effectiveCapability(VehicleInstance instance) {
        Capability stored = VehicleAppearance.readCapability(instance.getAppearanceCapabilityJson(), json);
        return resultEditEnabled ? stored.withTint() : stored;
    }

    /** 저장 전 생성 결과의 편집 능력 (결과 화면 채팅용). 검사 보고서의 능력 + 전체 물들이기 */
    public Capability draftCapability(String validationReportJson) {
        Capability stored = VehicleAppearance.readCapability(
                VehicleAppearance.capabilityJsonFromValidationReport(validationReportJson, json), json);
        return resultEditEnabled ? stored.withTint() : stored;
    }

    private VehicleInstance requireSeatEditable(UUID playerId, UUID id) {
        VehicleInstance instance = requireEditable(playerId, id, false);
        if (!seatAccess.allows(playerId)) throw ApiV1Exception.of(ErrorCode.NOT_OWNER);
        boolean supported = generatedAssets.findById(id).filter(a -> !a.isDisabled())
                .map(a -> VehicleAiV2Access.V2_MODES.contains(a.getGenerationJob().getGenerationMode())).orElse(false);
        if (!supported || instance.isProcedural()) throw ApiV1Exception.of(ErrorCode.INVALID_APPEARANCE);
        return instance;
    }

    private AppearanceState persist(UUID playerId, UUID vehicleAssetId, long expectedRevision,
            Appearance appearance, VehicleInstance instance, boolean paints) {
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
        events.publishEvent(new AppearanceChanged(vehicleAssetId, revision, appearance.primary(), appearance.wheels(), appearance.seat(),appearance.visual()));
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
        if(paints && VehicleVisual.MATERIAL_ROLE.equals(capability.primaryPaint()) && !appearanceEnabled)
            throw VehicleVisual.unsupported("외형 편집이 비활성화되어 있습니다.");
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

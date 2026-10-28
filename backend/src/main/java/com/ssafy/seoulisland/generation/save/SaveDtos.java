package com.ssafy.seoulisland.generation.save;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.ssafy.seoulisland.asset.AssetLifecycleStatus;
import com.ssafy.seoulisland.customization.CustomizationDtos.CustomizationResponse;

import jakarta.validation.constraints.NotNull;
import tools.jackson.databind.JsonNode;

/**
 * 저장(결제)·내 자산·활성 차량 API 요청·응답.
 *
 * <p>저장 요청에는 <b>본문이 없다</b>. 가격·소유자·템플릿 버전은 전부 서버가 정한다
 * (docs/mvp.md:790). 클라이언트가 보낼 수 있는 건 어떤 작업을 저장할지(경로)와
 * 재시도를 구분할 `Idempotency-Key` 뿐이다.
 */
public final class SaveDtos {

    private SaveDtos() {
    }

    /** 저장 성공 응답 형식은 `docs/mvp.md:883-899` 예시를 그대로 따른다. */
    public record SaveResponse(
            UUID operationId,
            UUID assetId,
            VehicleTemplateRef vehicleTemplate,
            long chargedCoins,
            long coinBalance) {
    }

    public record VehicleTemplateRef(String code, int version) {
    }

    public record AssetListResponse(List<AssetItem> items, String nextCursor) {
    }

    /**
     * @param glbUrl               짧게 사는 signed URL. 저장 키는 내보내지 않는다.
     * @param thumbnailUrl         썸네일이 없으면 null
     * @param appearance           {@code {schemaVersion:1, paint:{primary}}} (차가 아니면 null)
     * @param appearanceRevision   외형 리비전 (저장할 때 expectedRevision 으로 보낸다)
     * @param appearanceCapability {@code {schemaVersion:1, primaryPaint}} — 서버 검사 결과에서만 나온다
     */
    public record AssetItem(
            UUID assetId,
            String assetType,
            AssetLifecycleStatus lifecycleStatus,
            VehicleTemplateRef vehicleTemplate,
            String glbUrl,
            String thumbnailUrl,
            Instant createdAt,
            Map<String, Object> appearance,
            Long appearanceRevision,
            Map<String, Object> appearanceCapability,
            String appearanceKind,
            boolean customizable,
            UUID activeCustomizationId,
            String bodyClass,
            String grade,
            String modelCode,
            String sourceUrl) {
    }

    public record ActiveVehicleRequest(
            @NotNull(message = "vehicleAssetId 를 입력해 주세요.")
            UUID vehicleAssetId) {
    }

    /**
     * @param appearanceKind      PROCEDURAL | GLB (차량 꾸미기 §5)
     * @param activeCustomization 장착 preset. GLB 차는 null
     */
    public record ActiveVehicleResponse(UUID worldId, UUID vehicleAssetId, Instant updatedAt,
            String appearanceKind, CustomizationResponse activeCustomization) {
    }

    /**
     * 월드에 들어갈 때 게임이 필요한 전부.
     *
     * <p>목록용 {@link AssetItem} 과 따로 둔다. 목록은 "어떤 차가 있나"를 보여 줄 뿐이라
     * 성능값이 필요 없지만, 실제로 타려면 {@code physics} 와 {@code attachment} 가 있어야
     * 한다. 목록에 성능값을 넣으면 차 열 대를 볼 때마다 쓰지도 않을 설정이 열 번 실려 나간다.
     *
     * <p>고른 차가 없으면 {@code vehicleAssetId} 가 null 이다. 404 가 아니라 200 + null 인
     * 이유는 "아직 안 골랐다"가 정상 상태이기 때문이다. 게임은 이때 기본 차를 쓴다.
     *
     * @param glbUrl 짧게 사는 signed URL. 저장 키는 내보내지 않는다.
     */
    public record ActiveVehicleDetail(
            UUID worldId,
            UUID vehicleAssetId,
            VehicleTemplateDetail vehicleTemplate,
            String glbUrl,
            String thumbnailUrl,
            Instant updatedAt,
            Map<String, Object> appearance,
            Long appearanceRevision,
            Map<String, Object> appearanceCapability,
            String appearanceKind,
            CustomizationResponse activeCustomization) {

        public static ActiveVehicleDetail none(UUID worldId) {
            return new ActiveVehicleDetail(worldId, null, null, null, null, null, null, null, null, null, null);
        }
    }

    /**
     * 차의 성능과 붙임새.
     *
     * <p>{@code physics} 와 {@code attachment} 는 {@code vehicle_templates} 에 JSON 으로
     * 들어 있는 것을 <b>그대로</b> 내보낸다. 서버가 모양을 정의하지 않는 이유는, 이 값이
     * 게임 클라이언트와 콘텐츠 팀 사이의 약속이고 서버는 전달만 하기 때문이다.
     * 서버가 중간에서 구조를 고치면 템플릿을 늘릴 때마다 서버도 같이 고쳐야 한다.
     */
    public record VehicleTemplateDetail(
            String code,
            int version,
            JsonNode physics,
            JsonNode attachment,
            /** 이 차에 적용된 성능 모델 (V41 · 없으면 null = 템플릿 그대로). physics 는 이미 이 모델 값 */
            JsonNode model) {
    }

    public record WorldSummary(UUID id, String code, String name) {
    }

    public record WorldListResponse(List<WorldSummary> items) {
    }
}

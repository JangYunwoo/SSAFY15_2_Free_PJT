package com.ssafy.seoulisland.generation.save;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import com.ssafy.seoulisland.asset.AssetLifecycleStatus;

import jakarta.validation.constraints.NotNull;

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
     * @param glbUrl       짧게 사는 signed URL. 저장 키는 내보내지 않는다.
     * @param thumbnailUrl 썸네일이 없으면 null
     */
    public record AssetItem(
            UUID assetId,
            String assetType,
            AssetLifecycleStatus lifecycleStatus,
            VehicleTemplateRef vehicleTemplate,
            String glbUrl,
            String thumbnailUrl,
            Instant createdAt) {
    }

    public record ActiveVehicleRequest(
            @NotNull(message = "vehicleAssetId 를 입력해 주세요.")
            UUID vehicleAssetId) {
    }

    public record ActiveVehicleResponse(UUID worldId, UUID vehicleAssetId, Instant updatedAt) {
    }
}

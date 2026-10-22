package com.ssafy.seoulisland.customization;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import tools.jackson.databind.JsonNode;

/**
 * 차량 꾸미기 API 요청·응답 (docs/api/vehicle-customization-api.md §2~§5).
 *
 * <p>요청 본문에 {@code playerId} 는 없다. 행위자는 세션에서만 나온다. {@code data} 는 JsonNode 로 받아
 * 서버 validator 가 모르는 필드·null·형식을 직접 판정한다 (DTO 로 받으면 Jackson 이 조용히 버린다).
 */
public final class CustomizationDtos {

    private CustomizationDtos() {
    }

    public record TemplateRef(String code, int version) {
    }

    // --- 기준 차량 ------------------------------------------------------------

    public record BaseVehicleResponse(
            UUID vehicleAssetId,
            String appearanceKind,
            TemplateRef vehicleTemplate,
            UUID activeCustomizationId,
            boolean created) {
    }

    // --- 템플릿 ---------------------------------------------------------------

    public record StockDecal(String stockId, String label, int width, int height, String tint, String rawRgbaSha256) {
    }

    public record TemplateResponse(
            UUID vehicleAssetId,
            String templateCode,
            int templateVersion,
            JsonNode manifest,
            List<StockDecal> stockDecals) {
    }

    // --- preset ---------------------------------------------------------------

    /** {@code data.decals[].ref.kind = "upload"} 파일의 짧은 signed URL. 저장 키는 내보내지 않는다. */
    public record DecalFile(UUID fileId, String url, Instant urlExpiresAt, int width, int height, String rawRgbaSha256) {
    }

    /** bodyClass: 어느 차종 옆면 마스크로 합성한 cache 인가 (로드맵 7단계) */
    public record PreviewSide(String url, String rawRgbaSha256, String bodyClass) {
    }

    public record Preview(PreviewSide left, PreviewSide right) {
    }

    public record CustomizationResponse(
            UUID customizationId,
            UUID vehicleAssetId,
            String name,
            String templateCode,
            int templateVersion,
            JsonNode data,
            long version,
            boolean active,
            List<DecalFile> decalFiles,
            Preview preview,
            Instant createdAt,
            Instant updatedAt,
            List<String> compatibleBodyClasses) {
    }

    public record CustomizationPage(List<CustomizationResponse> items, String nextCursor) {
    }

    public record CreateRequest(UUID vehicleAssetId, String name, JsonNode data, Boolean activate) {
    }

    public record PatchRequest(Long version, String name, JsonNode data) {
    }

    public record CloneRequest(String name) {
    }

    public record ActivateRequest(UUID customizationId, Long version) {
    }

    public record ActivateResponse(UUID vehicleAssetId, UUID customizationId, long version, Instant updatedAt) {
    }

    /** bodyClass 가 없으면 OPEN (예전 클라이언트) */
    public record ArtifactRequest(Long version, UUID fileId, String rawRgbaSha256, String bodyClass) {
    }

    public record ArtifactResponse(String side, String rawRgbaSha256, String url) {
    }

    public record DecalRequest(UUID fileId) {
    }

    public record DecalResponse(UUID fileId, int width, int height, String rawRgbaSha256, String url,
            Instant urlExpiresAt) {
    }
}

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
            List<String> compatibleBodyClasses,
            SnapshotSummary snapshot) {
    }

    /** 사진에서 만든 디자인의 출처 (11단계 저장 기록) */
    public record PhotoOrigin(UUID jobId, String candidateId, String style) {
    }

    /**
     * 한 버전의 저장 기록 (바꿀 수 없음). 저장 때 차의 성능 모델 · 사진 출처 · 템플릿 · 데이터 해시.
     * 이 기능 전에 만든 preset 은 다음 저장 전까지 없음(null).
     */
    public record SnapshotSummary(UUID snapshotId, long version, String name, String bodyClass, String gradeCode,
            String modelCode, String templateCode, int templateVersion, String source, String dataSha256,
            PhotoOrigin photo, Instant createdAt) {
    }

    public record CustomizationPage(List<CustomizationResponse> items, String nextCursor) {
    }

    /** origin: 사진 분석 후보를 골라 만든 경우 그 작업 · 후보 (서버가 내 작업 · 실제 후보인지 확인) */
    public record CreateRequest(UUID vehicleAssetId, String name, JsonNode data, Boolean activate, Origin origin) {
    }

    public record Origin(UUID jobId, String candidateId) {
    }

    public record PatchRequest(Long version, String name, JsonNode data) {
    }

    /** 12단계: 산 디자인을 내 차에 */
    public record ApplyLicenseRequest(UUID vehicleAssetId, Boolean activate) {
    }

    public record CloneRequest(String name) {
    }

    public record ActivateRequest(UUID customizationId, Long version) {
    }

    public record ActivateResponse(UUID vehicleAssetId, UUID customizationId, long version, Instant updatedAt) {
    }

    /**
     * bodyClass 가 없으면 OPEN (예전 클라이언트). realModel: 어느 실제 차 모델 옆면 마스크로 합성했는가
     * (chassis-sides.v2.json models 열쇠 · 없으면 차종 박스 영역으로 합성한 것)
     */
    public record ArtifactRequest(Long version, UUID fileId, String rawRgbaSha256, String bodyClass, String realModel) {
    }

    public record ArtifactResponse(String side, String rawRgbaSha256, String url) {
    }

    public record DecalRequest(UUID fileId) {
    }

    public record DecalResponse(UUID fileId, int width, int height, String rawRgbaSha256, String url,
            Instant urlExpiresAt) {
    }
}

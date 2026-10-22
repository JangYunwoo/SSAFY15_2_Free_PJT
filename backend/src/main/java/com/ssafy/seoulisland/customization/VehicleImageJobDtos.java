package com.ssafy.seoulisland.customization;

import java.time.Instant;
import java.util.UUID;

import tools.jackson.databind.JsonNode;

/**
 * 사진 분석 API 요청·응답 (docs/api/vehicle-customization-api.md §6·§7).
 *
 * <p>worker 보고의 {@code candidates}·{@code analysis} 는 JsonNode 로 받아 서버가 직접 검증한다.
 */
public final class VehicleImageJobDtos {

    private VehicleImageJobDtos() {
    }

    // --- 사용자 ---------------------------------------------------------------

    /** rightsConfirmed: 사용자가 이 사진을 올릴 권리가 있다고 확인함 (true 여야 접수) */
    public record AnalyzeRequest(UUID fileId, UUID vehicleAssetId, String templateCode, Integer templateVersion,
            Boolean rightsConfirmed) {
    }

    public record JobAccepted(UUID jobId, String status, int attempt) {
    }

    public record JobCancelled(UUID jobId, String status) {
    }

    public record JobError(String code, String message, String reason) {
    }

    public record JobResponse(
            UUID jobId,
            UUID vehicleAssetId,
            String status,
            int progressPercent,
            int attempt,
            boolean retryable,
            JobError error,
            JsonNode candidates,
            Instant createdAt,
            Instant updatedAt) {
    }

    // --- worker --------------------------------------------------------------

    public record ClaimedTemplate(String code, int version) {
    }

    public record ClaimedSource(String downloadUrl, String mimeType, long sizeBytes, String checksum) {
    }

    public record ClaimedLimits(long maxBytes, int minSidePx, long maxPixels) {
    }

    /** {@code leaseToken} 은 이번 한 번만 평문으로 나간다. DB 에는 SHA-256 만 남는다. */
    public record ClaimResponse(
            UUID jobId,
            int attempt,
            String leaseToken,
            Instant leaseExpiresAt,
            UUID vehicleAssetId,
            ClaimedTemplate template,
            ClaimedSource source,
            ClaimedLimits limits) {
    }

    public record HeartbeatRequest(Integer attempt, String status, Integer progressPercent) {
    }

    public record HeartbeatResponse(UUID jobId, String status, boolean cancelRequested, Instant leaseExpiresAt) {
    }

    public record CompleteRequest(Integer attempt, JsonNode candidates, JsonNode analysis) {
    }

    public record CompleteResponse(UUID jobId, String status) {
    }

    public record FailRequest(Integer attempt, String errorCode, String errorMessage, Boolean retryable, String reason) {
    }

    public record FailResponse(UUID jobId, String status, boolean retryable) {
    }
}

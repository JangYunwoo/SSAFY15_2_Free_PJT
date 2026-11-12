package com.ssafy.seoulisland.generation.worker;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.ssafy.seoulisland.generation.GenerationMode;
import com.ssafy.seoulisland.generation.JobStatus;
import com.ssafy.seoulisland.generation.JobType;
import com.ssafy.seoulisland.generation.ValidationStatus;
import com.ssafy.seoulisland.generation.ViewRole;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * worker 내부 API 요청·응답.
 *
 * <p>{@code leaseToken} 평문은 claim 응답 딱 한 번만 나간다. 이후 호출은 헤더로 보낸다.
 */
public final class WorkerDtos {

    private WorkerDtos() {
    }

    /** 입력 이미지 한 장. {@code downloadUrl} 은 짧게 사는 presigned GET 이다. */
    public record ClaimedInput(
            ViewRole viewRole,
            String downloadUrl,
            String mimeType,
            Long sizeBytes,
            String checksum) {
    }

    /** 결과물 업로드 티켓. 키가 해당 작업 경로로 제한된다. */
    public record UploadTicket(
            UUID fileId,
            String url,
            String method,
            Map<String, String> requiredHeaders) {
    }

    public record ClaimedTemplate(String code, int version, Object limitConfig) {
    }

    public record ClaimedStyle(String code, int version,
            Object shaderConfig, Object materialConfig, Object paletteConfig) {
    }

    /**
     * claim 성공 응답. 큐가 비면 `204 No Content` 라 본문이 없다.
     *
     * @param generationMode 생성 모드 (LEGACY · GAME_DESIGN · REALISTIC_PHOTO). 서버가 enum 으로 정한 값만 나간다.
     *                       예전 worker 는 무시해도 된다 (지금은 모든 모드가 같은 파이프라인).
     */
    public record ClaimResponse(
            UUID jobId,
            String leaseToken,
            Instant leaseExpiresAt,
            JobType jobType,
            String modelName,
            String modelVersion,
            int attemptCount,
            GenerationMode generationMode,
            ClaimedTemplate vehicleTemplate,
            ClaimedStyle styleProfile,
            List<ClaimedInput> inputs,
            Map<String, UploadTicket> upload,
            ClaimedProfile profile,
            Map<String, Object> content) {
    }

    /**
     * 작업의 생성 프로필 (8번 공통 플랫폼). 차량 작업도 들어 있지만 예전 worker 는 무시해도 된다.
     *
     * @param limitConfig 서버가 결과 GLB 를 검사할 기준 (프로필 기준, 없으면 차량 템플릿 기준)
     */
    public record ClaimedProfile(String code, String kind, String outputKind, Object limitConfig, Object inputRules) {
    }

    public record HeartbeatRequest(
            @NotNull(message = "status 는 필수입니다.")
            JobStatus status,

            @Min(value = 0, message = "progressPercent 는 0 이상이어야 합니다.")
            @Max(value = 100, message = "progressPercent 는 100 이하여야 합니다.")
            int progressPercent) {
    }

    /**
     * @param cancelRequested 사용자가 취소를 요청했다. worker 는 여기서 멈춘다 (docs/mvp.md:792).
     */
    public record HeartbeatResponse(
            UUID jobId,
            JobStatus status,
            boolean cancelRequested,
            Instant leaseExpiresAt) {
    }

    public record CompleteRequest(
            @NotNull(message = "modelFileId 는 필수입니다.")
            UUID modelFileId,

            UUID thumbnailFileId,

            @NotNull @Min(value = 0, message = "polygonCount 는 0 이상이어야 합니다.")
            Integer polygonCount,

            @NotNull @Min(value = 1, message = "fileSizeBytes 는 1 이상이어야 합니다.")
            Long fileSizeBytes,

            @NotNull @DecimalMin(value = "0.001", message = "widthM 는 0보다 커야 합니다.")
            BigDecimal widthM,

            @NotNull @DecimalMin(value = "0.001", message = "heightM 는 0보다 커야 합니다.")
            BigDecimal heightM,

            @NotNull @DecimalMin(value = "0.001", message = "lengthM 는 0보다 커야 합니다.")
            BigDecimal lengthM,

            Map<String, Object> metadata,

            /** 월드 LOD 결과 파일 (프로필 {@code lod.count >= 2} 일 때, claim 의 {@code upload.lod} 티켓) */
            UUID lodFileId,

            @Min(value = 0, message = "lodPolygonCount 는 0 이상이어야 합니다.")
            Integer lodPolygonCount,

            @Min(value = 1, message = "lodFileSizeBytes 는 1 이상이어야 합니다.")
            Long lodFileSizeBytes) {

        /** LOD 가 없는 예전 보고 (차량). */
        public CompleteRequest(UUID modelFileId, UUID thumbnailFileId, Integer polygonCount, Long fileSizeBytes,
                BigDecimal widthM, BigDecimal heightM, BigDecimal lengthM, Map<String, Object> metadata) {
            this(modelFileId, thumbnailFileId, polygonCount, fileSizeBytes, widthM, heightM, lengthM, metadata,
                    null, null, null);
        }
    }

    public record CompleteResponse(
            UUID jobId,
            JobStatus status,
            ValidationStatus validationStatus,
            List<String> validationFailures) {
    }

    public record FailRequest(
            @NotBlank(message = "errorCode 는 필수입니다.")
            @Size(max = 60, message = "errorCode 가 너무 깁니다.")
            String errorCode,

            @Size(max = 500, message = "errorMessage 가 너무 깁니다.")
            String errorMessage,

            boolean retryable,

            /**
             * worker 내부 세부 단계 (예: INPUT_CHECK · GENERATE · GLB_CHECK · UPLOAD). 선택.
             * heartbeat 상태보다 잘게 나눠 운영자가 어느 단계에서 죽었는지 구분하게 한다. 로그에만 남긴다.
             */
            @Size(max = 40, message = "failedStage 가 너무 깁니다.")
            @Pattern(regexp = "^[A-Z_]*$", message = "failedStage 는 대문자와 _ 만 쓸 수 있습니다.")
            String failedStage) {
    }

    public record FailResponse(
            UUID jobId,
            JobStatus status,
            int attemptCount) {
    }
}

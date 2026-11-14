package com.ssafy.seoulisland.generation.job;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import com.ssafy.seoulisland.economy.GenerationChargeStatus;
import com.ssafy.seoulisland.generation.GenerationMode;
import com.ssafy.seoulisland.generation.JobStatus;
import com.ssafy.seoulisland.generation.ValidationStatus;
import com.ssafy.seoulisland.generation.ViewRole;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/**
 * 생성 작업 API 요청·응답.
 *
 * <p>클라이언트가 보낼 수 있는 것은 <b>어떤 이미지를 어느 방향으로 쓸지</b>와
 * <b>어떤 차량 템플릿 코드를 쓸지</b>뿐이다. 모델 이름·모델 버전·템플릿 버전·
 * 스타일 버전·가격·소유자는 전부 서버가 정한다 (docs/mvp.md §14).
 */
public final class GenerationJobDtos {

    private GenerationJobDtos() {
    }

    /**
     * @param vehicleTemplateCode 비우면 서버 기본 템플릿. <b>버전은 받지 않는다</b> —
     *                            서버가 ACTIVE 중 최신 버전을 골라 작업에 못 박는다.
     * @param inputs              FRONT 1장 필수, BACK·LEFT·RIGHT 선택 (최대 4장)
     * @param mode                생성 모드 ({@link GenerationMode}). 비우면 LEGACY (기존 클라이언트).
     *                            GAME_DESIGN · REALISTIC_PHOTO 는 베타 대상만 (아니면 403), 모르는 값은 400.
     *                            문자열로 받아 서버가 직접 해석한다 — worker 에는 해석한 enum 만 간다.
     */
    public record CreateJobRequest(
            @Size(max = 60, message = "vehicleTemplateCode 가 너무 깁니다.")
            String vehicleTemplateCode,

            @NotEmpty(message = "이미지를 최소 1장 넣어 주세요.")
            @Size(max = 4, message = "이미지는 최대 4장까지 넣을 수 있습니다.")
            List<@NotNull @Valid JobInput> inputs,

            @Size(max = 30, message = "mode 가 너무 깁니다.")
            String mode,
            tools.jackson.databind.JsonNode sameSubjectConfirmed) {

        public Boolean subjectConfirmation() {
            if (sameSubjectConfirmed == null || sameSubjectConfirmed.isNull()) return null;
            if (!sameSubjectConfirmed.isBoolean()) {
                throw com.ssafy.seoulisland.global.error.ApiV1Exception.of(
                        com.ssafy.seoulisland.global.error.ErrorCode.INVALID_REQUEST, "sameSubjectConfirmed 는 boolean 이어야 합니다.");
            }
            return sameSubjectConfirmed.booleanValue();
        }

        public CreateJobRequest(String vehicleTemplateCode, List<JobInput> inputs, String mode) {
            this(vehicleTemplateCode, inputs, mode, null);
        }

        /** mode 를 보내지 않는 기존 요청 (LEGACY) */
        public CreateJobRequest(String vehicleTemplateCode, List<JobInput> inputs) {
            this(vehicleTemplateCode, inputs, null, null);
        }
    }

    public record JobInput(
            @NotNull(message = "fileId 를 입력해 주세요.")
            UUID fileId,

            @NotNull(message = "viewRole 을 입력해 주세요.")
            ViewRole viewRole) {
    }

    /**
     * 생성 요청 접수 응답 (202). 작업은 worker 가 비동기로 처리한다.
     *
     * @param chargedCoins 이번 접수로 차감한 코인 (무료 설정이면 0). 서버 설정에서 온 값이다.
     * @param coinBalance  차감 직후 잔액. 같은 키 재요청이면 처음 응답 시점의 값이다.
     * @param mode         작업에 못 박은 생성 모드. 이 필드 전에 남긴 재요청 응답이면 null 일 수 있다.
     */
    public record JobAcceptedResponse(
            UUID jobId,
            JobStatus status,
            int attemptCount,
            int userRetryCount,
            Instant createdAt,
            long chargedCoins,
            long coinBalance,
            GenerationMode mode) {
    }

    /**
     * 작업 상태 조회 응답.
     *
     * @param artifact 검사 결과. 5단계 전까지는 항상 null 이다.
     * @param mode     생성 모드 (기존 작업은 LEGACY). 새로고침 · 재로그인 뒤 복구도 같은 값을 본다.
     */
    public record JobDetailResponse(
            UUID jobId,
            JobStatus status,
            int progressPercent,
            String errorCode,
            String errorMessage,
            int attemptCount,
            int userRetryCount,
            boolean cancelRequested,
            VehicleTemplateView vehicleTemplate,
            String modelName,
            String modelVersion,
            List<JobInputView> inputs,
            Instant createdAt,
            Instant startedAt,
            Instant finishedAt,
            ArtifactView artifact,
            ChargeView charge,
            GenerationMode mode,
            Boolean sameSubjectConfirmed) {
    }

    /**
     * 가장 최근 시도의 생성 비용. 무료로 만든 작업이면 null 이다.
     *
     * @param status HELD(진행 중) · CAPTURED(성공 확정) · REFUNDED(실패·취소 환불)
     */
    public record ChargeView(
            long amount,
            GenerationChargeStatus status,
            int chargeSeq,
            Instant chargedAt,
            Instant settledAt) {
    }

    /**
     * 검사 결과와 미리보기.
     *
     * @param previewUrl          검사를 통과했을 때만 채워지는 짧게 사는 signed URL.
     *                            FAILED·PENDING 이면 null 이다 — 통과하지 않은 결과는
     *                            보여 주지 않는다 (docs/mvp.md:973).
     * @param previewUrlExpiresAt 위 URL 이 만료되는 시각. 지나면 상태를 다시 조회한다.
     * @param expiresAt           저장하지 않으면 결과가 삭제되는 시각 (7일)
     */
    public record ArtifactView(
            ValidationStatus validationStatus,
            Integer polygonCount,
            Long fileSizeBytes,
            BigDecimal widthM,
            BigDecimal heightM,
            BigDecimal lengthM,
            Object validationReport,
            String previewUrl,
            String thumbnailUrl,
            Instant previewUrlExpiresAt,
            Instant expiresAt) {
    }

    public record VehicleTemplateView(String code, int version) {
    }

    /**
     * 생성에 쓴 입력 그림.
     *
     * @param previewUrl 주인에게만 주는 짧게 사는 signed URL (원본과 결과 비교 · 새로고침 뒤에도). 파일을 지웠으면 null
     */
    public record JobInputView(UUID fileId, ViewRole viewRole, String previewUrl) {
    }
}

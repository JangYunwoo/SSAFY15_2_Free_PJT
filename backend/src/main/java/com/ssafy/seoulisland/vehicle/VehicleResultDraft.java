package com.ssafy.seoulisland.vehicle;

import java.util.UUID;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.generation.GenerationArtifactRepository;
import com.ssafy.seoulisland.generation.GenerationJob;
import com.ssafy.seoulisland.generation.GenerationJobRepository;
import com.ssafy.seoulisland.generation.JobStatus;
import com.ssafy.seoulisland.generation.JobType;
import com.ssafy.seoulisland.generation.ValidationStatus;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;

/**
 * 저장 전 생성 결과(작업)를 착석 · 외형 채팅으로 해석해도 되는지 (1116 기능 2).
 *
 * <p>아직 차(asset)가 없으므로 작업으로 확인한다: 내 작업 · 차 생성 · 성공 · AI v2 모드 · 검사 통과.
 * 아무것도 저장하지 않는다. 저장된 차의 편집은 기존 {@code /me/vehicles/{id}/seat} 그대로.
 */
@Service
public class VehicleResultDraft {
    private final GenerationJobRepository jobs;
    private final GenerationArtifactRepository artifacts;
    private final VehicleSeatAccess seatAccess;
    private final VehicleAppearanceService seats;

    public VehicleResultDraft(GenerationJobRepository jobs, GenerationArtifactRepository artifacts,
            VehicleSeatAccess seatAccess, VehicleAppearanceService seats) {
        this.jobs = jobs;
        this.artifacts = artifacts;
        this.seatAccess = seatAccess;
        this.seats = seats;
    }

    /** 결과 화면 편집이 켜져 있고 착석 편집 대상 회원인지 */
    public boolean enabled(UUID playerId) {
        return seats.resultEditEnabled() && seatAccess.allows(playerId);
    }

    /** 남의 작업 · 없는 작업은 404, 꺼짐 · 대상 아님은 403, 편집할 수 없는 결과는 400/409. 통과하면 편집 능력 */
    @Transactional(readOnly = true)
    public VehicleAppearance.Capability capability(UUID playerId, UUID jobId) {
        if (!enabled(playerId)) throw ApiV1Exception.of(ErrorCode.NOT_OWNER);
        GenerationJob job = jobs.findByIdAndRequesterPlayerId(jobId, playerId)
                .filter(found -> found.getJobType() == JobType.IMAGE_TO_VEHICLE)
                .orElseThrow(ApiV1Exception::notFound);
        if (job.getStatus() != JobStatus.SUCCEEDED) throw ApiV1Exception.of(ErrorCode.ARTIFACT_NOT_READY);
        if (!VehicleAiV2Access.V2_MODES.contains(job.getGenerationMode())) throw ApiV1Exception.of(ErrorCode.INVALID_APPEARANCE);
        var artifact = artifacts.findByGenerationJobId(jobId)
                .filter(found -> found.getValidationStatus() == ValidationStatus.PASSED)
                .orElseThrow(() -> ApiV1Exception.of(ErrorCode.ARTIFACT_NOT_READY));
        return seats.draftCapability(artifact.getValidationReportJson());
    }
}

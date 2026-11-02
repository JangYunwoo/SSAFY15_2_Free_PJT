package com.ssafy.seoulisland.customization;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * 사진 분석 작업의 저장 위치 (8번 4단계 — 공통 대기열).
 *
 * <p>대기열 · lease · heartbeat · 취소 · 시간 초과는 {@code generation_jobs}(job_type · profile =
 * {@code PHOTO_STYLE_ANALYSIS}) 한 표에 있고, 분석에만 있는 값은 {@code photo_analysis_jobs},
 * 결과 후보는 {@code photo_analysis_results} 에 있다. 읽기는 예전 모양 그대로인 {@code photo_analysis_jobs_view}.
 *
 * <p>예전 {@code vehicle_image_jobs} 는 읽기 전용이다 (V20261031142434). API 의 상태 이름은 그대로이고,
 * 공통 상태와는 아래처럼 1:1 이다 (순서도 같다).
 * <pre>
 * QUEUED=QUEUED · ANALYZING=PREPROCESSING · REMOVING_BACKGROUND=GENERATING · EXTRACTING_STYLE=STYLING
 * GENERATING=OPTIMIZING · COMPLETED=SUCCEEDED · FAILED · TIMEOUT · CANCELLED 같음
 * </pre>
 */
@Component
public class PhotoAnalysisQueue {

    public static final String JOB_TYPE = "PHOTO_STYLE_ANALYSIS";
    public static final String PROFILE = "PHOTO_STYLE_ANALYSIS";
    static final String MODEL_NAME = "photo-style-analysis";
    static final String MODEL_VERSION = "v1";

    static final String VIEW = "photo_analysis_jobs_view";

    private static final Map<String, String> TO_QUEUE = Map.of(
            "QUEUED", "QUEUED",
            "ANALYZING", "PREPROCESSING",
            "REMOVING_BACKGROUND", "GENERATING",
            "EXTRACTING_STYLE", "STYLING",
            "GENERATING", "OPTIMIZING",
            "COMPLETED", "SUCCEEDED",
            "FAILED", "FAILED",
            "TIMEOUT", "TIMEOUT",
            "CANCELLED", "CANCELLED");

    private final JdbcClient db;

    public PhotoAnalysisQueue(JdbcClient db) {
        this.db = db;
    }

    /** API 상태 이름 → 공통 대기열 상태 */
    public static String toQueueStatus(String analysisStatus) {
        String mapped = TO_QUEUE.get(analysisStatus);
        if (mapped == null) {
            throw new IllegalArgumentException("모르는 사진 분석 상태: " + analysisStatus);
        }
        return mapped;
    }

    void insert(UUID jobId, UUID playerId, UUID vehicleAssetId, UUID sourceFileId, String templateCode,
            int templateVersion, UUID operationId, Instant now) {
        db.sql("""
                INSERT INTO generation_jobs (id, requester_player_id, job_type, profile_code, style_profile_id,
                       model_name, model_version, status, progress_percent, request_operation_id, created_at)
                VALUES (?, ?, ?, ?, (SELECT s.id FROM asset_style_profiles s WHERE s.code = 'seoul-island'
                                      ORDER BY s.version DESC LIMIT 1),
                        ?, ?, 'QUEUED', 0, ?, ?)
                """).params(jobId, playerId, JOB_TYPE, PROFILE, MODEL_NAME, MODEL_VERSION, operationId, utc(now))
                .update();
        db.sql("""
                INSERT INTO photo_analysis_jobs (job_id, vehicle_asset_id, source_file_id, template_code, template_version,
                       queued_at, updated_at, rights_confirmed_at, source_metadata_stripped)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, TRUE)
                """).params(jobId, vehicleAssetId, sourceFileId, templateCode, templateVersion, utc(now), utc(now),
                        utc(now)).update();
    }

    /** 사용자 재시도: attempt(1~3) = user_retry_count + 1. lease · 오류 · 취소 요청을 비운다. */
    void requeue(UUID jobId, int attempt, Instant now) {
        db.sql("""
                UPDATE generation_jobs
                   SET status = 'QUEUED', user_retry_count = ?, progress_percent = 0,
                       error_code = NULL, error_message = NULL,
                       leased_by = NULL, lease_token_hash = NULL, lease_expires_at = NULL, heartbeat_at = NULL,
                       cancel_requested_at = NULL, started_at = NULL, finished_at = NULL, next_attempt_at = NULL
                 WHERE id = ?
                """).params(attempt - 1, jobId).update();
        db.sql("""
                UPDATE photo_analysis_jobs SET retryable = FALSE, error_reason = NULL, queued_at = ?, updated_at = ?
                 WHERE job_id = ?
                """).params(utc(now), utc(now), jobId).update();
    }

    /** 취소 확정. 진행 중이었으면 취소 요청 시각도 남긴다. lease 를 끊어 이후 worker 보고는 JOB_LEASE_LOST. */
    void cancel(UUID jobId, boolean running, Instant now) {
        db.sql("""
                UPDATE generation_jobs
                   SET status = 'CANCELLED', cancel_requested_at = ?,
                       leased_by = NULL, lease_token_hash = NULL, lease_expires_at = NULL, finished_at = ?
                 WHERE id = ?
                """).params(running ? utc(now) : null, utc(now), jobId).update();
        db.sql("UPDATE photo_analysis_jobs SET retryable = FALSE, updated_at = ? WHERE job_id = ?")
                .params(utc(now), jobId).update();
    }

    /** 원본 사진을 지웠다: 다시 시도할 수 없다. */
    void markNotRetryable(UUID jobId) {
        db.sql("UPDATE photo_analysis_jobs SET retryable = FALSE, updated_at = now() WHERE job_id = ?")
                .param(jobId).update();
    }

    /** 가장 오래 기다린 QUEUED 사진 분석 한 건을 잠그고 집는다 (잠긴 행은 건너뜀). */
    Optional<UUID> pickQueued() {
        return db.sql("""
                SELECT j.id FROM generation_jobs j JOIN photo_analysis_jobs p ON p.job_id = j.id
                 WHERE j.status = 'QUEUED' AND j.job_type = 'PHOTO_STYLE_ANALYSIS'
                 ORDER BY p.queued_at, j.id
                 LIMIT 1
                 FOR UPDATE OF j SKIP LOCKED
                """).query(UUID.class).optional();
    }

    void claim(UUID jobId, int progress, String workerId, String tokenHash, Instant expiresAt, Instant now) {
        db.sql("""
                UPDATE generation_jobs
                   SET status = 'PREPROCESSING', progress_percent = ?, leased_by = ?, lease_token_hash = ?,
                       lease_expires_at = ?, heartbeat_at = ?, started_at = COALESCE(started_at, ?)
                 WHERE id = ?
                """).params(progress, workerId, tokenHash, utc(expiresAt), utc(now), utc(now), jobId).update();
        touch(jobId, now);
    }

    void heartbeat(UUID jobId, String analysisStatus, int progress, Instant expiresAt, Instant now) {
        db.sql("""
                UPDATE generation_jobs
                   SET status = ?, progress_percent = ?, lease_expires_at = ?, heartbeat_at = ?
                 WHERE id = ?
                """).params(toQueueStatus(analysisStatus), progress, utc(expiresAt), utc(now), jobId).update();
        touch(jobId, now);
    }

    void saveResult(UUID jobId, String candidatesJson, String analysisJson, Instant now) {
        db.sql("""
                INSERT INTO photo_analysis_results (job_id, candidates_json, analysis_json, created_at)
                VALUES (?, CAST(? AS jsonb), CAST(? AS jsonb), ?)
                ON CONFLICT (job_id) DO UPDATE SET candidates_json = EXCLUDED.candidates_json,
                    analysis_json = EXCLUDED.analysis_json, created_at = EXCLUDED.created_at
                """).params(jobId, candidatesJson, analysisJson, utc(now)).update();
    }

    void complete(UUID jobId, int progress, Instant now) {
        db.sql("""
                UPDATE generation_jobs
                   SET status = 'SUCCEEDED', progress_percent = ?, error_code = NULL, error_message = NULL,
                       leased_by = NULL, lease_token_hash = NULL, lease_expires_at = NULL, finished_at = ?
                 WHERE id = ?
                """).params(progress, utc(now), jobId).update();
        db.sql("""
                UPDATE photo_analysis_jobs SET retryable = FALSE, error_reason = NULL, updated_at = ? WHERE job_id = ?
                """).params(utc(now), jobId).update();
    }

    /** {@code status} 는 FAILED 또는 TIMEOUT */
    void fail(UUID jobId, String status, boolean retryable, String code, String message, String reason, Instant now) {
        db.sql("""
                UPDATE generation_jobs
                   SET status = ?, error_code = ?, error_message = ?,
                       leased_by = NULL, lease_token_hash = NULL, lease_expires_at = NULL, finished_at = ?
                 WHERE id = ?
                """).params(toQueueStatus(status), code, message, utc(now), jobId).update();
        db.sql("""
                UPDATE photo_analysis_jobs SET retryable = ?, error_reason = ?, updated_at = ? WHERE job_id = ?
                """).params(retryable, reason, utc(now), jobId).update();
    }

    /**
     * 시간 초과 회수: 너무 오래 기다린 QUEUED 와 lease 가 끝난 실행 중 작업을 TIMEOUT 으로.
     * 잠긴 행(worker 가 지금 보고 중)은 건너뛰고 다음 회차에 본다.
     */
    List<UUID> timeoutExpired(Instant queuedBefore, Instant now, String message, int maxAttempts, int batch) {
        return db.sql("""
                WITH picked AS (
                    SELECT j.id FROM generation_jobs j JOIN photo_analysis_jobs p ON p.job_id = j.id
                     WHERE j.job_type = 'PHOTO_STYLE_ANALYSIS'
                       AND ((j.status = 'QUEUED' AND p.queued_at < ?)
                            OR (j.status IN ('PREPROCESSING', 'GENERATING', 'STYLING', 'OPTIMIZING', 'VALIDATING')
                                AND j.lease_expires_at < ?))
                     ORDER BY j.id
                     LIMIT ?
                     FOR UPDATE OF j SKIP LOCKED),
                timed AS (
                    UPDATE generation_jobs j
                       SET status = 'TIMEOUT', error_code = 'JOB_TIMEOUT', error_message = ?,
                           leased_by = NULL, lease_token_hash = NULL, lease_expires_at = NULL, finished_at = ?
                      FROM picked WHERE j.id = picked.id
                    RETURNING j.id, j.user_retry_count)
                UPDATE photo_analysis_jobs p
                   SET error_reason = NULL, retryable = (timed.user_retry_count + 1 < ?), updated_at = ?
                  FROM timed WHERE p.job_id = timed.id
                RETURNING p.job_id
                """).params(utc(queuedBefore), utc(now), batch, message, utc(now), maxAttempts, utc(now))
                .query(UUID.class).list();
    }

    private void touch(UUID jobId, Instant now) {
        db.sql("UPDATE photo_analysis_jobs SET updated_at = ? WHERE job_id = ?").params(utc(now), jobId).update();
    }

    private static OffsetDateTime utc(Instant instant) {
        return CustomizationStore.utc(instant);
    }
}

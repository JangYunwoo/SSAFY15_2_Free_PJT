-- photo_analysis_common_queue
--
-- 8번 작업 추가할 일 4단계: 사진 분석(B, vehicle_image_jobs)을 공통 대기열(generation_jobs)의
-- 프로필 PHOTO_STYLE_ANALYSIS(output_kind = JSON)로 옮긴다.
--
--   - 대기열 · lease · heartbeat · 취소 · 시간 초과 · 관리자 검색 · 지표는 generation_jobs 한 표다.
--     분석에만 있는 값(차 · 원본 · 템플릿 · retryable · error_reason · queued_at · 동의)은 photo_analysis_jobs,
--     결과 후보 JSON 은 photo_analysis_results 에 둔다.
--   - 상태 이름은 API 에서 예전 그대로 보인다 (photo_analysis_jobs_view 가 바꿔 읽는다):
--       QUEUED=QUEUED, ANALYZING=PREPROCESSING, REMOVING_BACKGROUND=GENERATING, EXTRACTING_STYLE=STYLING,
--       GENERATING=OPTIMIZING, COMPLETED=SUCCEEDED, FAILED · TIMEOUT · CANCELLED 같음. 순서도 같다.
--     attempt(1~3) = user_retry_count + 1.
--   - 진행 중 작업 유실 없음: 기존 행(진행 중 · lease 포함)을 같은 id 로 모두 옮긴다. worker 가 들고 있는
--     lease token 해시 · worker id · attempt 가 그대로라 다음 heartbeat 부터 새 경로로 이어진다.
--   - 기존 표 vehicle_image_jobs · vehicle_image_job_results 는 지우지 않고 읽기 전용으로 남긴다 (트리거로 추가 · 수정 거부).
--     배포 중 예전 앱이 쓰려 하면 오류가 나서 worker · 사용자가 다시 시도하게 되고, 조용히 갈라지지 않는다.
--   - 재화를 쓰지 않고 실패해도 preset 그대로라는 B 의 규칙은 프로필 데이터(price 0 · failurePolicy)로 남긴다.

ALTER TABLE generation_jobs DROP CONSTRAINT ck_generation_job_type;
ALTER TABLE generation_jobs ADD CONSTRAINT ck_generation_job_type CHECK (
    job_type IN ('IMAGE_TO_VEHICLE', 'IMAGE_TO_FURNITURE', 'IMAGE_TO_COSMETIC', 'IMAGE_TO_FISH', 'PHOTO_STYLE_ANALYSIS'));

-- 사진 분석은 사용자 재시도 포함 3번까지 (예전 ck_vehicle_image_job_attempt)
ALTER TABLE generation_jobs ADD CONSTRAINT ck_generation_job_photo_attempts CHECK (
    job_type <> 'PHOTO_STYLE_ANALYSIS' OR user_retry_count BETWEEN 0 AND 2);

-- 1인 1건 진행 중 제한은 종류마다 (차량 생성과 사진 분석은 예전처럼 동시에 할 수 있다)
DROP INDEX uq_generation_job_active_requester;
CREATE UNIQUE INDEX uq_generation_job_active_requester
    ON generation_jobs (requester_player_id, job_type)
    WHERE status IN ('QUEUED', 'PREPROCESSING', 'GENERATING', 'STYLING', 'OPTIMIZING', 'VALIDATING')
      AND job_type <> 'IMAGE_TO_FISH';

INSERT INTO generation_profiles (code, kind, job_type, name, input_rules_json, output_kind,
                                 limit_config_json, vehicle_template_code, creator, price, daily_limit, enabled)
VALUES ('PHOTO_STYLE_ANALYSIS', 'PHOTO_ANALYSIS', 'PHOTO_STYLE_ANALYSIS', '사진 → 차량 색 · 스타일 분석',
        '{"contract": "shared/vehicle-customization/contract.v1.json#photoAnalysis", "rightsConfirmed": true, "stripMetadata": true}'::jsonb,
        'JSON',
        '{"maxAttempts": 3, "maxCandidates": 5, "failurePolicy": "keepPreset", "onLeaseExpiry": "TIMEOUT", "queuedTimeoutSeconds": 900}'::jsonb,
        NULL, 'USER', 0, NULL, TRUE);

CREATE TABLE photo_analysis_jobs (
    job_id                   UUID PRIMARY KEY REFERENCES generation_jobs (id),
    vehicle_asset_id         UUID         NOT NULL REFERENCES owned_assets (id),
    source_file_id           UUID         NOT NULL REFERENCES uploaded_files (id),
    template_code            VARCHAR(40)  NOT NULL,
    template_version         INTEGER      NOT NULL,
    retryable                BOOLEAN      NOT NULL DEFAULT FALSE,
    error_reason             VARCHAR(60),
    queued_at                TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at               TIMESTAMPTZ  NOT NULL DEFAULT now(),
    rights_confirmed_at      TIMESTAMPTZ,
    source_metadata_stripped BOOLEAN      NOT NULL DEFAULT FALSE,
    moved_from_legacy        BOOLEAN      NOT NULL DEFAULT FALSE,
    CONSTRAINT ck_photo_analysis_job_template CHECK (template_version > 0)
);

CREATE INDEX ix_photo_analysis_jobs_queued ON photo_analysis_jobs (queued_at, job_id);
CREATE INDEX ix_photo_analysis_jobs_source ON photo_analysis_jobs (source_file_id);

CREATE TABLE photo_analysis_results (
    job_id          UUID PRIMARY KEY REFERENCES generation_jobs (id) ON DELETE CASCADE,
    candidates_json JSONB       NOT NULL,
    analysis_json   JSONB       NOT NULL DEFAULT '{}'::jsonb,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_photo_analysis_result_candidates CHECK (
        jsonb_typeof(candidates_json) = 'array' AND jsonb_array_length(candidates_json) BETWEEN 1 AND 5),
    CONSTRAINT ck_photo_analysis_result_analysis CHECK (jsonb_typeof(analysis_json) = 'object')
);

-- 예전 API 모양 그대로 읽는 창
CREATE VIEW photo_analysis_jobs_view AS
SELECT j.id,
       j.requester_player_id,
       p.vehicle_asset_id,
       p.source_file_id,
       p.template_code,
       p.template_version,
       CASE j.status
            WHEN 'PREPROCESSING' THEN 'ANALYZING'
            WHEN 'GENERATING' THEN 'REMOVING_BACKGROUND'
            WHEN 'STYLING' THEN 'EXTRACTING_STYLE'
            WHEN 'OPTIMIZING' THEN 'GENERATING'
            WHEN 'VALIDATING' THEN 'GENERATING'
            WHEN 'SUCCEEDED' THEN 'COMPLETED'
            ELSE j.status END AS status,
       j.progress_percent,
       j.user_retry_count + 1 AS attempt,
       p.retryable,
       j.error_code,
       j.error_message,
       p.error_reason,
       j.leased_by,
       j.lease_token_hash,
       j.lease_expires_at,
       j.heartbeat_at,
       j.cancel_requested_at,
       j.request_operation_id,
       j.created_at,
       p.queued_at,
       j.started_at,
       p.updated_at,
       j.finished_at,
       p.rights_confirmed_at,
       p.source_metadata_stripped
  FROM generation_jobs j
  JOIN photo_analysis_jobs p ON p.job_id = j.id
 WHERE j.job_type = 'PHOTO_STYLE_ANALYSIS';

-- 기존 작업을 같은 id 로 옮긴다 (진행 중 · lease 포함). 이미 옮긴 행은 건너뛴다 (여러 번 불러도 안전).
CREATE FUNCTION move_legacy_photo_analysis_jobs() RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
    moved integer;
BEGIN
    INSERT INTO generation_jobs (id, requester_player_id, job_type, profile_code, vehicle_template_id, style_profile_id,
                                 model_name, model_version, status, progress_percent, error_code, error_message,
                                 attempt_count, user_retry_count, cancel_requested_at, leased_by, lease_token_hash,
                                 lease_expires_at, heartbeat_at, request_operation_id, created_at, started_at, finished_at)
    SELECT v.id, v.requester_player_id, 'PHOTO_STYLE_ANALYSIS', 'PHOTO_STYLE_ANALYSIS', NULL,
           (SELECT s.id FROM asset_style_profiles s WHERE s.code = 'seoul-island' ORDER BY s.version DESC LIMIT 1),
           'photo-style-analysis', 'v1',
           CASE v.status
                WHEN 'ANALYZING' THEN 'PREPROCESSING'
                WHEN 'REMOVING_BACKGROUND' THEN 'GENERATING'
                WHEN 'EXTRACTING_STYLE' THEN 'STYLING'
                WHEN 'GENERATING' THEN 'OPTIMIZING'
                WHEN 'COMPLETED' THEN 'SUCCEEDED'
                ELSE v.status END,
           v.progress_percent, v.error_code, v.error_message, 0, v.attempt - 1, v.cancel_requested_at,
           v.leased_by, v.lease_token_hash, v.lease_expires_at, v.heartbeat_at, v.request_operation_id,
           v.created_at, v.started_at, v.finished_at
      FROM vehicle_image_jobs v
     WHERE NOT EXISTS (SELECT 1 FROM generation_jobs g WHERE g.id = v.id);
    GET DIAGNOSTICS moved = ROW_COUNT;

    INSERT INTO photo_analysis_jobs (job_id, vehicle_asset_id, source_file_id, template_code, template_version, retryable,
                                     error_reason, queued_at, updated_at, rights_confirmed_at, source_metadata_stripped,
                                     moved_from_legacy)
    SELECT v.id, v.vehicle_asset_id, v.source_file_id, v.template_code, v.template_version, v.retryable, v.error_reason,
           v.queued_at, v.updated_at, v.rights_confirmed_at, v.source_metadata_stripped, TRUE
      FROM vehicle_image_jobs v
     WHERE NOT EXISTS (SELECT 1 FROM photo_analysis_jobs p WHERE p.job_id = v.id);

    INSERT INTO photo_analysis_results (job_id, candidates_json, analysis_json, created_at)
    SELECT r.job_id, r.candidates_json, r.analysis_json, r.created_at
      FROM vehicle_image_job_results r
     WHERE NOT EXISTS (SELECT 1 FROM photo_analysis_results n WHERE n.job_id = r.job_id);
    RETURN moved;
END;
$$;

SELECT move_legacy_photo_analysis_jobs();

-- 기존 표는 읽기 전용 (기록 · 감사용으로 남김)
CREATE FUNCTION reject_legacy_photo_analysis_write() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION '% 는 읽기 전용입니다 (8번 4단계: 사진 분석은 generation_jobs 의 PHOTO_STYLE_ANALYSIS 로 옮김)', TG_TABLE_NAME
        USING ERRCODE = 'read_only_sql_transaction';
END;
$$;

CREATE TRIGGER tr_vehicle_image_jobs_read_only
    BEFORE INSERT OR UPDATE ON vehicle_image_jobs
    FOR EACH ROW EXECUTE FUNCTION reject_legacy_photo_analysis_write();

CREATE TRIGGER tr_vehicle_image_job_results_read_only
    BEFORE INSERT OR UPDATE ON vehicle_image_job_results
    FOR EACH ROW EXECUTE FUNCTION reject_legacy_photo_analysis_write();

COMMENT ON TABLE vehicle_image_jobs IS '읽기 전용 (8번 4단계). 사진 분석은 generation_jobs(PHOTO_STYLE_ANALYSIS) + photo_analysis_jobs.';

-- ============================================================================
--  V2 MVP 3 AI 자동차 생성
--
--  기준 문서: docs/mvp.md §7(365-463), §8(465-480), §13(772-794)
--             docs/erd-api-design.md §12.1(761-798)
--  적용 순서: V1 -> V2 -> V3 -> V4
--  한 방향 마이그레이션. 운영 적용 후 수정 금지, 후속 버전 파일 추가.
--
--  설계 결정 (문서에 없어 새로 정한 항목은 IMPLEMENTATION_CHECKLIST §0.3 참고)
--   - D-15 asset_files 는 대리키 id 를 갖는다 (docs/db/mvp4-postgresql.sql:57 이 FK 로 참조).
--   - D-16 outbox_events.status = PENDING/PROCESSING/SENT/FAILED (V1).
--   - D-17 시스템 재시도(attempt_count)와 사용자 재생성(user_retry_count)을 분리한다.
--   - D-20 error_message 컬럼을 추가한다 (문서에는 error_code 만 있음).
--   - expires_at IS NULL 은 "영구 보관"을 뜻한다. 저장(결제) 성공 시 NULL 로 해제한다.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 업로드 파일 (사용자 입력 원본 · worker 결과 · 썸네일)
-- ---------------------------------------------------------------------------

-- storage_key 는 API 응답에 노출하지 않는다. 미리보기는 짧은 signed URL 만 쓴다.
CREATE TABLE uploaded_files (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    uploader_player_id UUID         NOT NULL REFERENCES players (id),
    purpose            VARCHAR(30)  NOT NULL,
    storage_key        VARCHAR(512) NOT NULL,
    mime_type          VARCHAR(100),
    size_bytes         BIGINT,
    checksum           CHAR(64),
    width_px           INTEGER,
    height_px          INTEGER,
    scan_status        VARCHAR(20)  NOT NULL DEFAULT 'PENDING',
    reject_reason      VARCHAR(80),
    created_at         TIMESTAMPTZ  NOT NULL DEFAULT now(),
    finalized_at       TIMESTAMPTZ,
    expires_at         TIMESTAMPTZ,
    CONSTRAINT uq_uploaded_file_storage_key UNIQUE (storage_key),
    CONSTRAINT ck_uploaded_file_purpose CHECK (
        purpose IN ('GENERATION_SOURCE', 'GENERATION_RESULT', 'THUMBNAIL')),
    CONSTRAINT ck_uploaded_file_scan_status CHECK (scan_status IN ('PENDING', 'CLEAN', 'REJECTED')),
    CONSTRAINT ck_uploaded_file_checksum CHECK (checksum IS NULL OR checksum ~ '^[0-9a-f]{64}$'),
    CONSTRAINT ck_uploaded_file_size CHECK (size_bytes IS NULL OR size_bytes > 0),
    CONSTRAINT ck_uploaded_file_pixels CHECK (
        (width_px IS NULL OR width_px > 0) AND (height_px IS NULL OR height_px > 0)),
    -- CLEAN 으로 올라가려면 무결성 정보가 모두 채워져 있어야 한다.
    CONSTRAINT ck_uploaded_file_clean_complete CHECK (
        scan_status <> 'CLEAN'
        OR (mime_type IS NOT NULL AND size_bytes IS NOT NULL AND checksum IS NOT NULL))
);

CREATE INDEX ix_uploaded_files_uploader ON uploaded_files (uploader_player_id, created_at DESC, id DESC);

-- 만료 정리 전용: 영구 승격된 파일(expires_at IS NULL)은 대상에서 빠진다.
CREATE INDEX ix_uploaded_files_expiring ON uploaded_files (expires_at) WHERE expires_at IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 차량 기능 템플릿 · 스타일 프로필 (성능·외형 규칙의 정본)
-- ---------------------------------------------------------------------------

-- 바퀴·좌석·충돌·속도·가속·조향은 전부 여기서 읽는다.
-- 생성 GLB 는 외형만 담당하며 성능을 바꾸지 않는다 (docs/mvp.md:386, 471).
-- 저장 가격은 template_item_id -> item_definitions.base_price 에서 조회한다.
CREATE TABLE vehicle_templates (
    id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    template_item_id       UUID        NOT NULL REFERENCES item_definitions (id),
    code                   VARCHAR(60) NOT NULL,
    version                INTEGER     NOT NULL,
    physics_config_json    JSONB       NOT NULL DEFAULT '{}'::jsonb,
    attachment_config_json JSONB       NOT NULL DEFAULT '{}'::jsonb,
    limit_config_json      JSONB       NOT NULL DEFAULT '{}'::jsonb,
    status                 VARCHAR(20) NOT NULL DEFAULT 'DRAFT',
    created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_vehicle_template_code_version UNIQUE (code, version),
    CONSTRAINT ck_vehicle_template_version CHECK (version > 0),
    CONSTRAINT ck_vehicle_template_status CHECK (status IN ('DRAFT', 'ACTIVE', 'RETIRED'))
);

CREATE TABLE asset_style_profiles (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code                  VARCHAR(60) NOT NULL,
    version               INTEGER     NOT NULL,
    shader_config_json    JSONB       NOT NULL DEFAULT '{}'::jsonb,
    material_config_json  JSONB       NOT NULL DEFAULT '{}'::jsonb,
    palette_config_json   JSONB       NOT NULL DEFAULT '{}'::jsonb,
    status                VARCHAR(20) NOT NULL DEFAULT 'DRAFT',
    created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_style_profile_code_version UNIQUE (code, version),
    CONSTRAINT ck_style_profile_version CHECK (version > 0),
    CONSTRAINT ck_style_profile_status CHECK (status IN ('DRAFT', 'ACTIVE', 'RETIRED'))
);

-- ---------------------------------------------------------------------------
-- 생성 작업
-- ---------------------------------------------------------------------------

-- lease_token 은 평문을 저장하지 않는다. claim 응답으로만 1회 전달하고 hash 만 남긴다.
CREATE TABLE generation_jobs (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    requester_player_id  UUID        NOT NULL REFERENCES players (id),
    job_type             VARCHAR(30) NOT NULL,
    vehicle_template_id  UUID        NOT NULL REFERENCES vehicle_templates (id),
    style_profile_id     UUID        NOT NULL REFERENCES asset_style_profiles (id),
    model_name           VARCHAR(80) NOT NULL,
    model_version        VARCHAR(80) NOT NULL,
    status               VARCHAR(20) NOT NULL DEFAULT 'QUEUED',
    progress_percent     SMALLINT    NOT NULL DEFAULT 0,
    error_code           VARCHAR(60),
    error_message        VARCHAR(500),
    attempt_count        INTEGER     NOT NULL DEFAULT 0,
    user_retry_count     INTEGER     NOT NULL DEFAULT 0,
    cancel_requested_at  TIMESTAMPTZ,
    leased_by            VARCHAR(80),
    lease_token_hash     CHAR(64),
    lease_expires_at     TIMESTAMPTZ,
    heartbeat_at         TIMESTAMPTZ,
    request_operation_id UUID        REFERENCES business_operations (id),
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    started_at           TIMESTAMPTZ,
    finished_at          TIMESTAMPTZ,
    CONSTRAINT ck_generation_job_type CHECK (
        job_type IN ('IMAGE_TO_VEHICLE', 'IMAGE_TO_FURNITURE', 'IMAGE_TO_COSMETIC')),
    CONSTRAINT ck_generation_job_status CHECK (status IN (
        'QUEUED', 'PREPROCESSING', 'GENERATING', 'STYLING', 'OPTIMIZING', 'VALIDATING',
        'SUCCEEDED', 'FAILED', 'TIMEOUT', 'CANCELLED')),
    CONSTRAINT ck_generation_job_progress CHECK (progress_percent BETWEEN 0 AND 100),
    CONSTRAINT ck_generation_job_attempts CHECK (attempt_count >= 0 AND user_retry_count >= 0),
    CONSTRAINT ck_generation_job_lease_hash CHECK (lease_token_hash IS NULL OR lease_token_hash ~ '^[0-9a-f]{64}$'),
    -- lease 는 worker id 와 만료시각이 함께 있어야 유효하다.
    CONSTRAINT ck_generation_job_lease_complete CHECK (
        (leased_by IS NULL AND lease_token_hash IS NULL AND lease_expires_at IS NULL)
        OR (leased_by IS NOT NULL AND lease_token_hash IS NOT NULL AND lease_expires_at IS NOT NULL)),
    CONSTRAINT ck_generation_job_terminal_finished CHECK (
        status NOT IN ('SUCCEEDED', 'FAILED', 'TIMEOUT', 'CANCELLED') OR finished_at IS NOT NULL)
);

-- 사용자당 실행 중 작업 1개 (docs/mvp.md:454)
CREATE UNIQUE INDEX uq_generation_job_active_requester
    ON generation_jobs (requester_player_id)
    WHERE status IN ('QUEUED', 'PREPROCESSING', 'GENERATING', 'STYLING', 'OPTIMIZING', 'VALIDATING');

-- worker claim 용: FOR UPDATE SKIP LOCKED 로 가장 오래된 QUEUED 를 집는다.
CREATE INDEX ix_generation_jobs_queued ON generation_jobs (created_at, id) WHERE status = 'QUEUED';

-- lease/heartbeat 만료 복구 스케줄러용
CREATE INDEX ix_generation_jobs_lease_expiry
    ON generation_jobs (lease_expires_at)
    WHERE status IN ('PREPROCESSING', 'GENERATING', 'STYLING', 'OPTIMIZING', 'VALIDATING');

CREATE INDEX ix_generation_jobs_requester
    ON generation_jobs (requester_player_id, created_at DESC, id DESC);

-- FRONT 필수, BACK·LEFT·RIGHT 선택. 방향·파일 모두 작업 내 중복 금지.
CREATE TABLE generation_job_inputs (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    generation_job_id UUID        NOT NULL REFERENCES generation_jobs (id),
    uploaded_file_id  UUID        NOT NULL REFERENCES uploaded_files (id),
    view_role         VARCHAR(10) NOT NULL,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_generation_job_input_view UNIQUE (generation_job_id, view_role),
    CONSTRAINT uq_generation_job_input_file UNIQUE (generation_job_id, uploaded_file_id),
    CONSTRAINT ck_generation_job_input_view CHECK (view_role IN ('FRONT', 'BACK', 'LEFT', 'RIGHT'))
);

-- ---------------------------------------------------------------------------
-- 생성 결과 (결제 전 임시 미리보기)
-- ---------------------------------------------------------------------------

-- PASSED 인 artifact 만 저장(결제)할 수 있다. 치수 단위는 미터.
CREATE TABLE generation_artifacts (
    id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    generation_job_id      UUID        NOT NULL REFERENCES generation_jobs (id),
    model_file_id          UUID        NOT NULL REFERENCES uploaded_files (id),
    thumbnail_file_id      UUID        REFERENCES uploaded_files (id),
    validation_status      VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    validation_report_json JSONB       NOT NULL DEFAULT '{}'::jsonb,
    polygon_count          INTEGER,
    file_size_bytes        BIGINT,
    width_m                NUMERIC(8, 3),
    height_m               NUMERIC(8, 3),
    length_m               NUMERIC(8, 3),
    created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at             TIMESTAMPTZ,
    CONSTRAINT uq_generation_artifact_job UNIQUE (generation_job_id),
    CONSTRAINT ck_generation_artifact_status CHECK (validation_status IN ('PENDING', 'PASSED', 'FAILED')),
    CONSTRAINT ck_generation_artifact_polygons CHECK (polygon_count IS NULL OR polygon_count >= 0),
    CONSTRAINT ck_generation_artifact_size CHECK (file_size_bytes IS NULL OR file_size_bytes > 0),
    CONSTRAINT ck_generation_artifact_dimensions CHECK (
        (width_m IS NULL OR width_m > 0) AND (height_m IS NULL OR height_m > 0)
        AND (length_m IS NULL OR length_m > 0)),
    -- PASSED 는 실측값이 모두 기록된 경우에만 가능하다.
    CONSTRAINT ck_generation_artifact_passed_measured CHECK (
        validation_status <> 'PASSED'
        OR (polygon_count IS NOT NULL AND file_size_bytes IS NOT NULL
            AND width_m IS NOT NULL AND height_m IS NOT NULL AND length_m IS NOT NULL))
);

CREATE INDEX ix_generation_artifacts_expiring
    ON generation_artifacts (expires_at) WHERE expires_at IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 저장(결제) 후 영구 자산
-- ---------------------------------------------------------------------------

-- 같은 작업 결과는 한 번만 구매된다 -> generation_job_id UNIQUE.
CREATE TABLE generated_assets (
    owned_asset_id           UUID PRIMARY KEY REFERENCES owned_assets (id),
    generation_job_id        UUID  NOT NULL REFERENCES generation_jobs (id),
    generation_artifact_id   UUID  NOT NULL REFERENCES generation_artifacts (id),
    generation_metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_generated_asset_job UNIQUE (generation_job_id),
    CONSTRAINT uq_generated_asset_artifact UNIQUE (generation_artifact_id)
);

CREATE TABLE asset_files (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    asset_id         UUID        NOT NULL REFERENCES owned_assets (id),
    uploaded_file_id UUID        NOT NULL REFERENCES uploaded_files (id),
    file_role        VARCHAR(20) NOT NULL,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_asset_file_role UNIQUE (asset_id, file_role),
    CONSTRAINT ck_asset_file_role CHECK (file_role IN ('GLB', 'THUMBNAIL'))
);

-- 생성 외형 + 버전 고정된 기능 템플릿의 연결
CREATE TABLE vehicle_instances (
    owned_asset_id          UUID PRIMARY KEY REFERENCES owned_assets (id),
    vehicle_template_id     UUID  NOT NULL REFERENCES vehicle_templates (id),
    appearance_config_json  JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 월드별 현재 자동차 1대
CREATE TABLE player_vehicle_selections (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    player_id        UUID        NOT NULL REFERENCES players (id),
    world_id         UUID        NOT NULL REFERENCES worlds (id),
    vehicle_asset_id UUID        NOT NULL REFERENCES owned_assets (id),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_player_vehicle_selection UNIQUE (player_id, world_id)
);

CREATE INDEX ix_player_vehicle_selections_asset ON player_vehicle_selections (vehicle_asset_id);

COMMIT;

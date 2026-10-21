-- ============================================================================
--  V26 차량 꾸미기 + 실차 사진 분석 (Customization v1)
--
--  기준 문서: docs/api/vehicle-customization-api.md (Phase 0 동결 계약)
--             shared/vehicle-customization/contract.v1.json
--
--   - 꾸밀 수 있는 차는 절차형 기준 차량(appearance_kind = 'PROCEDURAL')뿐이다. 지금까지 저장한
--     생성 GLB 차는 모두 'GLB' 로 남는다 (DEFAULT 로 채운다).
--   - 정본은 vehicle_customizations.data_json 이다. 기존 appearance_config_json 은 레거시 읽기 전용이고
--     새 경로는 여기에 쓰지 않는다.
--   - 장착 중인 preset 은 반드시 그 차의 preset 이어야 한다. 앱 검사에 기대지 않고 복합 FK 로 DB 가 막는다.
--   - 사용자 decal 은 서버가 다시 인코딩한 불변 derivative(CUSTOMIZATION_DECAL)만 preset 이 참조한다.
--     참조가 남아 있는 동안 expires_at 은 NULL(영구)이고, 마지막 참조가 사라지면 7일 뒤 정리된다.
--   - 합성 PNG cache(CUSTOMIZATION_PREVIEW)는 언제든 다시 만들 수 있는 cache 다.
--   - 사진 분석 작업은 GLB 생성(generation_jobs)과 표·상태가 분리된다. lease·fencing·재시도 패턴은 같다.
--   - 멱등성은 business_operations 를 그대로 쓴다 (operation_type 에 CHECK 가 없다 — V1).
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 업로드 파일 용도 확장
-- ---------------------------------------------------------------------------

ALTER TABLE uploaded_files DROP CONSTRAINT ck_uploaded_file_purpose;
ALTER TABLE uploaded_files ADD CONSTRAINT ck_uploaded_file_purpose CHECK (
    purpose IN ('GENERATION_SOURCE', 'GENERATION_RESULT', 'THUMBNAIL',
                'CUSTOMIZATION_DECAL', 'CUSTOMIZATION_PREVIEW'));

-- ---------------------------------------------------------------------------
-- 차량 외형 종류 · 기준 차량 1회 지급
-- ---------------------------------------------------------------------------

-- procedural_creator_player_id: 기준 차량을 무료로 받은 사람. 차를 팔아도 지우지 않는다
-- ("받은 차를 남에게 팔면 다시 받을 수 없다"). 그래서 owner 가 아니라 별도 컬럼이다.
ALTER TABLE vehicle_instances
    ADD COLUMN appearance_kind              VARCHAR(20) NOT NULL DEFAULT 'GLB',
    ADD COLUMN active_customization_id      UUID,
    ADD COLUMN procedural_creator_player_id UUID REFERENCES players (id),
    ADD CONSTRAINT ck_vehicle_instance_appearance_kind CHECK (appearance_kind IN ('GLB', 'PROCEDURAL')),
    ADD CONSTRAINT ck_vehicle_instance_procedural_creator CHECK (
        procedural_creator_player_id IS NULL OR appearance_kind = 'PROCEDURAL'),
    -- GLB 차에는 preset 을 장착할 수 없다.
    ADD CONSTRAINT ck_vehicle_instance_active_customization CHECK (
        active_customization_id IS NULL OR appearance_kind = 'PROCEDURAL');

-- 플레이어마다 평생 한 번 (docs/api/vehicle-customization-api.md §2)
CREATE UNIQUE INDEX uq_vehicle_instance_procedural_creator
    ON vehicle_instances (procedural_creator_player_id)
    WHERE procedural_creator_player_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- Preset (Customization v1 정본)
-- ---------------------------------------------------------------------------

-- data_json 의 vehicleAssetId · source 가 행의 값과 어긋나지 않게 DB 도 확인한다.
CREATE TABLE vehicle_customizations (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    vehicle_asset_id UUID        NOT NULL REFERENCES owned_assets (id) ON DELETE CASCADE,
    owner_player_id  UUID        NOT NULL REFERENCES players (id),
    name             VARCHAR(40) NOT NULL,
    template_code    VARCHAR(40) NOT NULL,
    template_version INTEGER     NOT NULL,
    data_json        JSONB       NOT NULL,
    source           VARCHAR(10) NOT NULL,
    version          BIGINT      NOT NULL DEFAULT 1,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_vehicle_customization_vehicle UNIQUE (id, vehicle_asset_id),
    CONSTRAINT uq_vehicle_customization_owner UNIQUE (id, owner_player_id),
    CONSTRAINT ck_vehicle_customization_name CHECK (char_length(btrim(name)) BETWEEN 1 AND 40),
    CONSTRAINT ck_vehicle_customization_template CHECK (template_version > 0),
    CONSTRAINT ck_vehicle_customization_source CHECK (source IN ('manual', 'image', 'mixed')),
    CONSTRAINT ck_vehicle_customization_version CHECK (version >= 1),
    CONSTRAINT ck_vehicle_customization_data CHECK (
        jsonb_typeof(data_json) = 'object'
        AND data_json ->> 'vehicleAssetId' = vehicle_asset_id::text
        AND data_json ->> 'source' = source
        AND data_json ->> 'templateCode' = template_code
        AND (data_json ->> 'templateVersion')::numeric = template_version)
);

-- 목록 커서 (created_at DESC, id DESC)
CREATE INDEX ix_vehicle_customizations_cursor
    ON vehicle_customizations (vehicle_asset_id, created_at DESC, id DESC);

-- 장착 preset 은 그 차의 preset 이어야 한다. (id, vehicle_asset_id) 복합 FK.
-- active_customization_id 가 NULL 이면 검사하지 않는다 (MATCH SIMPLE).
ALTER TABLE vehicle_instances
    ADD CONSTRAINT fk_vehicle_instance_active_customization
        FOREIGN KEY (active_customization_id, owned_asset_id)
        REFERENCES vehicle_customizations (id, vehicle_asset_id);

-- ---------------------------------------------------------------------------
-- 사용자 decal derivative
-- ---------------------------------------------------------------------------

-- 원본 업로드(GENERATION_SOURCE)를 서버가 디코드해 metadata 없는 RGBA PNG 로 다시 만든 불변 파일.
-- 같은 원본이면 같은 derivative 다 (owner, source) UNIQUE.
CREATE TABLE customization_decal_files (
    file_id          UUID PRIMARY KEY REFERENCES uploaded_files (id),
    owner_player_id  UUID        NOT NULL REFERENCES players (id),
    source_file_id   UUID        NOT NULL REFERENCES uploaded_files (id),
    width_px         INTEGER     NOT NULL,
    height_px        INTEGER     NOT NULL,
    raw_rgba_sha256  CHAR(64)    NOT NULL,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_customization_decal_source UNIQUE (owner_player_id, source_file_id),
    CONSTRAINT uq_customization_decal_owner UNIQUE (file_id, owner_player_id),
    CONSTRAINT ck_customization_decal_size CHECK (
        width_px BETWEEN 1 AND 1024 AND height_px BETWEEN 1 AND 1024),
    CONSTRAINT ck_customization_decal_hash CHECK (raw_rgba_sha256 ~ '^[0-9a-f]{64}$')
);

-- preset ↔ derivative 참조. 남의 decal 을 참조하지 못하게 owner 를 양쪽 복합 FK 로 묶는다.
CREATE TABLE vehicle_customization_decals (
    customization_id UUID NOT NULL,
    decal_file_id    UUID NOT NULL,
    owner_player_id  UUID NOT NULL,
    PRIMARY KEY (customization_id, decal_file_id),
    CONSTRAINT fk_customization_decal_preset FOREIGN KEY (customization_id, owner_player_id)
        REFERENCES vehicle_customizations (id, owner_player_id) ON DELETE CASCADE,
    CONSTRAINT fk_customization_decal_file FOREIGN KEY (decal_file_id, owner_player_id)
        REFERENCES customization_decal_files (file_id, owner_player_id)
);

-- "아직 참조하는 preset 이 있나" (정리 작업)
CREATE INDEX ix_vehicle_customization_decals_file ON vehicle_customization_decals (decal_file_id);

-- ---------------------------------------------------------------------------
-- 합성 PNG cache artifact
-- ---------------------------------------------------------------------------

-- side 마다 하나. customization_version 이 preset version 과 다르면 낡은 cache 다.
CREATE TABLE vehicle_customization_artifacts (
    customization_id      UUID        NOT NULL REFERENCES vehicle_customizations (id) ON DELETE CASCADE,
    side                  VARCHAR(5)  NOT NULL,
    template_version      INTEGER     NOT NULL,
    customization_version BIGINT      NOT NULL,
    raw_rgba_sha256       CHAR(64)    NOT NULL,
    file_id               UUID        NOT NULL REFERENCES uploaded_files (id),
    created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (customization_id, side),
    CONSTRAINT uq_customization_artifact_file UNIQUE (file_id),
    CONSTRAINT ck_customization_artifact_side CHECK (side IN ('left', 'right')),
    CONSTRAINT ck_customization_artifact_version CHECK (customization_version >= 1 AND template_version > 0),
    CONSTRAINT ck_customization_artifact_hash CHECK (raw_rgba_sha256 ~ '^[0-9a-f]{64}$')
);

-- ---------------------------------------------------------------------------
-- 사진 분석 작업
-- ---------------------------------------------------------------------------

-- lease_token 은 평문을 저장하지 않는다 (generation_jobs 와 같다).
-- queued_at: 대기열에 (다시) 들어간 시각. QUEUED 15분 timeout 은 이 값으로 잰다.
CREATE TABLE vehicle_image_jobs (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    requester_player_id  UUID         NOT NULL REFERENCES players (id),
    vehicle_asset_id     UUID         NOT NULL REFERENCES owned_assets (id),
    source_file_id       UUID         NOT NULL REFERENCES uploaded_files (id),
    template_code        VARCHAR(40)  NOT NULL,
    template_version     INTEGER      NOT NULL,
    status               VARCHAR(30)  NOT NULL DEFAULT 'QUEUED',
    progress_percent     SMALLINT     NOT NULL DEFAULT 0,
    attempt              INTEGER      NOT NULL DEFAULT 1,
    retryable            BOOLEAN      NOT NULL DEFAULT FALSE,
    error_code           VARCHAR(60),
    error_message        VARCHAR(500),
    error_reason         VARCHAR(60),
    leased_by            VARCHAR(80),
    lease_token_hash     CHAR(64),
    lease_expires_at     TIMESTAMPTZ,
    heartbeat_at         TIMESTAMPTZ,
    cancel_requested_at  TIMESTAMPTZ,
    request_operation_id UUID         REFERENCES business_operations (id),
    created_at           TIMESTAMPTZ  NOT NULL DEFAULT now(),
    queued_at            TIMESTAMPTZ  NOT NULL DEFAULT now(),
    started_at           TIMESTAMPTZ,
    updated_at           TIMESTAMPTZ  NOT NULL DEFAULT now(),
    finished_at          TIMESTAMPTZ,
    CONSTRAINT ck_vehicle_image_job_status CHECK (status IN (
        'QUEUED', 'ANALYZING', 'REMOVING_BACKGROUND', 'EXTRACTING_STYLE', 'GENERATING',
        'COMPLETED', 'FAILED', 'TIMEOUT', 'CANCELLED')),
    CONSTRAINT ck_vehicle_image_job_progress CHECK (progress_percent BETWEEN 0 AND 100),
    CONSTRAINT ck_vehicle_image_job_attempt CHECK (attempt BETWEEN 1 AND 3),
    CONSTRAINT ck_vehicle_image_job_template CHECK (template_version > 0),
    CONSTRAINT ck_vehicle_image_job_lease_hash CHECK (
        lease_token_hash IS NULL OR lease_token_hash ~ '^[0-9a-f]{64}$'),
    CONSTRAINT ck_vehicle_image_job_lease_complete CHECK (
        (leased_by IS NULL AND lease_token_hash IS NULL AND lease_expires_at IS NULL)
        OR (leased_by IS NOT NULL AND lease_token_hash IS NOT NULL AND lease_expires_at IS NOT NULL)),
    -- QUEUED 와 끝난 작업은 lease 를 들고 있지 않다.
    CONSTRAINT ck_vehicle_image_job_lease_state CHECK (
        lease_token_hash IS NULL
        OR status IN ('ANALYZING', 'REMOVING_BACKGROUND', 'EXTRACTING_STYLE', 'GENERATING')),
    CONSTRAINT ck_vehicle_image_job_terminal_finished CHECK (
        status NOT IN ('COMPLETED', 'FAILED', 'TIMEOUT', 'CANCELLED') OR finished_at IS NOT NULL),
    CONSTRAINT ck_vehicle_image_job_error CHECK (
        status NOT IN ('FAILED', 'TIMEOUT') OR error_code IS NOT NULL)
);

-- 사용자당 진행 중 분석 1개 (ANALYSIS_IN_PROGRESS)
CREATE UNIQUE INDEX uq_vehicle_image_job_active_requester
    ON vehicle_image_jobs (requester_player_id)
    WHERE status IN ('QUEUED', 'ANALYZING', 'REMOVING_BACKGROUND', 'EXTRACTING_STYLE', 'GENERATING');

-- worker claim: FOR UPDATE SKIP LOCKED 로 가장 오래 기다린 QUEUED
CREATE INDEX ix_vehicle_image_jobs_queued ON vehicle_image_jobs (queued_at, id) WHERE status = 'QUEUED';

-- lease 만료 회수용
CREATE INDEX ix_vehicle_image_jobs_lease_expiry
    ON vehicle_image_jobs (lease_expires_at)
    WHERE status IN ('ANALYZING', 'REMOVING_BACKGROUND', 'EXTRACTING_STYLE', 'GENERATING');

CREATE INDEX ix_vehicle_image_jobs_requester
    ON vehicle_image_jobs (requester_player_id, created_at DESC, id DESC);

-- 결과 후보. 원본 사진이 retention 으로 지워져도 남는다.
CREATE TABLE vehicle_image_job_results (
    job_id          UUID PRIMARY KEY REFERENCES vehicle_image_jobs (id) ON DELETE CASCADE,
    candidates_json JSONB       NOT NULL,
    analysis_json   JSONB       NOT NULL DEFAULT '{}'::jsonb,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_vehicle_image_job_result_candidates CHECK (
        jsonb_typeof(candidates_json) = 'array' AND jsonb_array_length(candidates_json) BETWEEN 1 AND 5),
    CONSTRAINT ck_vehicle_image_job_result_analysis CHECK (jsonb_typeof(analysis_json) = 'object')
);

COMMIT;

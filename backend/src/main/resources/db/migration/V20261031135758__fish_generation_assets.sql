-- fish_generation_assets
--
-- 8번 작업 추가할 일 2단계: 물고기 프로필 (7번 도감).
--   - 운영자가 2D 기준 그림으로 미리 만든 3D 를 콘텐츠 키(어종 코드)에 연결하는 표 generated_content_assets.
--     냥을 쓰지 않고, 관리자 승인(APPROVED) 전에는 게임에 나오지 않는다. 키마다 승인본은 하나다.
--   - 체크섬 · 프롬프트 · 2D 모델 · 라이선스 · 3D 모델 버전 · 승인자 · 승인일을 남긴다 (7번 "자산 · 출처 규칙").
--   - FISH 프로필 기준을 실제 측정 축에 맞춘다: 서버 검사기는 X 폭을 widthM, Z 를 lengthM 으로 잰다.
--     물고기는 머리 = +X 라 몸길이가 widthM(X) 이고 lengthM(Z) 은 몸 두께다. 좌우 대칭은 90분위 거울 거리 / 몸길이 ≤ 0.08.
--   - 운영자 미리 만들기는 한꺼번에 여러 건(35종)을 줄 세운다: 1인 1건 진행 중 제한에서 물고기 작업은 뺀다.

UPDATE generation_profiles
   SET limit_config_json = '{
         "geometry": {"upAxis": "Y", "headAxis": "+X", "unit": "m", "floorToleranceM": 0.01, "originToleranceM": 0.02},
         "budget": {"maxFileSizeBytes": 1572864, "maxPolygonCount": 30000, "maxTextureDimensionPx": 1024,
                    "maxNodeCount": 8, "maxMeshCount": 4, "maxMaterialCount": 4, "maxTextureCount": 4, "maxAnimationCount": 0},
         "bounds": {"widthM": {"min": 0.05, "max": 3.0}, "lengthM": {"min": 0.005, "max": 1.5}, "heightM": {"min": 0.01, "max": 1.5}},
         "lod": {"count": 2, "worldMaxFileSizeBytes": 512000, "worldMaxPolygonCount": 3000},
         "checks": {"symmetry": {"axis": "Z", "maxAsymmetryRatio": 0.08}, "vehicleOnly": false}
       }'::jsonb,
       updated_at = now()
 WHERE code = 'FISH';

DROP INDEX uq_generation_job_active_requester;
CREATE UNIQUE INDEX uq_generation_job_active_requester
    ON generation_jobs (requester_player_id)
    WHERE status IN ('QUEUED', 'PREPROCESSING', 'GENERATING', 'STYLING', 'OPTIMIZING', 'VALIDATING')
      AND job_type <> 'IMAGE_TO_FISH';

CREATE TABLE generated_content_assets (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    profile_code        VARCHAR(40)  NOT NULL REFERENCES generation_profiles (code),
    content_key         VARCHAR(60)  NOT NULL,
    generation_job_id   UUID         NOT NULL UNIQUE REFERENCES generation_jobs (id),
    status              VARCHAR(20)  NOT NULL DEFAULT 'GENERATING',
    source_file_id      UUID         NOT NULL REFERENCES uploaded_files (id),
    source_kind         VARCHAR(20)  NOT NULL,
    model_file_id       UUID         REFERENCES uploaded_files (id),
    lod_file_id         UUID         REFERENCES uploaded_files (id),
    thumbnail_file_id   UUID         REFERENCES uploaded_files (id),
    model_sha256        CHAR(64),
    lod_sha256          CHAR(64),
    prompt              VARCHAR(2000),
    prompt_version      VARCHAR(40),
    image_model         VARCHAR(120),
    image_model_license VARCHAR(200),
    image_seed          BIGINT,
    model_name          VARCHAR(80)  NOT NULL,
    model_version       VARCHAR(80)  NOT NULL,
    display_length_m    NUMERIC(5, 3) NOT NULL,
    requested_by        UUID         NOT NULL REFERENCES players (id),
    reviewed_by         UUID         REFERENCES players (id),
    reviewed_at         TIMESTAMPTZ,
    review_note         VARCHAR(500),
    created_at          TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT ck_content_asset_status CHECK (status IN (
        'GENERATING', 'PENDING_REVIEW', 'APPROVED', 'REJECTED', 'FAILED', 'SUPERSEDED', 'DISABLED')),
    -- 실제 사진은 입력으로 받지 않는다 (7번 자산 · 출처 규칙)
    CONSTRAINT ck_content_asset_source_kind CHECK (source_kind IN ('AI_IMAGE', 'HAND_DRAWN')),
    CONSTRAINT ck_content_asset_length CHECK (display_length_m > 0),
    CONSTRAINT ck_content_asset_sha CHECK (
        (model_sha256 IS NULL OR model_sha256 ~ '^[0-9a-f]{64}$') AND (lod_sha256 IS NULL OR lod_sha256 ~ '^[0-9a-f]{64}$')),
    -- 승인본은 결과 파일 · 체크섬 · 승인자가 다 있어야 한다
    CONSTRAINT ck_content_asset_approved CHECK (status <> 'APPROVED' OR (
        model_file_id IS NOT NULL AND model_sha256 IS NOT NULL AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL))
);

COMMENT ON TABLE generated_content_assets IS '운영자 미리 만들기 결과 (8번 · 7번 도감). APPROVED 만 게임에 나온다.';

-- 콘텐츠 키마다 게임에 나오는 승인본은 하나
CREATE UNIQUE INDEX uq_content_asset_approved ON generated_content_assets (profile_code, content_key)
    WHERE status = 'APPROVED';
CREATE INDEX ix_content_assets_key ON generated_content_assets (profile_code, content_key, created_at DESC);
CREATE INDEX ix_content_assets_status ON generated_content_assets (status, created_at DESC);

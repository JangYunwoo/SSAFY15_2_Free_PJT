-- generation_profiles
--
-- 8번 작업 추가할 일 1단계: 모든 2D→3D 생성(차량 · 가구 · 치장 · 물고기 · 사진 분석)의 공통 프로필.
--   - 종류마다 다른 것(입력 규격 · 출력 종류 · 크기/폴리곤/텍스처 상한 · 축 · 전용 검사 · 비용 · 하루 상한 ·
--     누가 만들 수 있나)만 데이터로 둔다. 대기열 · lease · 재시도 · 검사기 코드는 하나다.
--   - vehicle_templates 는 고치지 않는다 (적용된 마이그레이션 수정 금지). 차량 프로필은
--     limit_config_json 을 비워 두고 vehicle_template_code 로 템플릿을 가리킨다 → 차량 검사 기준은 지금처럼 템플릿에서 읽는다.
--   - price · daily_limit 이 NULL 이면 기존 설정(app.generation.cost-coins · daily-job-limit)을 그대로 쓴다.
--   - generation_jobs.profile_code 를 추가하고 기존 작업은 종류에 맞는 프로필로 채운다.
--   - job_type CHECK 에 IMAGE_TO_FISH 를 더한다. 물고기처럼 차량 템플릿이 없는 작업을 위해
--     vehicle_template_id NOT NULL 을 풀되, 차량 작업은 여전히 템플릿이 있어야 한다 (CHECK).

CREATE TABLE generation_profiles (
    code                  VARCHAR(40)  PRIMARY KEY,
    kind                  VARCHAR(20)  NOT NULL,
    job_type              VARCHAR(30)  NOT NULL,
    name                  VARCHAR(80)  NOT NULL,
    input_rules_json      JSONB        NOT NULL DEFAULT '{}'::jsonb,
    output_kind           VARCHAR(10)  NOT NULL,
    limit_config_json     JSONB,
    vehicle_template_code VARCHAR(60),
    creator               VARCHAR(10)  NOT NULL,
    price                 INTEGER,
    daily_limit           INTEGER,
    enabled               BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at            TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at            TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT ck_generation_profile_code CHECK (code ~ '^[A-Z][A-Z0-9_]{1,39}$'),
    CONSTRAINT ck_generation_profile_kind CHECK (kind IN ('VEHICLE', 'FURNITURE', 'COSMETIC', 'FISH', 'PHOTO_ANALYSIS')),
    CONSTRAINT ck_generation_profile_output CHECK (output_kind IN ('GLB', 'JSON')),
    CONSTRAINT ck_generation_profile_creator CHECK (creator IN ('USER', 'OPERATOR')),
    CONSTRAINT ck_generation_profile_price CHECK (price IS NULL OR price >= 0),
    CONSTRAINT ck_generation_profile_daily CHECK (daily_limit IS NULL OR daily_limit > 0),
    -- 운영자 전용 미리 만들기는 냥을 쓰지 않는다 (8번 정할 것 5)
    CONSTRAINT ck_generation_profile_operator_free CHECK (creator = 'USER' OR COALESCE(price, 0) = 0),
    -- GLB 를 내는 프로필은 검사 기준이 어딘가에 있어야 한다: 자기 limit_config_json 또는 차량 템플릿
    CONSTRAINT ck_generation_profile_glb_limits CHECK (
        output_kind <> 'GLB' OR limit_config_json IS NOT NULL OR vehicle_template_code IS NOT NULL)
);

COMMENT ON TABLE generation_profiles IS '2D→3D 생성 공통 프로필 (8번 작업). 종류 차이는 이 표의 데이터뿐이다.';
COMMENT ON COLUMN generation_profiles.limit_config_json IS 'GLB 검사 기준. NULL 이면 vehicle_template_code 의 템플릿 기준을 쓴다.';
COMMENT ON COLUMN generation_profiles.price IS '생성 1회 냥. NULL 이면 app.generation.cost-coins.';
COMMENT ON COLUMN generation_profiles.daily_limit IS '하루 상한. NULL 이면 app.generation.daily-job-limit.';

-- 차량: 지금 동작 그대로. 기준은 seoul-car 템플릿의 limit_config_json.
INSERT INTO generation_profiles (code, kind, job_type, name, input_rules_json, output_kind,
                                 limit_config_json, vehicle_template_code, creator, price, daily_limit, enabled)
VALUES ('VEHICLE', 'VEHICLE', 'IMAGE_TO_VEHICLE', '사진·그림 → 3D 차량',
        '{"views": {"required": ["FRONT"], "optional": ["BACK", "LEFT", "RIGHT"]}, "maxImageBytes": 12582912, "maxImagePixels": 16000000, "minImageSidePx": 64}'::jsonb,
        'GLB', NULL, 'seoul-car', 'USER', NULL, NULL, TRUE);

-- 물고기: 운영자 전용 미리 만들기 (7번 도감). 상세 GLB 1.5MB · 월드 LOD 500KB · 텍스처 1024px.
-- 머리 = +X, 바닥 y=0, X·Z 중심 원점. 차량 전용 검사(바퀴 · 섀시 · 도색 마스크)는 없다.
INSERT INTO generation_profiles (code, kind, job_type, name, input_rules_json, output_kind,
                                 limit_config_json, vehicle_template_code, creator, price, daily_limit, enabled)
VALUES ('FISH', 'FISH', 'IMAGE_TO_FISH', '2D 기준 그림 → 3D 물고기 (운영자)',
        '{"views": {"required": ["FRONT"], "optional": ["LEFT", "RIGHT", "BACK"]}, "transparentBackground": true, "realPhotoAllowed": false, "contentKey": "fish_species.code"}'::jsonb,
        'GLB',
        '{
           "geometry": {"upAxis": "Y", "headAxis": "+X", "unit": "m", "floorToleranceM": 0.01, "originToleranceM": 0.02},
           "budget": {"maxFileSizeBytes": 1572864, "maxPolygonCount": 30000, "maxTextureDimensionPx": 1024,
                      "maxNodeCount": 8, "maxMeshCount": 4, "maxMaterialCount": 4, "maxTextureCount": 4, "maxAnimationCount": 0},
           "bounds": {"lengthM": {"min": 0.05, "max": 3.0}, "widthM": {"min": 0.005, "max": 1.5}, "heightM": {"min": 0.01, "max": 1.5}},
           "lod": {"count": 2, "worldMaxFileSizeBytes": 512000, "worldMaxPolygonCount": 3000},
           "checks": {"symmetry": {"axis": "Z", "maxAsymmetryRatio": 0.15}, "vehicleOnly": false}
         }'::jsonb,
        NULL, 'OPERATOR', 0, NULL, TRUE);

-- 가구 · 치장: 서버 쪽 자리만 (화면은 고나현 담당과 협의 뒤). 꺼 둔다.
INSERT INTO generation_profiles (code, kind, job_type, name, output_kind, limit_config_json, creator, enabled)
VALUES ('FURNITURE', 'FURNITURE', 'IMAGE_TO_FURNITURE', '사진 → 3D 가구', 'GLB',
        '{"geometry": {"upAxis": "Y", "frontAxis": "+Z", "unit": "m", "floorToleranceM": 0.02, "originToleranceM": 0.05},
          "budget": {"maxFileSizeBytes": 3145728, "maxPolygonCount": 50000, "maxTextureDimensionPx": 1024},
          "bounds": {"lengthM": {"min": 0.1, "max": 4.0}, "widthM": {"min": 0.1, "max": 4.0}, "heightM": {"min": 0.05, "max": 3.0}}}'::jsonb,
        'USER', FALSE),
       ('COSMETIC', 'COSMETIC', 'IMAGE_TO_COSMETIC', '사진 → 3D 치장 아이템', 'GLB',
        '{"geometry": {"upAxis": "Y", "frontAxis": "+Z", "unit": "m", "floorToleranceM": 0.05, "originToleranceM": 0.1},
          "budget": {"maxFileSizeBytes": 1048576, "maxPolygonCount": 15000, "maxTextureDimensionPx": 1024},
          "bounds": {"lengthM": {"min": 0.02, "max": 1.5}, "widthM": {"min": 0.02, "max": 1.5}, "heightM": {"min": 0.02, "max": 1.5}}}'::jsonb,
        'USER', FALSE);

-- 작업에 프로필 기록
ALTER TABLE generation_jobs ADD COLUMN profile_code VARCHAR(40) REFERENCES generation_profiles (code);
UPDATE generation_jobs SET profile_code = 'VEHICLE' WHERE job_type = 'IMAGE_TO_VEHICLE';
UPDATE generation_jobs SET profile_code = 'FURNITURE' WHERE job_type = 'IMAGE_TO_FURNITURE';
UPDATE generation_jobs SET profile_code = 'COSMETIC' WHERE job_type = 'IMAGE_TO_COSMETIC';
CREATE INDEX ix_generation_jobs_profile ON generation_jobs (profile_code, created_at DESC);

-- 종류 확장
ALTER TABLE generation_jobs DROP CONSTRAINT ck_generation_job_type;
ALTER TABLE generation_jobs ADD CONSTRAINT ck_generation_job_type CHECK (
    job_type IN ('IMAGE_TO_VEHICLE', 'IMAGE_TO_FURNITURE', 'IMAGE_TO_COSMETIC', 'IMAGE_TO_FISH'));

-- 차량이 아닌 작업은 차량 템플릿이 없다. 차량 작업은 계속 필수.
ALTER TABLE generation_jobs ALTER COLUMN vehicle_template_id DROP NOT NULL;
ALTER TABLE generation_jobs ADD CONSTRAINT ck_generation_job_vehicle_template CHECK (
    job_type <> 'IMAGE_TO_VEHICLE' OR vehicle_template_id IS NOT NULL);

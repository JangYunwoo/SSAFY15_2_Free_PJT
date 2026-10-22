-- ---------------------------------------------------------------------------
-- 로드맵 11단계: 차량 디자인 저장 기록 (snapshot)
--
--   꾸미기(preset)를 저장할 때마다(만들기 · 데이터 수정 · 이름 바꾸기 · 복제) 그 버전의 바꿀 수 없는 기록을 남긴다.
--   - 무엇: 디자인 정본 JSON(data_json) · 그 해시 · 템플릿 코드/버전 · 저장 때 차의 성능 모델(차종 · 등급 · 모델 코드) ·
--           사진 출처(분석 작업 · 후보 · 디자인 종류, 사진으로 만든 경우만)
--   - preset 은 계속 고칠 수 있는 개인 사본이고, 이 행은 고치지 않는다 (12단계 판매본은 이 행을 가리킨다).
--   - preset 을 지워도 기록은 남는다 (customization_id 만 NULL) — 이미 팔린 판매본이 사라지지 않게.
-- 추가만. 기존 preset 은 다음 저장부터 기록이 생긴다 (일괄 생성 없음).
-- ---------------------------------------------------------------------------

CREATE TABLE vehicle_customization_snapshots (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customization_id    UUID        REFERENCES vehicle_customizations (id) ON DELETE SET NULL,
    vehicle_asset_id    UUID        NOT NULL,
    owner_player_id     UUID        NOT NULL REFERENCES players (id),
    version             BIGINT      NOT NULL,
    name                VARCHAR(40) NOT NULL,
    template_code       VARCHAR(40) NOT NULL,
    template_version    INTEGER     NOT NULL,
    data_json           JSONB       NOT NULL,
    data_sha256         CHAR(64)    NOT NULL,
    source              VARCHAR(10) NOT NULL,
    body_class          VARCHAR(16) NOT NULL,
    grade_code          VARCHAR(16) NOT NULL,
    model_code          VARCHAR(40) NOT NULL,
    photo_job_id        UUID,
    photo_candidate_id  VARCHAR(40),
    photo_style         VARCHAR(16),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_customization_snapshot_version CHECK (version >= 1 AND template_version > 0),
    CONSTRAINT ck_customization_snapshot_hash CHECK (data_sha256 ~ '^[0-9a-f]{64}$'),
    CONSTRAINT ck_customization_snapshot_class CHECK (body_class IN ('OPEN', 'KEI', 'SEDAN', 'SUV', 'SPORTS')),
    CONSTRAINT ck_customization_snapshot_photo CHECK ((photo_job_id IS NULL) = (photo_candidate_id IS NULL))
);

-- 한 preset 의 한 버전에는 기록 하나 (preset 이 지워지면 NULL 끼리는 겹쳐도 됨)
CREATE UNIQUE INDEX uq_customization_snapshot_version
    ON vehicle_customization_snapshots (customization_id, version) WHERE customization_id IS NOT NULL;

CREATE INDEX ix_customization_snapshot_owner
    ON vehicle_customization_snapshots (owner_player_id, created_at DESC);

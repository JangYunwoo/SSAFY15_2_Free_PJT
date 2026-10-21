-- ============================================================================
-- V42 그린 탈것 저장 (docs/designs/drawn-vehicle.md §5)
--
--  그림 → 3D 실루엣 탈것은 브라우저에서 만든다. 서버는 다음을 저장하고 검증한다:
--   - 원본 그림: uploaded_files (기존 업로드 파이프라인: 매직 바이트 · 크기 · 해상도 검사 뒤 CLEAN). 저장되면 expires_at 을 풀어 보관
--   - 생성 메시: mesh_json (윤곽 다각형 · 비율 · 영역 색 · 영역 번호 지도 RLE). 크기 · 점 개수 · 숫자 범위를 서버가 검사
--   - 꾸미기: look_json (look v1 · 클라이언트와 같은 한도로 검사)
--   - 성능: model_code (보유한 모델만 · 성능은 모델로만 정해짐)
--  남의 것은 404. 삭제는 표시만(deleted_at) + 원본 그림은 보관 기한을 다시 걸어 정리 작업이 지운다.
--  기존 마이그레이션은 수정하지 않는다. 기존 데이터 이전은 없다(3단계까지 그린 탈것은 브라우저 메모리에만 있었음).
-- ============================================================================

CREATE TABLE drawn_vehicles (
    id                     UUID         PRIMARY KEY,
    owner_player_id        UUID         NOT NULL REFERENCES players (id),
    name                   VARCHAR(30)  NOT NULL,
    source_file_id         UUID         REFERENCES uploaded_files (id),
    generator_version      SMALLINT     NOT NULL,
    mesh_json              JSONB        NOT NULL,
    look_json              JSONB        NOT NULL,
    model_code             VARCHAR(40)  NOT NULL REFERENCES vehicle_models (model_code),
    revision               BIGINT       NOT NULL DEFAULT 1,
    business_operation_id  UUID         NOT NULL UNIQUE REFERENCES business_operations (id),
    created_at             TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at             TIMESTAMPTZ  NOT NULL DEFAULT now(),
    deleted_at             TIMESTAMPTZ,
    CONSTRAINT ck_drawn_vehicle_name CHECK (char_length(btrim(name)) BETWEEN 1 AND 30),
    CONSTRAINT ck_drawn_vehicle_generator CHECK (generator_version > 0),
    CONSTRAINT ck_drawn_vehicle_revision CHECK (revision > 0)
);
-- 내 목록 (지운 것 제외, 최근 것부터)
CREATE INDEX ix_drawn_vehicles_owner ON drawn_vehicles (owner_player_id, created_at DESC) WHERE deleted_at IS NULL;
-- 같은 원본 그림을 두 탈것이 나눠 갖지 않는다 (지울 때 원본 정리가 다른 탈것을 깨지 않게)
CREATE UNIQUE INDEX uq_drawn_vehicle_source ON drawn_vehicles (source_file_id) WHERE source_file_id IS NOT NULL;

-- 지금 소환해 타는 그린 탈것 (플레이어당 하나). 서버 차를 고르면 행을 지운다
CREATE TABLE player_drawn_vehicle_selections (
    player_id         UUID         PRIMARY KEY REFERENCES players (id),
    drawn_vehicle_id  UUID         NOT NULL REFERENCES drawn_vehicles (id),
    updated_at        TIMESTAMPTZ  NOT NULL DEFAULT now()
);

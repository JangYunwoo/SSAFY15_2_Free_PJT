-- ============================================================================
--  V53 서울섬 오픈월드 도로 레이스 (16단계, backend/docs/road-races.md)
--
--   - road_races : 회원 한 명의 도로 레이스 한 판. (player_id, race_id) 유일 → 같은 raceId 는 보상 한 번.
--     보상은 기존 business_operations(ROAD_RACE) + coin_transactions(GAME_REWARD, PRIMARY) 로만 남긴다 (카트와 같음).
--   - course_id 는 shared/road-race-courses.json 의 코스 id. 존재 여부는 서버(RoadRaceCourses)가, 형식은 DB 가 본다.
--   - splits : 체크포인트 통과 시각 배열(초, 벌점 포함 누적). 서버가 구간 최소 시간으로 검증한 값.
--   - response_json : 첫 저장 때의 정본 응답 (재전송은 replay=true 만 바꿔 돌려줌).
-- ============================================================================

CREATE TABLE road_races (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    player_id             UUID          NOT NULL REFERENCES players (id),
    race_id               UUID          NOT NULL,
    business_operation_id UUID          NOT NULL REFERENCES business_operations (id),
    request_hash          CHAR(64)      NOT NULL,
    course_id             VARCHAR(32)   NOT NULL,
    vehicle_model_code    VARCHAR(40),
    finished              BOOLEAN       NOT NULL,
    finish_time           NUMERIC(6, 3),
    checkpoint_count      SMALLINT      NOT NULL,
    splits                JSONB         NOT NULL,
    returns               SMALLINT      NOT NULL,
    off_course_time       NUMERIC(6, 3) NOT NULL,
    awarded_coins         BIGINT        NOT NULL,
    response_json         JSONB         NOT NULL,
    created_at            TIMESTAMPTZ   NOT NULL DEFAULT now(),
    CONSTRAINT uq_road_race_player_race UNIQUE (player_id, race_id),
    CONSTRAINT uq_road_race_operation UNIQUE (business_operation_id),
    CONSTRAINT ck_road_race_request_hash CHECK (request_hash ~ '^[0-9a-f]{64}$'),
    CONSTRAINT ck_road_race_course CHECK (course_id ~ '^[a-z0-9_-]{1,32}$'),
    CONSTRAINT ck_road_race_model CHECK (vehicle_model_code IS NULL OR vehicle_model_code ~ '^[a-z0-9-]{1,40}$'),
    CONSTRAINT ck_road_race_counts CHECK (checkpoint_count BETWEEN 0 AND 64 AND returns BETWEEN 0 AND 50),
    CONSTRAINT ck_road_race_off_course CHECK (off_course_time BETWEEN 0 AND 600),
    CONSTRAINT ck_road_race_shape CHECK (
        (finished AND finish_time > 0 AND finish_time <= 600 AND checkpoint_count > 0 AND awarded_coins > 0)
        OR (NOT finished AND finish_time IS NULL AND awarded_coins = 0))
);

-- 코스별 최고 기록: 작은 시간 → 이른 서버 시각 → 작은 race_id
CREATE INDEX ix_road_races_best ON road_races (player_id, course_id, finish_time, created_at, race_id) WHERE finished;

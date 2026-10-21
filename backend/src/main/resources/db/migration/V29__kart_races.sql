-- ============================================================================
--  V29 카트 레이스 상세 기록 (backend/docs/kart-races.md)
--
--   - kart_races : 회원 한 명의 레이스 한 판. (player_id, race_id) 가 유일하다.
--       보상은 기존 business_operations(KART_RACE) + coin_transactions(GAME_REWARD, PRIMARY) 로만 남긴다.
--       별도 보상 원장은 두지 않는다. DNF(보상 0)는 원장 행이 없다 (ck_coin_transaction_amount).
--   - response_json : 첫 저장 때의 정본 응답. 재전송은 이 값에 replay=true 만 바꿔 돌려준다.
--   - 최고 기록은 별도 표 없이 이 표를 (finish_time|best_lap_time, created_at, race_id) 순서로 조회한다.
--       부분 인덱스가 그 순서를 그대로 받친다.
--   - vehicle_id 는 FK 가 아닌 텍스트다. 차를 지우거나 팔아도 지난 기록은 남아야 한다.
--
--  검사 제약은 서버 검증(KartRaceRules)과 같은 범위를 DB 에서도 막는다.
--  번호: V28 은 병렬로 진행 중인 다른 브랜치 몫으로 비워 두고 V29 로 둔다
--  (Flyway 는 빈 번호를 건너뛰므로 V28 이 나중에 머지되면 outOfOrder 설정 없이는 적용되지 않는다 — 머지 순서 주의).
-- ============================================================================

CREATE TABLE kart_races (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    player_id             UUID          NOT NULL REFERENCES players (id),
    race_id               UUID          NOT NULL,
    business_operation_id UUID          NOT NULL REFERENCES business_operations (id),
    request_hash          CHAR(64)      NOT NULL,
    vehicle_id            VARCHAR(64),
    difficulty            VARCHAR(20)   NOT NULL,
    input_mode            VARCHAR(20)   NOT NULL,
    dnf                   BOOLEAN       NOT NULL,
    finish_rank           SMALLINT,
    finish_time           NUMERIC(6, 3),
    best_lap_time         NUMERIC(6, 3),
    completed_laps        SMALLINT      NOT NULL,
    checkpoint_count      SMALLINT      NOT NULL,
    drift_count           INTEGER       NOT NULL,
    boost_count           INTEGER       NOT NULL,
    offroad_time          NUMERIC(6, 3) NOT NULL,
    awarded_coins         BIGINT        NOT NULL,
    response_json         JSONB         NOT NULL,
    created_at            TIMESTAMPTZ   NOT NULL DEFAULT now(),
    CONSTRAINT uq_kart_race_player_race UNIQUE (player_id, race_id),
    CONSTRAINT uq_kart_race_operation UNIQUE (business_operation_id),
    CONSTRAINT ck_kart_race_request_hash CHECK (request_hash ~ '^[0-9a-f]{64}$'),
    CONSTRAINT ck_kart_race_vehicle CHECK (vehicle_id IS NULL OR vehicle_id ~ '^[A-Za-z0-9_-]{1,64}$'),
    CONSTRAINT ck_kart_race_difficulty CHECK (difficulty IN ('BEGINNER', 'NORMAL', 'EXPERT')),
    CONSTRAINT ck_kart_race_input_mode CHECK (input_mode IN ('KEYBOARD', 'HAND', 'MIXED')),
    CONSTRAINT ck_kart_race_counts CHECK (drift_count BETWEEN 0 AND 1000 AND boost_count BETWEEN 0 AND 1000),
    CONSTRAINT ck_kart_race_offroad CHECK (offroad_time BETWEEN 0 AND 300),
    CONSTRAINT ck_kart_race_best_lap_range CHECK (best_lap_time IS NULL OR (best_lap_time > 0 AND best_lap_time <= 300)),
    -- 완주: 1~4위, 3바퀴, 체크포인트 24개, 0 < 시간 <= 300, 0 < 최고 랩 <= 완주 시간
    -- DNF : 순위·시간 없음, 0~2바퀴, 바퀴*8 <= 체크포인트 <= 바퀴*8+8, 1바퀴 이상일 때만 최고 랩
    CONSTRAINT ck_kart_race_shape CHECK (
        (NOT dnf
            AND finish_rank BETWEEN 1 AND 4
            AND completed_laps = 3
            AND checkpoint_count = 24
            AND finish_time > 0 AND finish_time <= 300
            AND best_lap_time IS NOT NULL AND best_lap_time <= finish_time)
        OR
        (dnf
            AND finish_rank IS NULL
            AND finish_time IS NULL
            AND completed_laps BETWEEN 0 AND 2
            AND checkpoint_count BETWEEN completed_laps * 8 AND completed_laps * 8 + 8
            AND ((completed_laps = 0) = (best_lap_time IS NULL)))),
    -- 보상 = 순위 보상(120/80/50/30) + 150초 미만 시간 보너스. 최대 120 + 150
    CONSTRAINT ck_kart_race_awarded CHECK (
        (dnf AND awarded_coins = 0) OR (NOT dnf AND awarded_coins BETWEEN 30 AND 270))
);

-- 플레이어 최고 완주 기록: 작은 시간 → 이른 서버 시각 → 작은 race_id
CREATE INDEX ix_kart_races_best_finish
    ON kart_races (player_id, finish_time, created_at, race_id)
    WHERE NOT dnf;

-- 플레이어 최고 랩 기록 (DNF 제외)
CREATE INDEX ix_kart_races_best_lap
    ON kart_races (player_id, best_lap_time, created_at, race_id)
    WHERE NOT dnf AND best_lap_time IS NOT NULL;

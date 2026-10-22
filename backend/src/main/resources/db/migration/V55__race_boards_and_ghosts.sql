-- ============================================================================
--  V55 레이스 랭킹 · 카트 고스트 (17단계, backend/docs/race-boards.md)
--
--   - 랭킹은 별도 표 없이 기록 표(kart_races · road_races)에서 플레이어마다 최고 기록 1줄을 골라 순위를 매긴다.
--     아래 부분 인덱스가 (보드 키, 시간) 순서를 받친다.
--   - kart_ghosts : 타임어택 완주 한 판의 입력 trace (비충돌 고스트). 회원 한 명의 레이스 한 판에 하나.
--     시뮬레이션 버전 · seed · hz · 마지막 checksum 을 같이 저장 → 클라이언트가 다시 돌려 같은 checksum 일 때만 보여 준다.
-- ============================================================================

CREATE INDEX ix_kart_races_board ON kart_races (track_id, mode, finish_time, created_at, race_id) WHERE NOT dnf;
CREATE INDEX ix_road_races_board ON road_races (course_id, finish_time, created_at, race_id) WHERE finished;

CREATE TABLE kart_ghosts (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    player_id      UUID        NOT NULL REFERENCES players (id),
    race_id        UUID        NOT NULL,
    track_id       VARCHAR(32) NOT NULL,
    mode           VARCHAR(20) NOT NULL,
    sim_version    INTEGER     NOT NULL,
    hz             INTEGER     NOT NULL,
    seed           BIGINT      NOT NULL,
    checksum       CHAR(8)     NOT NULL,
    finish_tick    INTEGER     NOT NULL,
    finish_time    NUMERIC(6, 3) NOT NULL,
    request_hash   CHAR(64)    NOT NULL,
    inputs         JSONB       NOT NULL,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_kart_ghost_race UNIQUE (player_id, race_id),
    CONSTRAINT fk_kart_ghost_race FOREIGN KEY (player_id, race_id) REFERENCES kart_races (player_id, race_id),
    CONSTRAINT ck_kart_ghost_checksum CHECK (checksum ~ '^[0-9a-f]{8}$'),
    CONSTRAINT ck_kart_ghost_numbers CHECK (sim_version > 0 AND hz BETWEEN 30 AND 240 AND finish_tick > 0 AND finish_time > 0)
);

CREATE INDEX ix_kart_ghosts_board ON kart_ghosts (track_id, mode, finish_time, created_at);

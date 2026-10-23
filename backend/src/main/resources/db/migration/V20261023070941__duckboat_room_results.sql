-- ============================================================================
--  오리배 멀티 레이스 결과 (오리배 멀티 ⑥ · backend/.../duckboat/DuckboatResults.java)
--
--   - duckboat_room_results : 끝난 방 하나 · 그 판에 배를 받은 사람 한 명 = 한 줄. (room_id, player_id) 유일 → 같은 방 보상은 한 번.
--     방 상태 자체는 서버 메모리(DuckboatService)에 있고, 끝날 때 결과만 남긴다.
--   - 순위는 봇 포함 6척 기준 (1~6). 코인은 사람 2명 이상으로 시작해 끝까지 직접 달린 1~3등만 (60 · 40 · 20)
--     → business_operations(DUCKBOAT_ROOM) + coin_transactions(GAME_REWARD, PRIMARY). 하루 게임 보상 한도로 줄어든 실제 금액을 적는다.
-- ============================================================================

CREATE TABLE duckboat_room_results (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    room_id               UUID          NOT NULL,
    player_id             UUID          NOT NULL REFERENCES players (id),
    business_operation_id UUID          NOT NULL UNIQUE REFERENCES business_operations (id),
    rank                  SMALLINT      NOT NULL,
    humans                SMALLINT      NOT NULL,
    finish_time           NUMERIC(6, 3),
    dnf                   BOOLEAN       NOT NULL,
    bot_finished          BOOLEAN       NOT NULL DEFAULT false,
    awarded_coins         BIGINT        NOT NULL,
    created_at            TIMESTAMPTZ   NOT NULL DEFAULT now(),
    CONSTRAINT uq_duckboat_room_result UNIQUE (room_id, player_id),
    CONSTRAINT ck_duckboat_room_rank CHECK (rank BETWEEN 1 AND 6),
    CONSTRAINT ck_duckboat_room_humans CHECK (humans BETWEEN 1 AND 6),
    CONSTRAINT ck_duckboat_room_shape CHECK ((dnf AND finish_time IS NULL) OR (NOT dnf AND finish_time > 0 AND finish_time <= 120)),
    CONSTRAINT ck_duckboat_room_awarded CHECK (awarded_coins >= 0 AND awarded_coins <= 60
        AND (awarded_coins = 0 OR (NOT dnf AND NOT bot_finished AND rank <= 3 AND humans >= 2)))
);

CREATE INDEX ix_duckboat_room_results_player ON duckboat_room_results (player_id, created_at DESC);

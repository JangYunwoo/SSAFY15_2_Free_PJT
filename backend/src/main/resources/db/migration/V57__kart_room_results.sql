-- ============================================================================
--  V57 실시간 멀티 카트 레이스 결과 (18단계, backend/docs/kart-rooms.md)
--
--   - kart_room_results : 끝난 방 하나 · 참가자 한 명 = 한 줄. (room_id, player_id) 유일 → 같은 방 보상은 한 번.
--     방 상태 자체는 서버 메모리(KartRoomService)에 있고, 끝날 때 결과만 남긴다.
--   - 보상은 랭킹전(RANKED) 완주 순위만: business_operations(KART_ROOM) + coin_transactions(GAME_REWARD, PRIMARY).
--     친선전(FRIENDLY)과 DNF 는 0 (원장 행 없음).
-- ============================================================================

CREATE TABLE kart_room_results (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    room_id               UUID          NOT NULL,
    player_id             UUID          NOT NULL REFERENCES players (id),
    business_operation_id UUID          NOT NULL UNIQUE REFERENCES business_operations (id),
    kind                  VARCHAR(10)   NOT NULL,
    track_id              VARCHAR(32)   NOT NULL,
    rank                  SMALLINT      NOT NULL,
    finish_time           NUMERIC(6, 3),
    dnf                   BOOLEAN       NOT NULL,
    awarded_coins         BIGINT        NOT NULL,
    created_at            TIMESTAMPTZ   NOT NULL DEFAULT now(),
    CONSTRAINT uq_kart_room_result UNIQUE (room_id, player_id),
    CONSTRAINT ck_kart_room_kind CHECK (kind IN ('RANKED', 'FRIENDLY')),
    CONSTRAINT ck_kart_room_rank CHECK (rank BETWEEN 0 AND 4),
    CONSTRAINT ck_kart_room_shape CHECK ((dnf AND finish_time IS NULL AND awarded_coins = 0)
        OR (NOT dnf AND finish_time > 0 AND finish_time <= 300)),
    CONSTRAINT ck_kart_room_awarded CHECK (awarded_coins >= 0 AND (kind = 'RANKED' OR awarded_coins = 0))
);

CREATE INDEX ix_kart_room_results_player ON kart_room_results (player_id, created_at DESC);

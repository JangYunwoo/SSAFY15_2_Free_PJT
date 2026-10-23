-- ============================================================================
--  V68 내가 만든 것(그림 초안 · 서바이벌 총 그림 · 카트 서킷)을 서버로
--
--  지금까지 프론트가 브라우저 localStorage 에만 들고 있던 회원의 창작물을 DB 로 옮긴다.
--   - kind = drawing      : 그리기 작업실 그림 초안 (최근 20개)
--   - kind = blaster      : 서바이벌 총 그림 (1개, slot = default)
--   - kind = kart-circuit : 카트 내 서킷 그린 선 (1개, slot = default)
--
--  data 칸은 서버가 모양을 정의하지 않는다. 게임 클라이언트가 쓰는 모양을 그대로 보관한다.
-- ============================================================================

CREATE TABLE player_creations (
    player_id  UUID        NOT NULL REFERENCES players (id) ON DELETE CASCADE,
    kind       VARCHAR(20) NOT NULL,
    slot       VARCHAR(64) NOT NULL,
    name       VARCHAR(30) NOT NULL DEFAULT '',
    data       JSONB       NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, kind, slot),
    CONSTRAINT ck_player_creations_kind CHECK (kind IN ('drawing', 'blaster', 'kart-circuit'))
);

CREATE INDEX ix_player_creations_recent ON player_creations (player_id, kind, updated_at DESC);

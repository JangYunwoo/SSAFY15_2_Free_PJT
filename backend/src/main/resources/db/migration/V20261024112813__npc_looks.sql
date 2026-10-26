-- npc_looks
-- ============================================================================
--  내 화면에서만 주민 꾸미기 (docs/designs/npc-life-companion.md 14-3)
--
--   - 회원 한 명 × 주민 하나 = 한 줄. 그 회원 화면에서만 쓰고 섬에 알리지 않는다 (남은 못 본다)
--   - vehicle_id : 주민 몸으로 쓸 내 그린 탈것 (앞모습 캐릭터만 — 서버가 소유 · 모양 확인). NULL = 원래 몸
--                  탈것을 지우면(soft delete) 읽을 때 빠지고, 행이 실제로 지워지면 NULL
--   - nickname   : 내가 붙인 별명 (1~12자, 앞뒤 공백 없음). NULL = 원래 이름. 화면 글자로만 쓰고 주민 대사 · LLM 은 원래 이름
--   - named_at   : 처음 별명을 붙인 때 — 주민이 한 번만 반응한다 ([원래대로] 로 별명을 지워도 남김)
-- ============================================================================

CREATE TABLE npc_looks (
    player_id   UUID          NOT NULL REFERENCES players (id),
    npc_code    VARCHAR(32)   NOT NULL,
    vehicle_id  UUID          REFERENCES drawn_vehicles (id) ON DELETE SET NULL,
    nickname    VARCHAR(12),
    named_at    TIMESTAMPTZ,
    updated_at  TIMESTAMPTZ   NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, npc_code),
    CONSTRAINT ck_npc_look_nickname CHECK (nickname IS NULL OR (char_length(nickname) BETWEEN 1 AND 12 AND nickname = btrim(nickname)))
);

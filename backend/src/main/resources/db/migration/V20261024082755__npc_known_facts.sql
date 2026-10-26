-- npc_known_facts
-- ============================================================================
--  주민 수첩 '알게 된 것' (docs/designs/npc-life-companion.md 14-2 · 10단계)
--
--   - npc_known_facts : 회원 한 명이 주민 하나에게서 들은 사실 하나 = 한 줄
--   - fact_id         : npc/world.json known 표의 사실 id ({주민}.{칸}, 예: kart.age · kart.with.factory)
--                       노트 대답의 reveals 로 고른 대답이 그 사실을 말하면 남긴다 (대화 모드 · 쉬는 모드 똑같이)
--   - 조회는 항상 player_id (수첩 한 번에 16명) 또는 (player_id, npc_code) 로만
-- ============================================================================

CREATE TABLE npc_known_facts (
    player_id   UUID          NOT NULL REFERENCES players (id),
    npc_code    VARCHAR(32)   NOT NULL,
    fact_id     VARCHAR(64)   NOT NULL,
    learned_at  TIMESTAMPTZ   NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, npc_code, fact_id)
);

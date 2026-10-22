-- ============================================================================
--  V66 LLM NPC 기억 (docs/designs/local-llm-npc-architecture.md 4단계)
--
--   - npc_memories : 회원 한 명 · NPC 하나 = 한 줄. 대화 원문은 저장하지 않고,
--     모델이 고른 "다음에도 기억할 만한 사실" 한 줄씩만 최근 5개까지 (facts, 줄바꿈으로 구분).
--   - talks · last_talked_at : 몇 번째 만남인지 · 마지막으로 본 지 며칠인지 (대사에 자연스럽게 씀)
--   - 조회는 항상 (player_id, npc_code) 로만. 90일 동안 말을 안 걸면 NpcMemories 가 지운다.
-- ============================================================================

CREATE TABLE npc_memories (
    player_id       UUID          NOT NULL REFERENCES players (id),
    npc_code        VARCHAR(32)   NOT NULL,
    facts           TEXT          NOT NULL DEFAULT '',
    talks           INTEGER       NOT NULL DEFAULT 0,
    last_talked_at  TIMESTAMPTZ   NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, npc_code),
    CONSTRAINT ck_npc_memories_talks CHECK (talks >= 0),
    CONSTRAINT ck_npc_memories_facts CHECK (length(facts) <= 1000)
);

CREATE INDEX ix_npc_memories_last_talked ON npc_memories (last_talked_at);

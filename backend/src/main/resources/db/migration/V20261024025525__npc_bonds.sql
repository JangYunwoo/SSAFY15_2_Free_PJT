-- npc_bonds
-- ============================================================================
--  주민 친밀도 (docs/designs/npc-life-companion.md 9장 · 14장 5단계)
--
--   - npc_bonds : 회원 한 명 · 주민 하나 = 한 줄. 점수 → 단계 new(0) · known(10+) · friend(40+) · close(100+)
--   - score      : 대화 +2 (섬 하루 1번, 대화 모드 · 쉬는 모드 똑같이) · 동행 끝 +5 · 같이 놀이 +5 · 칭찬 +1 · 무례 -3
--   - met_count  : 대화로 점수를 받은 섬 날짜 수 (= 몇 번 만났나). npc_memories.talks(30분 쉬면 +1, 대화 모드만)는 LLM 상황 줄용으로 그대로 둔다
--   - last_met_at: 마지막으로 만난 때. 90일마다 단계 하나 내려감 (NpcBonds 가 다음 만남 때 반영)
--   - talk_day   : 대화 점수를 마지막으로 받은 섬 날짜 번호 (섬 하루 1번 막기)
--   - gain_date · gain_today : 실제 하루(서울) 동안 오른 점수 (상한 +10)
--   - 조회는 항상 (player_id, npc_code) 또는 player_id 로만
-- ============================================================================

CREATE TABLE npc_bonds (
    player_id    UUID          NOT NULL REFERENCES players (id),
    npc_code     VARCHAR(32)   NOT NULL,
    score        INTEGER       NOT NULL DEFAULT 0,
    met_count    INTEGER       NOT NULL DEFAULT 0,
    last_met_at  TIMESTAMPTZ   NOT NULL DEFAULT now(),
    talk_day     BIGINT        NOT NULL DEFAULT -1,
    gain_date    DATE,
    gain_today   INTEGER       NOT NULL DEFAULT 0,
    PRIMARY KEY (player_id, npc_code),
    CONSTRAINT ck_npc_bonds_score CHECK (score >= 0),
    CONSTRAINT ck_npc_bonds_met CHECK (met_count >= 0),
    CONSTRAINT ck_npc_bonds_gain CHECK (gain_today >= 0)
);

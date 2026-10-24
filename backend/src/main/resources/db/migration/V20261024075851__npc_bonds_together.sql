-- npc_bonds_together
-- ============================================================================
--  주민과 같이 하기를 받아들인 횟수 (docs/designs/npc-life-companion.md 14-2 · 9단계)
--
--   - together_count : 같이 가기 · 따라와 · 같이 놀이 · 약속을 주민이 받아들인 횟수 (점수와 따로 셈)
--                      0 이면 그 주민과의 첫 같이 하기 → 확률 거절(낯가림 · 망설임 …)을 건너뛰고 수락
--                      (잠 · 물가 같은 사실 조건은 그대로). 이미 있던 줄은 0 에서 시작 (한 번은 그냥 수락)
-- ============================================================================

ALTER TABLE npc_bonds ADD COLUMN together_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE npc_bonds ADD CONSTRAINT ck_npc_bonds_together CHECK (together_count >= 0);

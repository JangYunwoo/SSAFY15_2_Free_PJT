-- AI 주민 세상 S4 (docs/designs/ai-npc-world.md 3-1 · 사용자 결정 "비우고 진행", 2026-11-02):
-- 동물 놀이 주인이던 자리를 새 사람 주민이 맡는다. 같은 code 라 옛 주민과 쌓은 기억 · 친밀도 · 알게 된 것 · 부탁 · 꾸미기를
-- 새 사람이 이어받으면 이상하므로 비운다. 대화 기록(npc_ai_turns) · 신고(npc_reports)는 운영 기록이라 남긴다.
-- fish · claw · catchball = 옛 AI 동물 주인 (첨벙 · 탕탕 · 피융), 나머지 다섯은 AI 가 없던 놀이 주인 (행이 없으면 아무 일 없음)
DELETE FROM npc_memories WHERE npc_code IN ('fish', 'claw', 'catchball', 'garden', 'chicken', 'fruit', 'locks', 'parade');
DELETE FROM npc_bonds WHERE npc_code IN ('fish', 'claw', 'catchball', 'garden', 'chicken', 'fruit', 'locks', 'parade');
DELETE FROM npc_known_facts WHERE npc_code IN ('fish', 'claw', 'catchball', 'garden', 'chicken', 'fruit', 'locks', 'parade');
DELETE FROM npc_requests WHERE npc_code IN ('fish', 'claw', 'catchball', 'garden', 'chicken', 'fruit', 'locks', 'parade');
DELETE FROM npc_gifts WHERE npc_code IN ('fish', 'claw', 'catchball', 'garden', 'chicken', 'fruit', 'locks', 'parade');
DELETE FROM npc_looks WHERE npc_code IN ('fish', 'claw', 'catchball', 'garden', 'chicken', 'fruit', 'locks', 'parade');
DELETE FROM npc_story_profile_recalls WHERE npc_code IN ('fish', 'claw', 'catchball', 'garden', 'chicken', 'fruit', 'locks', 'parade');

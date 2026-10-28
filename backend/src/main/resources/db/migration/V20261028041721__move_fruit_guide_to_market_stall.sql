-- 확장된 경동시장 청과 노점 앞으로 과일 심부름 상인을 옮긴다.
UPDATE npc_definitions
SET position = '{"x":54.475,"y":0,"z":-19.575}'::jsonb
WHERE code = 'FRUIT_GUIDE';

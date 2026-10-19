-- 기존 UUID와 진행·보상 기록을 유지하며 경동시장 화면 배치에 맞춘다.
UPDATE npc_definitions
SET name = '청과상 보리', position = '{"x":34.9,"y":0,"z":-8.9}'::jsonb
WHERE code = 'FRUIT_GUIDE';

-- frontend world.canWalk(반경 0.5)와 NPC 앞에서의 도보 경로를 검증한 자리.
UPDATE collectible_spawns AS s
SET position = jsonb_build_object('x', p.x, 'y', 0, 'z', p.z)
FROM (VALUES
 ('FRUIT_01',32,-10), ('FRUIT_02',30,-12), ('FRUIT_03',32,-14),
 ('FRUIT_04',34,-16), ('FRUIT_05',36,-18), ('FRUIT_06',40,-18),
 ('FRUIT_07',42,-16), ('FRUIT_08',42,-14), ('FRUIT_09',42,-12), ('FRUIT_10',40,-10)
) AS p(code,x,z)
WHERE s.spawn_code = p.code;

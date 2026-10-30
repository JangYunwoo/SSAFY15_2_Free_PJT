-- 2차 지도 개편: 곧게 편 율곡로가 농부의마켓 남쪽을 지나며 광장을 23×23 → 16×16 으로 줄임 (북쪽 · 서쪽 변 그대로 · 가운데 (62.5, -26.5) → (59, -30)).
--  frontend/src/data/landmarkSites.js gyeongdong · frontend/src/game/gyeongdongMarketPlan.js 와 같은 자리.
-- 과일 심부름 청과상 보리: 청과 노점 바로 앞 (옛 자리 (54.475, -19.575) 는 새 율곡로 위)
UPDATE npc_definitions
SET position = '{"x":53.6,"y":0,"z":-24.9}'::jsonb
WHERE code = 'FRUIT_GUIDE';
-- 과일 자리: 새 가운데에서 반지름 4.875 (분수 꽃 화단 바깥 산책로) · 36도 간격 그대로
UPDATE collectible_spawns AS s
SET position = jsonb_build_object('x', p.x, 'y', 0, 'z', p.z)
FROM (VALUES
 ('FRUIT_01',63.64,-28.49),
 ('FRUIT_02',61.87,-26.06),
 ('FRUIT_03',59,-25.13),
 ('FRUIT_04',56.13,-26.06),
 ('FRUIT_05',54.36,-28.49),
 ('FRUIT_06',54.36,-31.51),
 ('FRUIT_07',56.13,-33.94),
 ('FRUIT_08',59,-34.88),
 ('FRUIT_09',61.87,-33.94),
 ('FRUIT_10',63.64,-31.51)
) AS p(code, x, z)
WHERE s.spawn_code = p.code;
-- 장소 발견: 광장 가운데 (옛 값 (56, -19) 은 줄어든 광장 밖)
UPDATE story_discoverable_places SET center_x = 59, center_z = -30 WHERE place_code = 'gyeongdong';

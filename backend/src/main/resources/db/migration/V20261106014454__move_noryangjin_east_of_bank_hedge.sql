-- 노량진수산시장을 동쪽으로 3칸 옮긴 데 맞춰 서버 좌표를 옮긴다 (frontend/src/data/landmarkSites.js noryangjin dx 0.5 → 3.5)
--  은행 광장을 수산시장 골목 너비로 넓히고 둘레에 덤불 울타리를 두른 만큼 (bankPlaza.js) · 수산시장: (-35, 89) → (-32, 89)

-- 장소 발견 판정 중심 (반경은 그대로)
UPDATE story_discoverable_places SET center_x = -32, center_z = 89 WHERE place_code = 'noryangjin';

-- 이야기 퀘스트 목표: 건물 입구 = 옮긴 랜드마크 중심 + door
UPDATE quest_checkpoints c
SET position=jsonb_build_object('x',t.x,'y',0,'z',t.z)
FROM (VALUES
 ('NORYANGJIN','noryangjin',-32,92)
) AS t(code,landmark_id,x,z)
WHERE c.code=t.code;

-- 동글서울 은행 · 노량진수산시장을 앞면 · 앞마당이 한 줄로 나란히 서게 옮긴 데 맞춰 서버 좌표를 옮긴다 (frontend/src/data/landmarkSites.js)
--  은행: (-52, 83) → (-49, 88) · 노량진수산시장: (-38, 91) → (-35, 89) · 남서쪽 아파트와 떨어지게 둘 다 북쪽 · 동쪽으로

-- 장소 발견 판정 중심 (반경은 그대로)
UPDATE story_discoverable_places SET center_x = -49, center_z = 88 WHERE place_code = 'bank';
UPDATE story_discoverable_places SET center_x = -35, center_z = 89 WHERE place_code = 'noryangjin';

-- 이야기 퀘스트 목표: 건물 입구 = 옮긴 랜드마크 중심 + door (frontend tests/landmarkQuestTargets.test.js 가 확인)
UPDATE quest_checkpoints c
SET position=jsonb_build_object('x',t.x,'y',0,'z',t.z)
FROM (VALUES
 ('NORYANGJIN','noryangjin',-35,92)
) AS t(code,landmark_id,x,z)
WHERE c.code=t.code;

-- NPC: 서울섬 은행 옆 한강 지킴이 물결 (frontend storyQuest.js STORY_NPCS · 은행을 따라 동쪽 3칸 · 남쪽 5칸)
UPDATE npc_definitions n
SET position=jsonb_build_object('x',t.x,'y',0,'z',t.z)
FROM (VALUES
 ('HANGANG_GUIDE',-53.65,81.7)
) AS t(code,x,z)
WHERE n.code=t.code;

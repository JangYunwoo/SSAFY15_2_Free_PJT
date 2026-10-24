-- 샛강을 남쪽으로 옮겨 여의도를 넓힘 (frontend seoulMap.js STREAMS 샛강) · 국회의사당 1칸 · 63빌딩 3칸 · 서울섬 은행·노량진수산시장 6칸 남쪽
--  이야기 퀘스트 목표: 건물 입구 = 옮긴 랜드마크 중심 + door (frontend tests/landmarkQuestTargets.test.js 가 확인)
--  code 로 찾아 바꾸는 UPDATE 라 데일리·반복 체크포인트도 같이 바뀌고, 진행·보상 기록은 그대로.
UPDATE quest_checkpoints c
SET position=jsonb_build_object('x',t.x,'y',0,'z',t.z)
FROM (VALUES
 ('ASSEMBLY','assembly',-46.6,63.9),
 ('B63','b63',-37.2,74.5),
 ('NORYANGJIN','noryangjin',-38,94)
) AS t(code,landmark_id,x,z)
WHERE c.code=t.code;

-- NPC: 서울섬 은행 옆 (frontend storyQuest.js STORY_NPCS · 은행을 따라 6칸 남쪽)
UPDATE npc_definitions n
SET position=jsonb_build_object('x',t.x,'y',0,'z',t.z)
FROM (VALUES
 ('HANGANG_GUIDE',-56.65,76.7)
) AS t(code,x,z)
WHERE n.code=t.code;

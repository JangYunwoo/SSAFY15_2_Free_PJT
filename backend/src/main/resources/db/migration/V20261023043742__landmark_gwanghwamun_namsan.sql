-- landmark_gwanghwamun_namsan
-- 광화문광장 앞을 비우고 넓힘 (frontend src/data/landmarkSites.js · 2호선 북쪽 구간을 시청 남쪽으로 옮기면서)
--  광화문광장 15×12칸 · N서울타워·남산 이태원 쪽 (4.5, 19) · 숭례문 1칸 남쪽 · 명동 동쪽으로 (폭 5.5칸, 출입구 북쪽)
--  서버에 좌표로 저장된 이야기 퀘스트 목표 4곳과 해치 안내원 NPC만 새 자리로. 기존 UUID와 진행·보상 기록은 그대로 둔다.
--  모두 code 로 찾아 바꾸는 UPDATE 라 없는 code 는 아무 행도 안 바꾸고 넘어간다 (새 행을 만들지 않음).
--  협동 공사 현장 좌표는 DB 가 아니라 application.yml app.coop.sites 'gwanghwa-site' (중랑구 106, -34) 에서 같이 바꿈.

-- 이야기 퀘스트 목표: 건물 입구 = 옮긴 랜드마크 중심 + door (frontend tests/landmarkQuestTargets.test.js 가 확인)
--  데일리·반복 체크포인트(V26·V27)도 code 가 같아서 함께 바뀐다.
UPDATE quest_checkpoints c
SET position=jsonb_build_object('x',t.x,'y',0,'z',t.z)
FROM (VALUES
 ('GWANGHWAMUN','gwanghwamun',0.5,1.3),
 ('SUNGNYEMUN','sungnyemun',-0.5,6.4),
 ('MYEONGDONG','myeongdong',11.75,-7.3),
 ('NAMSAN','namsan',-2,19)
) AS t(code,landmark_id,x,z)
WHERE c.code=t.code;

-- NPC: frontend 와 같은 자리 (storyQuest.js STORY_NPCS · 광화문광장 기준이라 넓힌 광장만큼 옮겨짐)
UPDATE npc_definitions n
SET position=jsonb_build_object('x',t.x,'y',0,'z',t.z)
FROM (VALUES
 ('SEOUL_GUIDE',-8.2,0.85)       -- 넓힌 광화문광장 서쪽 끝 옆
) AS t(code,x,z)
WHERE n.code=t.code;

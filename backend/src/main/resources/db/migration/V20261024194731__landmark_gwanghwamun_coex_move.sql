-- landmark_gwanghwamun_coex_move
-- 광화문광장을 2칸 남쪽으로 (경복궁 남쪽 담과 광장 사이에 율곡로를 냄) · 코엑스를 같은 블록 남서쪽 부지로 (frontend src/data/landmarkSites.js)
--  서버에 좌표로 저장된 이야기 퀘스트 목표 2곳과 해치 안내원 NPC만 새 자리로. 기존 UUID와 진행·보상 기록은 그대로 둔다.
--  모두 code 로 찾아 바꾸는 UPDATE 라 없는 code 는 아무 행도 안 바꾸고 넘어간다 (새 행을 만들지 않음).

-- 이야기 퀘스트 목표: 건물 입구 = 옮긴 랜드마크 중심 + door (frontend tests/landmarkQuestTargets.test.js 가 확인)
--  데일리·반복 체크포인트(V26·V27)도 code 가 같아서 함께 바뀐다.
UPDATE quest_checkpoints c
SET position=jsonb_build_object('x',t.x,'y',0,'z',t.z)
FROM (VALUES
 ('GWANGHWAMUN','gwanghwamun',0.5,3.3),
 ('COEX','coex',63.9,91.5)
) AS t(code,landmark_id,x,z)
WHERE c.code=t.code;

-- NPC: frontend 와 같은 자리 (storyQuest.js STORY_NPCS · 광화문광장 기준이라 옮긴 광장만큼 같이)
UPDATE npc_definitions n
SET position=jsonb_build_object('x',t.x,'y',0,'z',t.z)
FROM (VALUES
 ('SEOUL_GUIDE',-8.2,2.85)       -- 광화문광장 서쪽 끝 옆
) AS t(code,x,z)
WHERE n.code=t.code;

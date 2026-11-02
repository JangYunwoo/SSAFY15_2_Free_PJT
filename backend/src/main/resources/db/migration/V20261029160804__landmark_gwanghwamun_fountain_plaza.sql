-- landmark_gwanghwamun_fountain_plaza
-- 광화문광장을 분수 광장으로 (frontend src/game/gwanghwamunPlaza.js · landmarkSites.js)
--  광장 부지 14×17칸 (북쪽 분수 정원 · 남쪽 벽돌 광장) · 경복궁과 사이 동서 큰길 바로 밑부터 청계천까지 · 가운데 (1, -10.5) · 출입구는 남쪽 돌다리 북쪽 끝 (1, -2.5)
--  광장 남쪽은 기존 청계천 줄을 서쪽으로 곧게 이은 물길 · 청계광장도 큰길 밑부터 물길까지 8×17칸 · 가운데 (13, -10.5) · 출입구 (8.5, -10.5)
--  명동 부지를 없애고 관광안내소 부스를 청계광장 옛 소라스프링 자리로 옮겨 '광장 안내소'로 (plazaInfoBooth.js)
--  해치 안내원은 광장 안내소 옆 (9.9, -4)
--  code 로 찾아 바꾸는 UPDATE 라 없는 code 는 아무 행도 안 바꾼다. 기존 UUID · 진행 · 보상 기록은 그대로 둔다.

-- 이야기 퀘스트 목표: 건물 입구 = 랜드마크 중심 + door (frontend tests/landmarkQuestTargets.test.js 가 확인)
--  데일리·반복 체크포인트(V26·V27)도 code 가 같아서 함께 바뀐다.
UPDATE quest_checkpoints c
SET position=jsonb_build_object('x',t.x,'y',0,'z',t.z)
FROM (VALUES
 ('GWANGHWAMUN','gwanghwamun',1,-2.5),
 ('MYEONGDONG','cheonggye',8.5,-10.5)
) AS t(code,landmark_id,x,z)
WHERE c.code=t.code;

UPDATE quest_checkpoints SET label='광장 안내소' WHERE code='MYEONGDONG';

-- '남산 가는 길' 이야기 퀘스트 · '남산 오르는 날' 데일리: 명동 대신 광장 안내소
UPDATE quest_definitions
SET description='광장 안내소를 지나 N서울타워, 이태원 안내판까지 걸어 보기',
    dialog='{"offer":["이번엔 청계광장 광장 안내소에 들렀다가 남쪽 남산 N서울타워,","그리고 이태원까지 다녀와 줘."],
    "progress":["광장 안내소 → N서울타워 → 이태원 순서로 가면 편해."],
    "complete":["남산까지 다녀왔구나! 마지막으로 보여 주고 싶은 게 있어."]}'::jsonb
WHERE code='SEOUL_FIRST_3';

UPDATE quest_definitions
SET description='광장 안내소와 N서울타워 안내판을 방문해 주세요.',
    dialog=jsonb_set(dialog,'{offer}',jsonb_build_array('광장 안내소와 N서울타워 안내판을 방문해 주세요.'))
WHERE code='DAILY_NAMSAN';

-- NPC: frontend 와 같은 자리 (storyQuest.js STORY_NPCS)
UPDATE npc_definitions n
SET position=jsonb_build_object('x',t.x,'y',0,'z',t.z)
FROM (VALUES
 ('SEOUL_GUIDE',9.9,-4)       -- 청계광장 광장 안내소 부스 서쪽
) AS t(code,x,z)
WHERE n.code=t.code;

-- 지도 안개를 걷어 내는 방문 장소: 옮긴 광장 두 곳 · 없앤 명동은 지움 (광장 안내소는 청계광장 안)
UPDATE story_discoverable_places SET center_x=1, center_z=-10.5 WHERE place_code='gwanghwamun';
UPDATE story_discoverable_places SET center_x=13, center_z=-10.5 WHERE place_code='cheonggye';
DELETE FROM player_place_discoveries WHERE place_code='myeongdong';
DELETE FROM story_discoverable_places WHERE place_code='myeongdong';

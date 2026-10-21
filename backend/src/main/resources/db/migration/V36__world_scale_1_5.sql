-- 서울섬 1.5배 넓히기 (frontend mapConst.js WORLD_SCALE = 1.5)
--  건물 크기는 그대로 두고 랜드마크 위치·칸 수만 1.5배로 늘려 건물 사이 길을 넓혔다.
--  랜드마크에 붙은 자리(입구·NPC·과일)는 그 랜드마크가 옮겨 간 만큼 같이 옮기고 (부지 크기는 그대로라 1.5배로 늘리면 부지 밖),
--  플레이어가 저장해 둔 섬 위치는 1.5배로 늘린다. 기존 UUID와 진행·보상 기록은 그대로 둔다.
--  서울섬 은행이 여의도로 옮겨 오면서 한강 지킴이 물결은 은행 뒤 한강공원으로.

-- 이야기 퀘스트 목표: 건물 입구 = 넓힌 랜드마크 중심 + door (frontend tests/landmarkQuestTargets.test.js 가 확인)
--  ONCE 퀘스트에서 복사된 데일리 체크포인트(V26·V27)도 code 가 같아서 함께 바뀐다.
UPDATE quest_checkpoints c
SET position=jsonb_build_object('x',t.x,'y',0,'z',t.z)
FROM (VALUES
 ('GYEONGBOK','gyeongbok',0.75,-14.5),
 ('GWANGHWAMUN','gwanghwamun',0.75,-2.5),
 ('SUNGNYEMUN','sungnyemun',-3.75,11.0),
 ('HEUNGINJIMUN','heunginjimun',31.5,-6.25),
 ('DDP','ddp',30.75,3.95),
 ('MYEONGDONG','myeongdong',12.0,6.4),
 ('NAMSAN','namsan',5.5,18.0),
 ('ITAEWON','itaewon',17.25,29.5),
 ('BUGAK_NIGHT','bugak',16.5,-19.55),
 ('ASSEMBLY','assembly',-54.0,36.35),
 ('B63','b63',-37.25,44.25),
 ('NORYANGJIN','noryangjin',-28.5,59.75),
 ('GANGNAM','gangnamstn',46.5,75.3),
 ('BONGEUNSA','bongeunsa',75.0,52.05),
 ('COEX','coex',75.0,56.9),
 ('LOTTE','lotte',111.75,58.65)
) AS t(code,landmark_id,x,z)
WHERE c.code=t.code;

-- NPC: frontend world.canWalk(반경 0.5)로 확인한 자리
UPDATE npc_definitions n
SET position=jsonb_build_object('x',t.x,'y',0,'z',t.z)
FROM (VALUES
 ('SEOUL_GUIDE',-4.35,-2.4),     -- 광화문광장 옆 (광화문과 같이 옮김)
 ('FRUIT_GUIDE',53.65,-15.65),   -- 경동시장 앞 (경동시장과 같이 옮김)
 ('HANGANG_GUIDE',-46.6,37.35)   -- 여의도 서울섬 은행 뒤 한강공원
) AS t(code,x,z)
WHERE n.code=t.code;

-- 경동시장 과일: 시장과 같이 (+18.75, -6.75). FRUIT_01 은 옆 가로등을 피해 0.75 남쪽으로
UPDATE collectible_spawns AS s
SET position = jsonb_build_object('x', p.x, 'y', 0, 'z', p.z)
FROM (VALUES
 ('FRUIT_01',50.75,-17.75), ('FRUIT_02',48.75,-18.75), ('FRUIT_03',50.75,-20.75),
 ('FRUIT_04',52.75,-22.75), ('FRUIT_05',54.75,-24.75), ('FRUIT_06',58.75,-24.75),
 ('FRUIT_07',60.75,-22.75), ('FRUIT_08',60.75,-20.75), ('FRUIT_09',60.75,-18.75), ('FRUIT_10',58.75,-16.75)
) AS p(code,x,z)
WHERE s.spawn_code = p.code;

-- 저장해 둔 섬 위치 (이어하기 자리 · 집에서 나올 자리). 못 걷는 자리가 되면 frontend 가 가까운 곳/광장으로 옮김
UPDATE players
SET last_position = last_position
  || jsonb_build_object('x', (last_position->>'x')::numeric * 1.5, 'z', (last_position->>'z')::numeric * 1.5)
WHERE jsonb_typeof(last_position->'x') = 'number' AND jsonb_typeof(last_position->'z') = 'number';

UPDATE player_space_presence
SET return_position = return_position
  || jsonb_build_object('x', (return_position->>'x')::numeric * 1.5, 'z', (return_position->>'z')::numeric * 1.5)
WHERE jsonb_typeof(return_position->'x') = 'number' AND jsonb_typeof(return_position->'z') = 'number';

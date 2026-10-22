-- 랜드마크 실제 위치·크기 (frontend src/data/landmarkSites.js): 랜드마크를 실제 경위도 자리로 옮기고 건물형 1.5배로 키움
--  서버에 좌표로 저장된 이야기 퀘스트 목표 · NPC · 경동시장 과일만 새 자리로. 기존 UUID와 진행·보상 기록은 그대로 둔다.
--  모두 code 로 찾아 바꾸는 UPDATE 라 없는 code 는 아무 행도 안 바꾸고 넘어간다 (새 행을 만들지 않음).
--  저장해 둔 섬 위치(players.last_position · player_space_presence.return_position)는 그대로 — 못 걷는 자리가 되면 frontend 가 가까운 곳/광장으로 옮김.
--  협동 공사 현장 좌표는 DB 가 아니라 application.yml app.coop.sites 'gwanghwa-site' (-9, 4) 에서 같이 바꿈.

-- 이야기 퀘스트 목표: 건물 입구 = 옮긴 랜드마크 중심 + door (frontend tests/landmarkQuestTargets.test.js 가 확인)
--  ONCE 퀘스트에서 복사된 데일리·반복 체크포인트(V26·V27)도 code 가 같아서 함께 바뀐다 (16 code · 41행).
UPDATE quest_checkpoints c
SET position=jsonb_build_object('x',t.x,'y',0,'z',t.z)
FROM (VALUES
 ('GYEONGBOK','gyeongbok',1,-11.5),
 ('GWANGHWAMUN','gwanghwamun',0.5,-0.7),
 ('SUNGNYEMUN','sungnyemun',-0.5,5.4),
 ('HEUNGINJIMUN','heunginjimun',27,-11.4),
 ('DDP','ddp',30,-8.5),
 ('MYEONGDONG','myeongdong',13.2,-5.5),
 ('NAMSAN','namsan',4,12),
 ('ITAEWON','itaewon',18,26.7),
 ('BUGAK_NIGHT','bugak',5.5,-42.7),
 ('ASSEMBLY','assembly',-46.6,62.9),
 ('B63','b63',-37.2,71.5),
 ('NORYANGJIN','noryangjin',-42,88),
 ('GANGNAM','gangnamstn',46.5,100.2),
 ('BONGEUNSA','bongeunsa',67.5,80.2),
 ('COEX','coex',77.5,74.8),
 ('LOTTE','lotte',118.5,80.2)
) AS t(code,landmark_id,x,z)
WHERE c.code=t.code;

-- NPC: frontend 와 같은 자리 (storyQuest.js STORY_NPCS · quest.js 청과상) · 실제 게임 걷기 판정(반경 0.6)·차도 경계 0.6칸+로 확인
UPDATE npc_definitions n
SET position=jsonb_build_object('x',t.x,'y',0,'z',t.z)
FROM (VALUES
 ('SEOUL_GUIDE',-8.2,-0.15),     -- 광화문광장 서쪽 (커진 광장 옆 차도를 비킴)
 ('FRUIT_GUIDE',59,-11.95),      -- 경동시장 출입구 동쪽 풀밭
 ('HANGANG_GUIDE',-56.65,70.7)   -- 여의도 서울섬 은행 옆 한강공원
) AS t(code,x,z)
WHERE n.code=t.code;

-- 경동시장 과일: 커진 시장 부지 둘레 0.8~3칸 띠에 고르게 10개 · 걷기 판정·차도 경계 0.6칸+·서로 1.5칸+ (실제 게임에서 고름)
UPDATE collectible_spawns AS s
SET position = jsonb_build_object('x', p.x, 'y', 0, 'z', p.z)
FROM (VALUES
 ('FRUIT_01',50,-21), ('FRUIT_02',51.75,-25), ('FRUIT_03',60.25,-25),
 ('FRUIT_04',61.75,-24.75), ('FRUIT_05',64,-20.5), ('FRUIT_06',63.75,-16.5),
 ('FRUIT_07',57.5,-15), ('FRUIT_08',56,-13.75), ('FRUIT_09',53,-15), ('FRUIT_10',50,-17)
) AS p(code,x,z)
WHERE s.spawn_code = p.code;

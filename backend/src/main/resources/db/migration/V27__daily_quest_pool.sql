INSERT INTO content_versions(id,version,status,published_at)
VALUES ('00000000-0000-0000-0000-000000000027','daily-quest-pool-v1','PUBLISHED',now());

INSERT INTO quest_definitions(code,title,npc_id,repeat_type,objective_config,reward_coins,content_version_id,status,description,dialog,sort_order)
SELECT seed.code,seed.title,source.npc_id,'DAILY','{"type":"VISIT"}'::jsonb,seed.reward,
 '00000000-0000-0000-0000-000000000027','ACTIVE',seed.description,
 jsonb_build_object('offer',jsonb_build_array(seed.description),'progress',jsonb_build_array('남은 목표는 수첩과 지도에서 확인해 줘!'),'complete',jsonb_build_array('오늘도 서울섬을 둘러봐 줘서 고마워!')),seed.sort_order
FROM (VALUES
 ('DAILY_GATES','서울 성문 나들이','SEOUL_FIRST_2',90,'숭례문과 흥인지문 안내판을 방문해 주세요.',140),
 ('DAILY_DDP','DDP 디자인 산책','SEOUL_FIRST_2',60,'DDP 안내판을 방문해 오늘의 디자인 영감을 찾아보세요.',150),
 ('DAILY_NAMSAN','남산 오르는 날','SEOUL_FIRST_3',90,'명동과 N서울타워 안내판을 방문해 주세요.',160),
 ('DAILY_ITAEWON','이태원 안부 전하기','SEOUL_FIRST_3',70,'이태원 안내판을 찾아가 동네 소식을 확인해 주세요.',170),
 ('DAILY_ASSEMBLY','국회의사당 둘러보기','HANGANG_1',60,'국회의사당 안내판까지 산책해 주세요.',180),
 ('DAILY_NORYANGJIN','노량진 시장 나들이','HANGANG_1',70,'노량진수산시장 안내판을 방문해 주세요.',190),
 ('DAILY_GANGNAM','강남 거리 산책','HANGANG_2',80,'강남역과 코엑스 안내판을 방문해 주세요.',200),
 ('DAILY_BONGEUNSA','봉은사의 여유','HANGANG_2',70,'봉은사와 코엑스 안내판을 방문해 주세요.',210),
 ('DAILY_LOTTE','서울의 높은 건물','HANGANG_2',90,'롯데월드타워 안내판을 방문해 주세요.',220),
 ('DAILY_NIGHT_VIEW','팔각정 야경 산책','SEOUL_FIRST_4',100,'섬 시각 저녁 8시~새벽 5시에 팔각정 야경을 확인해 주세요.',230)
) AS seed(code,title,source_code,reward,description,sort_order)
JOIN quest_definitions source ON source.code=seed.source_code;

INSERT INTO quest_checkpoints(quest_definition_id,code,label,position,radius,night_only,sort_order)
SELECT target.id,cp.code,cp.label,cp.position,cp.radius,cp.night_only,cp.sort_order
FROM (VALUES
 ('DAILY_GATES','SUNGNYEMUN'),('DAILY_GATES','HEUNGINJIMUN'),('DAILY_DDP','DDP'),
 ('DAILY_NAMSAN','MYEONGDONG'),('DAILY_NAMSAN','NAMSAN'),('DAILY_ITAEWON','ITAEWON'),
 ('DAILY_ASSEMBLY','ASSEMBLY'),('DAILY_NORYANGJIN','NORYANGJIN'),
 ('DAILY_GANGNAM','GANGNAM'),('DAILY_GANGNAM','COEX'),
 ('DAILY_BONGEUNSA','BONGEUNSA'),('DAILY_BONGEUNSA','COEX'),('DAILY_LOTTE','LOTTE'),('DAILY_NIGHT_VIEW','BUGAK_NIGHT')
) AS seed(target_code,checkpoint_code)
JOIN quest_definitions target ON target.code=seed.target_code
JOIN quest_checkpoints cp ON cp.code=seed.checkpoint_code
JOIN quest_definitions source ON source.id=cp.quest_definition_id AND source.repeat_type='ONCE';

UPDATE quest_definitions q SET objective_config=q.objective_config || jsonb_build_object('targetCount',
 (SELECT count(*) FROM quest_checkpoints cp WHERE cp.quest_definition_id=q.id))
WHERE q.content_version_id='00000000-0000-0000-0000-000000000027';

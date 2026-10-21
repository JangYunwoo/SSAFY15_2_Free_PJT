ALTER TABLE quest_definitions DROP CONSTRAINT ck_quest_repeat_type;
ALTER TABLE quest_definitions ADD CONSTRAINT ck_quest_repeat_type CHECK (repeat_type IN ('ONCE','DAILY','UNLIMITED'));
CREATE INDEX ix_quest_runs_period ON quest_runs(player_id,quest_definition_id,accepted_at);

INSERT INTO content_versions(id,version,status,published_at)
VALUES ('00000000-0000-0000-0000-000000000026','routine-quests-v1','PUBLISHED',now());

INSERT INTO quest_definitions(code,title,npc_id,repeat_type,objective_config,reward_coins,content_version_id,status,description,dialog,sort_order)
SELECT seed.code,seed.title,source.npc_id,seed.repeat_type,seed.config::jsonb,seed.reward,
       '00000000-0000-0000-0000-000000000026','ACTIVE',seed.description,
       jsonb_build_object('offer',jsonb_build_array(seed.description),'progress',jsonb_build_array('수첩에서 남은 장소를 확인해 줘!'),'complete',jsonb_build_array('잘 다녀왔구나! 고마워.')),seed.sort_order
FROM (VALUES
 ('DAILY_SEOUL_WALK','서울 아침 산책','SEOUL_FIRST_1','DAILY','{"type":"VISIT"}',80,'광화문과 경복궁 안내판을 방문해 주세요. 매일 오전 5시에 초기화돼요.',100),
 ('DAILY_HANGANG_WALK','한강 둘러보기','HANGANG_1','DAILY','{"type":"VISIT"}',100,'국회의사당·63빌딩·노량진 안내판을 둘러봐 주세요. 하루 한 번 보상받아요.',110),
 ('REPEAT_GATE_PATROL','성문 순찰','SEOUL_FIRST_2','UNLIMITED','{"type":"VISIT","dailyLimit":5,"cooldownSeconds":120}',30,'숭례문·흥인지문·DDP 안내판을 순찰해 주세요. 하루 5회, 완료 후 2분 간격이에요.',120),
 ('REPEAT_RIVER_DELIVERY','한강 안부 배달','HANGANG_1','UNLIMITED','{"type":"VISIT","dailyLimit":5,"cooldownSeconds":120}',30,'한강 명소 세 곳의 안내판을 확인하고 안부를 전해 주세요. 하루 5회, 완료 후 2분 간격이에요.',130)
) AS seed(code,title,source_code,repeat_type,config,reward,description,sort_order)
JOIN quest_definitions source ON source.code=seed.source_code;

INSERT INTO quest_checkpoints(quest_definition_id,code,label,position,radius,night_only,sort_order)
SELECT target.id,cp.code,cp.label,cp.position,cp.radius,false,cp.sort_order
FROM (VALUES
 ('DAILY_SEOUL_WALK','SEOUL_FIRST_1'),('DAILY_HANGANG_WALK','HANGANG_1'),
 ('REPEAT_GATE_PATROL','SEOUL_FIRST_2'),('REPEAT_RIVER_DELIVERY','HANGANG_1')
) AS seed(target_code,source_code)
JOIN quest_definitions target ON target.code=seed.target_code
JOIN quest_definitions source ON source.code=seed.source_code
JOIN quest_checkpoints cp ON cp.quest_definition_id=source.id;

UPDATE quest_definitions q SET objective_config=q.objective_config || jsonb_build_object('targetCount',
 (SELECT count(*) FROM quest_checkpoints cp WHERE cp.quest_definition_id=q.id))
WHERE q.content_version_id='00000000-0000-0000-0000-000000000026';

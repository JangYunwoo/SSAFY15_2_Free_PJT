-- 12/12 퀘스트 체인: 명소 방문(VISIT) 목표, 선행 퀘스트 잠금, NPC 대사를 데이터로 둔다.
-- 기존 과일 퀘스트(FRUIT_DELIVERY_001)의 UUID·진행·보상 기록은 그대로 유지한다.
BEGIN;

ALTER TABLE quest_definitions
    ADD COLUMN description VARCHAR(300),
    ADD COLUMN chain_code VARCHAR(40),
    ADD COLUMN chain_step INTEGER CHECK (chain_step IS NULL OR chain_step > 0),
    ADD COLUMN prerequisite_quest_id UUID REFERENCES quest_definitions,
    ADD COLUMN dialog JSONB NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0,
    ADD CONSTRAINT ck_quest_repeat_type CHECK (repeat_type IN ('ONCE','UNLIMITED')),
    ADD CONSTRAINT ck_quest_not_self_prerequisite CHECK (prerequisite_quest_id IS NULL OR prerequisite_quest_id <> id),
    ADD CONSTRAINT uq_quest_chain_step UNIQUE (chain_code, chain_step);

-- VISIT 목표의 도착 지점. position 은 월드 좌표(명소 안내판 앞), radius 는 서버가 허용하는 거리.
CREATE TABLE quest_checkpoints (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    quest_definition_id UUID NOT NULL REFERENCES quest_definitions,
    code VARCHAR(40) NOT NULL,
    label VARCHAR(100) NOT NULL,
    position JSONB NOT NULL,
    radius NUMERIC(5,2) NOT NULL CHECK (radius > 0 AND radius <= 10),
    night_only BOOLEAN NOT NULL DEFAULT false,
    sort_order INTEGER NOT NULL,
    UNIQUE (quest_definition_id, code),
    UNIQUE (quest_definition_id, sort_order)
);

-- 실행마다 지점을 한 번만 기록한다 (중복 도착 → 진행도 중복 증가 차단).
CREATE TABLE quest_run_checkpoints (
    quest_run_id UUID NOT NULL REFERENCES quest_runs,
    checkpoint_id UUID NOT NULL REFERENCES quest_checkpoints,
    reached_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (quest_run_id, checkpoint_id)
);

UPDATE quest_definitions SET
    description = '경동시장 둘레 풀밭에서 과일 10개를 주워 청과상 보리에게 가져다주기',
    dialog = '{}'::jsonb, sort_order = 0
WHERE code = 'FRUIT_DELIVERY_001';

INSERT INTO content_versions(id, version, status, published_at)
VALUES ('00000000-0000-0000-0000-000000000016','beta-quests-v1','PUBLISHED',now());

INSERT INTO npc_definitions(id, code, name, position, content_version_id) VALUES
 ('16000000-0000-0000-0000-000000000001','SEOUL_GUIDE','해치 안내원','{"x":-4.6,"y":0,"z":-0.4}','00000000-0000-0000-0000-000000000016'),
 ('16000000-0000-0000-0000-000000000002','HANGANG_GUIDE','한강 지킴이 물결','{"x":-31.0,"y":0,"z":28.5}','00000000-0000-0000-0000-000000000016');

INSERT INTO quest_definitions(id, code, title, npc_id, repeat_type, objective_config, reward_coins, content_version_id, status,
    description, chain_code, chain_step, prerequisite_quest_id, dialog, sort_order) VALUES
 ('16000000-0000-0000-0000-000000000101','SEOUL_FIRST_1','광화문 첫 산책','16000000-0000-0000-0000-000000000001','ONCE',
  '{"type":"VISIT"}',30,'00000000-0000-0000-0000-000000000016','ACTIVE',
  '경복궁과 광화문광장 안내판을 찾아가 읽어 보기','SEOUL_FIRST',1,NULL,
  '{"offer":["서울섬에 처음 왔구나! 나는 광화문을 지키는 해치야.","먼저 바로 뒤 경복궁 안내판과\n광화문광장 안내판을 둘러보고 와 줄래?"],
    "progress":["안내판 앞에 서면 수첩에 도장이 찍혀.\nQ를 누르면 남은 곳을 볼 수 있어!"],
    "complete":["잘 다녀왔네! 이제 서울섬 걷는 법은 다 익혔어.","다음엔 성문들을 찾아가 보자. 다시 말 걸어 줘!"]}',10),
 ('16000000-0000-0000-0000-000000000102','SEOUL_FIRST_2','한양도성 대문 찾기','16000000-0000-0000-0000-000000000001','ONCE',
  '{"type":"VISIT"}',60,'00000000-0000-0000-0000-000000000016','ACTIVE',
  '남쪽 숭례문, 동쪽 흥인지문, 그 옆 DDP 안내판 찾아가기','SEOUL_FIRST',2,'16000000-0000-0000-0000-000000000101',
  '{"offer":["옛 서울은 성곽으로 둘러싸여 있었어.","남대문 숭례문, 동대문 흥인지문, 그리고 바로 옆 DDP까지!\n지도(M)를 보면서 찾아가 봐."],
    "progress":["숭례문은 남쪽, 흥인지문은 동쪽이야.\n멀면 택시(T)를 불러도 돼!"],
    "complete":["성문을 다 찾았구나! 흥인지문 북쪽 경동시장의 보리도\n과일 심부름꾼을 찾고 있대."]}',20),
 ('16000000-0000-0000-0000-000000000103','SEOUL_FIRST_3','남산 가는 길','16000000-0000-0000-0000-000000000001','ONCE',
  '{"type":"VISIT"}',80,'00000000-0000-0000-0000-000000000016','ACTIVE',
  '명동을 지나 N서울타워, 이태원 안내판까지 걸어 보기','SEOUL_FIRST',3,'16000000-0000-0000-0000-000000000102',
  '{"offer":["이번엔 남쪽으로! 명동 거리를 지나 남산 N서울타워,","그리고 이태원까지 다녀와 줘."],
    "progress":["명동 → N서울타워 → 이태원 순서로 가면 편해."],
    "complete":["남산까지 다녀왔구나! 마지막으로 보여 주고 싶은 게 있어."]}',30),
 ('16000000-0000-0000-0000-000000000104','SEOUL_FIRST_4','팔각정 야경','16000000-0000-0000-0000-000000000001','ONCE',
  '{"type":"VISIT"}',100,'00000000-0000-0000-0000-000000000016','ACTIVE',
  '해가 진 뒤 북악스카이웨이 팔각정에서 서울섬 야경 보기','SEOUL_FIRST',4,'16000000-0000-0000-0000-000000000103',
  '{"offer":["경복궁 동쪽 북악스카이웨이 팔각정 알지?","해가 진 뒤(저녁 8시~새벽 5시)에 거기 서 보면\n섬 전체가 반짝반짝해!"],
    "progress":["팔각정 야경은 밤에만 기록돼.\n오른쪽 위 시계가 저녁 8시를 넘기면 가 봐!"],
    "complete":["야경 정말 예쁘지? 이제 너도 서울섬 안내원이야!","한강 쪽의 물결도 너를 기다리고 있을 거야."]}',40),
 ('16000000-0000-0000-0000-000000000201','HANGANG_1','여의도 한 바퀴','16000000-0000-0000-0000-000000000002','ONCE',
  '{"type":"VISIT"}',80,'00000000-0000-0000-0000-000000000016','ACTIVE',
  '국회의사당, 63빌딩, 노량진수산시장 안내판 찾아가기','HANGANG',1,'16000000-0000-0000-0000-000000000101',
  '{"offer":["안녕! 한강을 지키는 물결이야.","여의도의 국회의사당과 63빌딩,\n강 건너 노량진수산시장까지 둘러봐 줄래?"],
    "progress":["노량진은 63빌딩 남쪽 강가에 있어.\n수산시장 앞 부두에선 낚시도 할 수 있어!"],
    "complete":["여의도 한 바퀴 완료! 강남 쪽도 궁금하지 않아?"]}',50),
 ('16000000-0000-0000-0000-000000000202','HANGANG_2','강남 나들이','16000000-0000-0000-0000-000000000002','ONCE',
  '{"type":"VISIT"}',150,'00000000-0000-0000-0000-000000000016','ACTIVE',
  '강남역, 봉은사, 코엑스, 롯데월드타워 안내판 찾아가기','HANGANG',2,'16000000-0000-0000-0000-000000000201',
  '{"offer":["한강 남쪽 강남으로 가 보자!","강남역, 봉은사, 코엑스, 그리고 제일 높은 롯데월드타워까지.\n좀 멀어서 차나 택시를 타는 게 좋아."],
    "progress":["봉은사와 코엑스는 바로 붙어 있어.\n롯데월드타워는 더 동쪽이야."],
    "complete":["강남까지 정복! 서울섬 구석구석 다 아는구나.","다음 소식도 기대해 줘!"]}',60);

-- 좌표는 frontend landmarks.js 안내판 상호작용 지점(안내판 앞 0.6)과 같다.
INSERT INTO quest_checkpoints(quest_definition_id, code, label, position, radius, night_only, sort_order) VALUES
 ('16000000-0000-0000-0000-000000000101','GYEONGBOK','경복궁 안내판','{"x":2.9,"y":0,"z":-5.5}',3,false,1),
 ('16000000-0000-0000-0000-000000000101','GWANGHWAMUN','광화문광장 안내판','{"x":2.2,"y":0,"z":-3.0}',3,false,2),
 ('16000000-0000-0000-0000-000000000102','SUNGNYEMUN','숭례문 안내판','{"x":-0.6,"y":0,"z":7.9}',3,false,1),
 ('16000000-0000-0000-0000-000000000102','HEUNGINJIMUN','흥인지문 안내판','{"x":22.6,"y":0,"z":-3.5}',3,false,2),
 ('16000000-0000-0000-0000-000000000102','DDP','DDP 안내판','{"x":17.9,"y":0,"z":3.0}',3,false,3),
 ('16000000-0000-0000-0000-000000000103','MYEONGDONG','명동 안내판','{"x":10.3,"y":0,"z":4.8}',3,false,1),
 ('16000000-0000-0000-0000-000000000103','NAMSAN','N서울타워 안내판','{"x":5.2,"y":0,"z":14.2}',3,false,2),
 ('16000000-0000-0000-0000-000000000103','ITAEWON','이태원 안내판','{"x":13.9,"y":0,"z":22.5}',3,false,3),
 ('16000000-0000-0000-0000-000000000104','BUGAK_NIGHT','팔각정 야경','{"x":9.0,"y":0,"z":-12.7}',4,true,1),
 ('16000000-0000-0000-0000-000000000201','ASSEMBLY','국회의사당 안내판','{"x":-34.2,"y":0,"z":25.5}',3,false,1),
 ('16000000-0000-0000-0000-000000000201','B63','63빌딩 안내판','{"x":-25.5,"y":0,"z":31.3}',3,false,2),
 ('16000000-0000-0000-0000-000000000201','NORYANGJIN','노량진수산시장 안내판','{"x":-16.4,"y":0,"z":40.7}',3,false,3),
 ('16000000-0000-0000-0000-000000000202','GANGNAM','강남역 안내판','{"x":29.7,"y":0,"z":50.9}',3,false,1),
 ('16000000-0000-0000-0000-000000000202','BONGEUNSA','봉은사 안내판','{"x":48.4,"y":0,"z":35.4}',3,false,2),
 ('16000000-0000-0000-0000-000000000202','COEX','코엑스 안내판','{"x":47.5,"y":0,"z":38.4}',3,false,3),
 ('16000000-0000-0000-0000-000000000202','LOTTE','롯데월드타워 안내판','{"x":77.0,"y":0,"z":40.1}',3,false,4);

UPDATE quest_definitions q
SET objective_config = jsonb_build_object('type','VISIT','targetCount',(SELECT count(*) FROM quest_checkpoints c WHERE c.quest_definition_id = q.id))
WHERE q.objective_config->>'type' = 'VISIT';

COMMIT;

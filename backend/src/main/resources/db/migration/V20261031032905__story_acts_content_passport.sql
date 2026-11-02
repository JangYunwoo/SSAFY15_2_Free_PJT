-- story_acts_content_passport
-- 2번작업 3단계: 메인 스토리를 프롤로그 · 1막~5막 · 피날레로 묶고, 3막 '서울 시민'의 콘텐츠 여권을 만든다.
--  * 1~6장 진행(main_story_progress)은 그대로 쓴다. 장 → 막 대응은 MainStoryCampaign(코드)이 정한다.
--  * 6장까지 끝낸 뒤의 장기 본편(3막 여권 → 4막 사업 → 5막 부자 → 피날레)은 main_story_campaign 에 남긴다.
--  * 기존 6장 완료자는 완료 기록을 지우지 않고 '에필로그 도전'(epilogue_challenge)으로 3막부터 이어 간다.
--  * 여권 칸은 서버 원장(증빙 id)으로만 채운다. 보상은 없으므로 소급 인정해도 중복 지급이 생기지 않는다.

CREATE TABLE main_story_campaign (
    player_id          UUID        PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    act                VARCHAR(16) NOT NULL DEFAULT 'ACT3',
    epilogue_challenge BOOLEAN     NOT NULL DEFAULT false,
    started_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    act_started_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_main_story_campaign_act CHECK (act IN ('ACT3', 'ACT4', 'ACT5', 'FINALE', 'FREE_PLAY'))
);

-- 기존 6장 완료자: 에필로그 도전으로 3막(콘텐츠 여권)부터
INSERT INTO main_story_campaign(player_id, act, epilogue_challenge, started_at, act_started_at)
SELECT player_id, 'ACT3', true, COALESCE(completed_at, now()), COALESCE(completed_at, now())
  FROM main_story_progress
 WHERE status = 'COMPLETED'
ON CONFLICT (player_id) DO NOTHING;

CREATE TABLE content_passport_items (
    code            VARCHAR(40)  PRIMARY KEY,
    area            VARCHAR(16)  NOT NULL,
    title           VARCHAR(60)  NOT NULL,
    objective       VARCHAR(200) NOT NULL,
    evidence_source VARCHAR(80)  NOT NULL,
    required        BOOLEAN      NOT NULL DEFAULT true,
    sort_order      SMALLINT     NOT NULL,
    CONSTRAINT ck_content_passport_area CHECK (area IN
        ('MOVE', 'LIFE', 'MINIGAME', 'DRIVE', 'SOCIAL', 'COMBAT', 'COOP', 'CASINO', 'ECONOMY', 'EXPLORE'))
);

INSERT INTO content_passport_items(code, area, title, objective, evidence_source, sort_order) VALUES
 ('MOVE_SUBWAY',        'MOVE',     '지하철 타기',            '2호선을 타고 다른 역에서 내리기',                       'main_story_step_completions:SUBWAY_RIDE', 10),
 ('MOVE_TAXI',          'MOVE',     '택시 타기',              '택시 앱으로 택시를 불러 목적지까지 가기',               'coin_transactions:TAXI_FARE', 20),
 ('LIFE_DELIVERY',      'LIFE',     '배달 완료',              '배달 의뢰를 끝내고 급여 받기',                          'coin_transactions:QUEST_REWARD', 30),
 ('LIFE_FISH_SALE',     'LIFE',     '물고기 팔기',            '잡은 물고기를 노량진 수산시장에 팔기',                  'coin_transactions:FISH_SALE', 40),
 ('LIFE_FARM_SALE',     'LIFE',     '작물 팔기',              '직접 키운 작물을 농부의마켓에 팔기',                    'coin_transactions:FARM_CROP_SELL', 50),
 ('MINIGAME_THREE',     'MINIGAME', 'C급 미니게임 3종',       '서로 다른 C급 미니게임 세 가지를 끝까지 하기',          'minigame_runs:ACCEPTED', 60),
 ('DRIVE_KART',         'DRIVE',    '카트 완주',              '카트 레이스를 한 번 완주하기',                          'kart_races|kart_room_results:NOT_DNF', 70),
 ('DRIVE_RACE',         'DRIVE',    '레이싱 완주',            '레이싱 센터 레이스를 한 번 완주하기',                   'racing_results:NOT_DNF', 80),
 ('DRIVE_F1',           'DRIVE',    'F1 체험',                'F1 트랙에서 검증된 랩을 한 번 기록하기',               'f1_race_laps:VERIFIED', 90),
 ('SOCIAL_MATCH',       'SOCIAL',   '오리배 · 축구 한 판',    '오리배나 축구 경기를 끝까지 마치기',                    'duckboat_room_results|soccer_match_results', 100),
 ('COMBAT_SURVIVAL',    'COMBAT',   '서바이벌 한 판',         '서바이벌을 잠수 없이 끝까지 하기',                      'survival_run_players:ELIGIBLE', 110),
 ('COMBAT_BATTLE',      'COMBAT',   '배틀로얄 한 판',         '배틀로얄 경기를 끝까지 마치기',                         'battle_results+battle_matches:FINISHED', 120),
 ('COOP_ONE',           'COOP',     '협동 한 판',             '협동 건설이나 협동 서바이벌을 한 번 완료하기',          'business_operations:COOP_REWARD|survival_runs:coop', 130),
 ('CASINO_TRY',         'CASINO',   '카지노 체험',            '슬롯 · 블랙잭 · 룰렛 중 한 판 해 보기 (승패 무관)',     'casino_spins|casino_*_round_players', 140),
 ('ECONOMY_MARKET',     'ECONOMY',  '장터 판매',              '장터에 물건을 올려 다른 주민에게 팔기',                 'coin_transactions:MARKET_SELL', 150),
 ('ECONOMY_PROPERTY',   'ECONOMY',  '부동산 수입 받기',       '내 부동산의 수익을 한 번 수령하기',                    'coin_transactions:PROPERTY_INCOME', 160),
 ('EXPLORE_LANDMARKS',  'EXPLORE',  '서울섬 명소 10곳',       '지도에 나오는 명소를 10곳 이상 직접 발견하기',          'player_place_discoveries', 170);

CREATE TABLE player_passport_entries (
    player_id     UUID         NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    item_code     VARCHAR(40)  NOT NULL REFERENCES content_passport_items(code),
    evidence_type VARCHAR(40)  NOT NULL,
    evidence_id   VARCHAR(80)  NOT NULL,
    completed_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, item_code)
);

-- 3장 '첫 차 그리기 · 장착'은 필수에서 뺐다 (그림 자동차는 선택 콘텐츠). 그 단계에 머문 진행자는 면허 시험으로.
-- StoryProgressionService.reconcile 도 같은 이전을 하므로 배포 순서와 무관하다. 완료 기록 · 보상은 그대로.
UPDATE main_story_progress
   SET current_step = 'GET_DRIVING_LICENSE', consecutive_failures = 0, assist_level = 0, updated_at = now()
 WHERE current_chapter = 3 AND current_step IN ('CREATE_FIRST_VEHICLE', 'EQUIP_FIRST_VEHICLE');

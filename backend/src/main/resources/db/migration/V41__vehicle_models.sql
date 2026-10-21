-- ============================================================================
-- V41 차종 · 등급 · 성능 모델 (docs/designs/vehicle-class-and-performance-spec.md 2판 §1·§3·§7·§9)
--
--  차종(body class) = 성능 성격, 등급(grade) = 완성도, 모델 = (차종, 등급, 튜닝) 한 묶음.
--  플레이어는 모델을 계정 단위로 산다(보관 칸을 쓰지 않음). 겉모습(그린 탈것 · GLB · 꾸미기)과 무관하다.
--
--  스펙과 다른 점: 차종 기본 성능을 vehicle_templates 새 행(아이템 정의 · GLB 한도에 묶임) 대신
--  vehicle_body_classes.base_physics 에 둔다. OPEN 값은 seoul-car v1(V7) 과 같다.
--  내구도(durability)는 요구사항으로 더한 차종 고정 값이다(등급 보너스 없음, OPEN 100 = 기존 주행 그대로).
--  기존 마이그레이션은 수정하지 않는다. 모두 추가 변경이라 기존 차량 · API 는 그대로 동작한다.
-- ============================================================================

CREATE TABLE vehicle_body_classes (
    code          VARCHAR(10)  PRIMARY KEY,
    display_name  VARCHAR(20)  NOT NULL,
    role          VARCHAR(60)  NOT NULL,
    base_physics  JSONB        NOT NULL,
    bonus_order   JSONB        NOT NULL,
    locked_stat   VARCHAR(10)  NOT NULL,
    sort_order    INTEGER      NOT NULL,
    CONSTRAINT ck_vehicle_body_class_code CHECK (code IN ('OPEN', 'KEI', 'SEDAN', 'SUV', 'SPORTS')),
    CONSTRAINT ck_vehicle_body_class_locked CHECK (locked_stat IN ('speed', 'accel', 'brake', 'steer'))
);

CREATE TABLE vehicle_grades (
    code             VARCHAR(10)  PRIMARY KEY,
    display_name     VARCHAR(20)  NOT NULL,
    price            BIGINT       NOT NULL,
    bonus_budget     JSONB        NOT NULL,
    appearance_tier  SMALLINT     NOT NULL,
    color            CHAR(7)      NOT NULL,
    sort_order       INTEGER      NOT NULL,
    CONSTRAINT ck_vehicle_grade_code CHECK (code IN ('COMMON', 'PREMIUM', 'RARE', 'ELITE')),
    CONSTRAINT ck_vehicle_grade_price CHECK (price > 0),
    CONSTRAINT ck_vehicle_grade_tier CHECK (appearance_tier BETWEEN 1 AND 4),
    CONSTRAINT ck_vehicle_grade_color CHECK (color ~ '^#[0-9a-f]{6}$')
);

-- (body_class, grade_code) 유일 제약을 두지 않는다: 같은 차종 · 등급의 새 모델을 더할 수 있다(스펙 §1.1)
CREATE TABLE vehicle_models (
    model_code         VARCHAR(40)  PRIMARY KEY,
    body_class         VARCHAR(10)  NOT NULL REFERENCES vehicle_body_classes (code),
    grade_code         VARCHAR(10)  NOT NULL REFERENCES vehicle_grades (code),
    display_name       VARCHAR(40)  NOT NULL,
    tuning_config      JSONB        NOT NULL DEFAULT '{}'::jsonb,
    appearance_config  JSONB        NOT NULL DEFAULT '{}'::jsonb,
    starter            BOOLEAN      NOT NULL DEFAULT FALSE,
    status             VARCHAR(10)  NOT NULL DEFAULT 'ACTIVE',
    sort_order         INTEGER      NOT NULL,
    created_at         TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT ck_vehicle_model_code CHECK (model_code ~ '^[a-z0-9-]{3,40}$'),
    CONSTRAINT ck_vehicle_model_status CHECK (status IN ('ACTIVE', 'HIDDEN', 'RETIRED'))
);
-- 기본 모델(무료 · 항상 보유)은 하나뿐
CREATE UNIQUE INDEX uq_vehicle_model_starter ON vehicle_models (starter) WHERE starter;

-- 계정 단위 소유. starter(open-common)는 행 없이 항상 보유
CREATE TABLE player_vehicle_models (
    player_id              UUID         NOT NULL REFERENCES players (id),
    model_code             VARCHAR(40)  NOT NULL REFERENCES vehicle_models (model_code),
    price_paid             BIGINT       NOT NULL,
    business_operation_id  UUID         NOT NULL UNIQUE REFERENCES business_operations (id),
    purchased_at           TIMESTAMPTZ  NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, model_code),
    CONSTRAINT ck_player_vehicle_model_price CHECK (price_paid > 0)
);

-- 기존 차량의 성능 모델. NULL = open-common (기존 차량은 전부 NULL 로 시작 · 데이터 보존)
ALTER TABLE vehicle_instances ADD COLUMN model_code VARCHAR(40) REFERENCES vehicle_models (model_code);

ALTER TABLE coin_transactions DROP CONSTRAINT ck_coin_transaction_reason;
ALTER TABLE coin_transactions ADD CONSTRAINT ck_coin_transaction_reason CHECK (reason_type IN (
    'QUEST_REWARD', 'GAME_REWARD', 'SHOP_PURCHASE', 'VEHICLE_SAVE', 'TAXI_FARE',
    'PROPERTY_BUY', 'PROPERTY_SELL', 'MARKET_BUY', 'MARKET_SELL', 'CREATOR_ROYALTY',
    'REFUND', 'ADMIN_ADJUSTMENT', 'MIGRATION_OPENING_BALANCE', 'VEHICLE_GENERATION',
    'LOTTERY_TICKET', 'LOTTERY_PRIZE', 'LOAN_DISBURSE', 'LOAN_REPAY', 'PROPERTY_INCOME',
    'CASINO_BET', 'CASINO_PRIZE', 'VEHICLE_MODEL_PURCHASE'));

-- ---------- 시드 (스펙 §3.1 기본 physics · §3.2 보너스 순서 · §1.1 등급 · §3.3 튜닝 · §5.4 외형) ----------
INSERT INTO vehicle_body_classes (code, display_name, role, base_physics, bonus_order, locked_stat, sort_order) VALUES
 ('OPEN',   '오픈카',   '기본 차 · 고르게 무난해요',
  '{"maxSpeed":11,"boostSpeed":16,"accel":1.2,"brake":20,"reverse":4,"steer":1.9,"coast":0.6,"offroad":0.5,"plaza":1.0,"durability":100}',
  '["speed","accel","steer"]', 'brake', 1),
 ('KEI',    '경차',     '좁은 길 · 쉬운 조향',
  '{"maxSpeed":10.5,"boostSpeed":15,"accel":1.5,"brake":22,"reverse":4.5,"steer":2.4,"coast":0.7,"offroad":0.55,"plaza":1.0,"durability":85}',
  '["accel","steer","brake"]', 'speed', 2),
 ('SEDAN',  '세단',     '균형형 · 일반 주행에서 가장 빨라요',
  '{"maxSpeed":11.5,"boostSpeed":16.5,"accel":1.2,"brake":20,"reverse":4,"steer":1.8,"coast":0.5,"offroad":0.5,"plaza":1.0,"durability":110}',
  '["speed","brake","accel"]', 'steer', 3),
 ('SUV',    'SUV',      '안정 · 비포장에서 가장 빨라요',
  '{"maxSpeed":10.3,"boostSpeed":15,"accel":1.0,"brake":18,"reverse":4.5,"steer":1.7,"coast":0.7,"offroad":0.8,"plaza":1.0,"durability":130}',
  '["speed","brake","steer"]', 'accel', 4),
 ('SPORTS', '스포츠카', '고속 · 직선 도로에서 가장 빨라요',
  '{"maxSpeed":12.5,"boostSpeed":18,"accel":1.5,"brake":22,"reverse":3.5,"steer":1.7,"coast":0.45,"offroad":0.35,"plaza":0.8,"durability":90}',
  '["speed","accel","brake"]', 'steer', 5);

INSERT INTO vehicle_grades (code, display_name, price, bonus_budget, appearance_tier, color, sort_order) VALUES
 ('COMMON',  '일반',   800,  '[]',      1, '#e6e6e6', 1),
 ('PREMIUM', '고급',   1600, '[4,2]',   2, '#9fd3ff', 2),
 ('RARE',    '희귀',   3200, '[6,4,2]', 3, '#c3a6ff', 3),
 ('ELITE',   '최상급', 6400, '[9,6,3]', 4, '#ffd36b', 4);

INSERT INTO vehicle_models (model_code, body_class, grade_code, display_name, tuning_config, appearance_config, starter, sort_order) VALUES
 ('open-common',    'OPEN',   'COMMON',  '오픈카 일반',     '{}',                                   '{"hubCapColor":"#e6e6e6","hubShapes":["disc"],"lightShapes":["round"],"parts":[],"maxExtraMeshes":2}', TRUE, 1),
 ('kei-common',     'KEI',    'COMMON',  '경차 일반',       '{}',                                   '{"hubCapColor":"#e6e6e6","hubShapes":["disc"],"lightShapes":["round"],"parts":[],"maxExtraMeshes":2}', FALSE, 2),
 ('sedan-common',   'SEDAN',  'COMMON',  '세단 일반',       '{}',                                   '{"hubCapColor":"#e6e6e6","hubShapes":["disc"],"lightShapes":["round"],"parts":[],"maxExtraMeshes":2}', FALSE, 3),
 ('suv-common',     'SUV',    'COMMON',  'SUV 일반',        '{}',                                   '{"hubCapColor":"#e6e6e6","hubShapes":["disc"],"lightShapes":["round"],"parts":[],"maxExtraMeshes":2}', FALSE, 4),
 ('sports-common',  'SPORTS', 'COMMON',  '스포츠카 일반',   '{}',                                   '{"hubCapColor":"#e6e6e6","hubShapes":["disc"],"lightShapes":["round"],"parts":[],"maxExtraMeshes":2}', FALSE, 5),
 ('open-premium',   'OPEN',   'PREMIUM', '오픈카 고급',     '{"speed":4,"accel":2}',                '{"hubCapColor":"#9fd3ff","hubShapes":["disc","spoke5"],"lightShapes":["round","square"],"parts":[],"maxExtraMeshes":2}', FALSE, 6),
 ('kei-premium',    'KEI',    'PREMIUM', '경차 고급',       '{"accel":4,"steer":2}',                '{"hubCapColor":"#9fd3ff","hubShapes":["disc","spoke5"],"lightShapes":["round","square"],"parts":[],"maxExtraMeshes":2}', FALSE, 7),
 ('sedan-premium',  'SEDAN',  'PREMIUM', '세단 고급',       '{"speed":4,"brake":2}',                '{"hubCapColor":"#9fd3ff","hubShapes":["disc","spoke5"],"lightShapes":["round","square"],"parts":[],"maxExtraMeshes":2}', FALSE, 8),
 ('suv-premium',    'SUV',    'PREMIUM', 'SUV 고급',        '{"speed":4,"brake":2}',                '{"hubCapColor":"#9fd3ff","hubShapes":["disc","spoke5"],"lightShapes":["round","square"],"parts":[],"maxExtraMeshes":2}', FALSE, 9),
 ('sports-premium', 'SPORTS', 'PREMIUM', '스포츠카 고급',   '{"speed":4,"accel":2}',                '{"hubCapColor":"#9fd3ff","hubShapes":["disc","spoke5"],"lightShapes":["round","square"],"parts":[],"maxExtraMeshes":2}', FALSE, 10),
 ('open-rare',      'OPEN',   'RARE',    '오픈카 희귀',     '{"speed":6,"accel":4,"steer":2}',      '{"hubCapColor":"#c3a6ff","hubShapes":["disc","spoke5"],"lightShapes":["round","square","bar"],"parts":[],"maxExtraMeshes":2}', FALSE, 11),
 ('kei-rare',       'KEI',    'RARE',    '경차 희귀',       '{"accel":6,"steer":4,"brake":2}',      '{"hubCapColor":"#c3a6ff","hubShapes":["disc","spoke5"],"lightShapes":["round","square","bar"],"parts":["twoToneRoof"],"maxExtraMeshes":2}', FALSE, 12),
 ('sedan-rare',     'SEDAN',  'RARE',    '세단 희귀',       '{"speed":6,"brake":4,"accel":2}',      '{"hubCapColor":"#c3a6ff","hubShapes":["disc","spoke5"],"lightShapes":["round","square","bar"],"parts":[],"maxExtraMeshes":2}', FALSE, 13),
 ('suv-rare',       'SUV',    'RARE',    'SUV 희귀',        '{"speed":6,"brake":4,"steer":2}',      '{"hubCapColor":"#c3a6ff","hubShapes":["disc","spoke5"],"lightShapes":["round","square","bar"],"parts":["roofRack"],"maxExtraMeshes":2}', FALSE, 14),
 ('sports-rare',    'SPORTS', 'RARE',    '스포츠카 희귀',   '{"speed":6,"accel":4,"brake":2}',      '{"hubCapColor":"#c3a6ff","hubShapes":["disc","spoke5"],"lightShapes":["round","square","bar"],"parts":["spoiler"],"maxExtraMeshes":2}', FALSE, 15),
 ('open-elite',     'OPEN',   'ELITE',   '오픈카 최상급',   '{"speed":9,"accel":6,"steer":3}',      '{"hubCapColor":"#ffd36b","hubShapes":["disc","spoke5","star"],"lightShapes":["round","square","bar"],"parts":[],"maxExtraMeshes":2}', FALSE, 16),
 ('kei-elite',      'KEI',    'ELITE',   '경차 최상급',     '{"accel":9,"steer":6,"brake":3}',      '{"hubCapColor":"#ffd36b","hubShapes":["disc","spoke5","star"],"lightShapes":["round","square","bar"],"parts":["twoToneRoof"],"maxExtraMeshes":2}', FALSE, 17),
 ('sedan-elite',    'SEDAN',  'ELITE',   '세단 최상급',     '{"speed":9,"brake":6,"accel":3}',      '{"hubCapColor":"#ffd36b","hubShapes":["disc","spoke5","star"],"lightShapes":["round","square","bar"],"parts":[],"maxExtraMeshes":2}', FALSE, 18),
 ('suv-elite',      'SUV',    'ELITE',   'SUV 최상급',      '{"speed":9,"brake":6,"steer":3}',      '{"hubCapColor":"#ffd36b","hubShapes":["disc","spoke5","star"],"lightShapes":["round","square","bar"],"parts":["roofRack"],"maxExtraMeshes":2}', FALSE, 19),
 ('sports-elite',   'SPORTS', 'ELITE',   '스포츠카 최상급', '{"speed":9,"accel":6,"brake":3}',      '{"hubCapColor":"#ffd36b","hubShapes":["disc","spoke5","star"],"lightShapes":["round","square","bar"],"parts":["spoiler"],"maxExtraMeshes":2}', FALSE, 20);

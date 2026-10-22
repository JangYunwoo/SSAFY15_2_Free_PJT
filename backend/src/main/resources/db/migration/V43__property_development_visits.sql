-- 토지와 기존 건물. 기존 필지/소유권/경제 수치를 보존한다.
ALTER TABLE property_class_configs DROP CONSTRAINT ck_property_class_code;
ALTER TABLE property_class_configs ADD CONSTRAINT ck_property_class_code
    CHECK (property_class IN ('SMALL_GARAGE','WORKSHOP','SHOP','LAND','HOME'));
INSERT INTO property_class_configs(property_class,display_name,garage_slots,hourly_income,hourly_maintenance) VALUES
    ('LAND','빈 토지',0,0,0), ('HOME','주택',0,0,0);

CREATE TABLE property_building_templates (
    code VARCHAR(24) PRIMARY KEY,
    name VARCHAR(60) NOT NULL,
    property_class VARCHAR(20) NOT NULL REFERENCES property_class_configs(property_class),
    exterior_style VARCHAR(20) NOT NULL CHECK (exterior_style IN ('HANOK','COTTAGE','GARAGE','WORKSHOP','SHOP')),
    build_cost BIGINT NOT NULL CHECK (build_cost > 0),
    furniture_allowance JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(furniture_allowance)='object')
);
INSERT INTO property_building_templates VALUES
    ('COTTAGE','정원 주택','HOME','COTTAGE',1800,'{"bed_pink":1,"chair_wood":2,"table_round":1,"plant_pot":2}'),
    ('HANOK','한옥 주택','HOME','HANOK',2200,'{"bed_pink":1,"chair_wood":2,"table_round":1,"lamp_floor":1}'),
    ('GARAGE','작은 차고','SMALL_GARAGE','GARAGE',1500,'{"chair_wood":1,"lamp_floor":1}'),
    ('WORKSHOP','정비소','WORKSHOP','WORKSHOP',3000,'{"chair_wood":2,"table_round":1,"lamp_floor":1}'),
    ('SHOP','동네 상점','SHOP','SHOP',5000,'{"chair_wood":2,"table_round":1,"shelf_book":1}');

ALTER TABLE property_parcels ADD COLUMN development_stage VARCHAR(12) NOT NULL DEFAULT 'BUILT'
    CHECK (development_stage IN ('LAND','BUILT'));
ALTER TABLE property_parcels ADD COLUMN exterior_style VARCHAR(20) NOT NULL DEFAULT 'HANOK'
    CHECK (exterior_style IN ('LAND','HANOK','COTTAGE','GARAGE','WORKSHOP','SHOP'));
ALTER TABLE property_parcels ADD CONSTRAINT ck_property_development CHECK (
    (development_stage='LAND' AND property_class='LAND' AND exterior_style='LAND') OR
    (development_stage='BUILT' AND property_class<>'LAND' AND exterior_style<>'LAND'));

-- 최신 main의 기존 차고·정비소·상점 외관을 상세 미리보기와 맞춘다.
UPDATE property_parcels SET exterior_style=CASE property_class
    WHEN 'SMALL_GARAGE' THEN 'GARAGE' WHEN 'WORKSHOP' THEN 'WORKSHOP' WHEN 'SHOP' THEN 'SHOP' ELSE exterior_style END;

-- 기존 필지와 소유권을 보존하고 서로 다른 신규 매물을 추가한다.
INSERT INTO property_parcels(id,parcel_code,name,district,property_type,property_class,base_price,sort_order,development_stage,exterior_style,furniture_allowance) VALUES
 ('50000000-0000-0000-0000-000000000401','BUKCHON-LAND','북촌 빈 토지','종로구','STUDIO','LAND',700,6,'LAND','LAND','{}'),
 ('50000000-0000-0000-0000-000000000402','SEONGSU-LAND','성수 빈 토지','성동구','DELUXE','LAND',1100,7,'LAND','LAND','{}'),
 ('50000000-0000-0000-0000-000000000403','GARDEN-HOME','정원 주택','종로구','STUDIO','HOME',2500,8,'BUILT','COTTAGE','{"bed_pink":1,"chair_wood":2,"table_round":1,"plant_pot":2}'),
 ('50000000-0000-0000-0000-000000000404','SEONGSU-GARAGE','성수 차고','성동구','STUDIO','SMALL_GARAGE',2200,9,'BUILT','GARAGE','{"chair_wood":1,"lamp_floor":1}'),
 ('50000000-0000-0000-0000-000000000405','SEONGSU-SHOP','성수 골목 상점','성동구','DELUXE','SHOP',6500,10,'BUILT','SHOP','{"chair_wood":2,"table_round":1,"shelf_book":1}');

CREATE TABLE space_invitations (
    id UUID PRIMARY KEY,
    space_id UUID NOT NULL REFERENCES space_instances(id),
    code_hash CHAR(64) NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_space_invitations_space ON space_invitations(space_id);
CREATE TABLE space_visit_grants (
    space_id UUID NOT NULL REFERENCES space_instances(id),
    player_id UUID NOT NULL REFERENCES players(id),
    invitation_id UUID NOT NULL REFERENCES space_invitations(id),
    PRIMARY KEY(space_id,player_id)
);

ALTER TABLE coin_transactions DROP CONSTRAINT ck_coin_transaction_reason;
ALTER TABLE coin_transactions ADD CONSTRAINT ck_coin_transaction_reason CHECK (reason_type IN (
 'QUEST_REWARD','GAME_REWARD','SHOP_PURCHASE','VEHICLE_SAVE','TAXI_FARE','PROPERTY_BUY','PROPERTY_SELL',
 'MARKET_BUY','MARKET_SELL','CREATOR_ROYALTY','REFUND','ADMIN_ADJUSTMENT','MIGRATION_OPENING_BALANCE',
 'VEHICLE_GENERATION','LOTTERY_TICKET','LOTTERY_PRIZE','LOAN_DISBURSE','LOAN_REPAY','PROPERTY_INCOME','PROPERTY_BUILD','CASINO_BET','CASINO_PRIZE','VEHICLE_MODEL_PURCHASE'));

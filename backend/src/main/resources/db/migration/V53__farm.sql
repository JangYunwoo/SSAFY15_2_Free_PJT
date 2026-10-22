-- ============================================================================
--  V53 농사 (docs/designs/farming-mvp.md)
--
--   - 농장섬 필지 8개: 경제 등급 property_class 'FARM' · 외관 exterior_style 'FARM' · 처음부터 BUILT 로 판다.
--       property_type 은 V43 빈 토지 매물처럼 기존 값(STUDIO)을 쓴다. 농지 여부는 property_class 로 구분한다.
--       좌표는 프론트 farmIsland.js FARM_PLOT_SITES 의 parcelCode 와 같다.
--   - farm_instances · farm_plots: 텃밭을 처음 쓸 때 FarmService 가 만든다 (부동산 구매 코드는 그대로 둔다).
--       판매 · 압류로 끝난 자산(BURNED · released_at)의 행은 지우지 않고 조회에서 숨긴다. 같은 필지를 다시 사면
--       owned_asset_id 가 새로 생기므로 섞이지 않는다.
--   - coin_transactions 사유: V43 목록 그대로 + FARM_SEED_BUY · FARM_CROP_SELL · FARM_EXPAND (CoinReasonType 과 같아야 함)
--   - 씨앗 · 작물 item_definitions 는 따로 넣지 않는다. 처음 지급할 때 shared/crops.json 기준으로 넣는다.
--
--  농지 매매(V52 FARMLAND, 분당 수익)는 부동산 담당 기능이고, 이 FARM 등급은 작물 키우기(텃밭 칸 · 씨앗 · 수확) 전용이다.
--  번호: 처음 V46 으로 잡았으나 main 의 V46~V52 와 겹쳐 V53 으로 옮김 (공유 DB 에 V46__farm 이 적용된 적 없음).
-- ============================================================================

-- 1) 경제 등급 FARM: 시간 수익 · 유지비 없음 (수입은 작물 판매로 들어온다) ----------------
ALTER TABLE property_class_configs DROP CONSTRAINT ck_property_class_code;
ALTER TABLE property_class_configs ADD CONSTRAINT ck_property_class_code
    CHECK (property_class IN ('SMALL_GARAGE', 'WORKSHOP', 'SHOP', 'LAND', 'HOME', 'APARTMENT', 'FARMLAND', 'FARM'));
INSERT INTO property_class_configs (property_class, display_name, garage_slots, income_per_minute, maintenance_per_minute)
VALUES ('FARM', '텃밭', 0, 0, 0);

-- 2) 외관 FARM: V52 목록 그대로 + FARM. 이름은 V50 · V52 와 같은 property_parcels_exterior_style_check 로 둔다 ----
--    ck_property_development(V52)의 BUILT 조건 "exterior_style NOT LIKE 'FARM_%'" 은 'FARM'(밑줄 뒤 글자 없음)을 막지 않는다.
ALTER TABLE property_parcels DROP CONSTRAINT property_parcels_exterior_style_check;
ALTER TABLE property_parcels ADD CONSTRAINT property_parcels_exterior_style_check CHECK
 (exterior_style IN ('LAND','HANOK','COTTAGE','GARAGE','WORKSHOP','SHOP','LOFT','APT_301','APT_302','APT_501','BAKERY','FLORIST','BOOKSHOP',
 'FARM_GARDEN','FARM_RIVER','FARM_FIELD','FARM_ORCHARD','FARM'));

-- 3) 농장섬 필지 (시세 이력은 V44 트리거가 남긴다) ---------------------------------------
INSERT INTO property_parcels (id, parcel_code, name, district, property_type, property_class, base_price, sort_order,
                              development_stage, exterior_style, furniture_allowance) VALUES
 ('50000000-0000-0000-0000-000000000801', 'FARMISLAND-F01', '농장섬 1번 텃밭', '농장섬', 'STUDIO', 'FARM', 500, 21, 'BUILT', 'FARM', '{}'),
 ('50000000-0000-0000-0000-000000000802', 'FARMISLAND-F02', '농장섬 2번 텃밭', '농장섬', 'STUDIO', 'FARM', 500, 22, 'BUILT', 'FARM', '{}'),
 ('50000000-0000-0000-0000-000000000803', 'FARMISLAND-F03', '농장섬 3번 텃밭', '농장섬', 'STUDIO', 'FARM', 500, 23, 'BUILT', 'FARM', '{}'),
 ('50000000-0000-0000-0000-000000000804', 'FARMISLAND-F04', '농장섬 4번 텃밭', '농장섬', 'STUDIO', 'FARM', 500, 24, 'BUILT', 'FARM', '{}'),
 ('50000000-0000-0000-0000-000000000805', 'FARMISLAND-F05', '농장섬 5번 텃밭', '농장섬', 'STUDIO', 'FARM', 500, 25, 'BUILT', 'FARM', '{}'),
 ('50000000-0000-0000-0000-000000000806', 'FARMISLAND-F06', '농장섬 6번 텃밭', '농장섬', 'STUDIO', 'FARM', 500, 26, 'BUILT', 'FARM', '{}'),
 ('50000000-0000-0000-0000-000000000807', 'FARMISLAND-F07', '농장섬 7번 텃밭', '농장섬', 'STUDIO', 'FARM', 500, 27, 'BUILT', 'FARM', '{}'),
 ('50000000-0000-0000-0000-000000000808', 'FARMISLAND-F08', '농장섬 8번 텃밭', '농장섬', 'STUDIO', 'FARM', 500, 28, 'BUILT', 'FARM', '{}');

-- 4) 텃밭 상태 ----------------------------------------------------------------------
--  plot_count 상한 12 는 shared/crops.json farm.maxPlots 와 CropCatalog.MAX_PLOTS_LIMIT 가 같이 지킨다.
CREATE TABLE farm_instances (
    owned_asset_id UUID PRIMARY KEY REFERENCES property_instances (owned_asset_id),
    plot_count     SMALLINT    NOT NULL,
    row_version    BIGINT      NOT NULL DEFAULT 0,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_farm_instance_plot_count CHECK (plot_count BETWEEN 1 AND 12),
    CONSTRAINT ck_farm_instance_row_version CHECK (row_version >= 0)
);

--  칸 행은 미리 만든다 (처음 쓸 때 plot_count 만큼, 확장할 때 늘어난 만큼). slot_index >= plot_count 인 칸은 없다.
--  성장 규칙은 FarmGrowth: stage_ready_at 이 NULL 이면 물을 기다리는 중, 단계 상한은 작물마다 달라 DB 로 걸지 않는다.
CREATE TABLE farm_plots (
    property_asset_id UUID        NOT NULL REFERENCES farm_instances (owned_asset_id),
    slot_index        SMALLINT    NOT NULL,
    crop_code         VARCHAR(40),
    stage             SMALLINT    NOT NULL DEFAULT 0,
    stage_ready_at    TIMESTAMPTZ,
    planted_at        TIMESTAMPTZ,
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (property_asset_id, slot_index),
    CONSTRAINT ck_farm_plot_slot CHECK (slot_index BETWEEN 0 AND 11),
    CONSTRAINT ck_farm_plot_stage CHECK (stage >= 0),
    CONSTRAINT ck_farm_plot_empty CHECK (crop_code IS NOT NULL OR (stage = 0 AND stage_ready_at IS NULL AND planted_at IS NULL)),
    CONSTRAINT ck_farm_plot_planted CHECK (crop_code IS NULL OR planted_at IS NOT NULL)
);

-- 5) 원장 사유: V43 목록 + 농사 3개 -----------------------------------------------------
ALTER TABLE coin_transactions DROP CONSTRAINT ck_coin_transaction_reason;
ALTER TABLE coin_transactions ADD CONSTRAINT ck_coin_transaction_reason CHECK (reason_type IN (
 'QUEST_REWARD','GAME_REWARD','SHOP_PURCHASE','VEHICLE_SAVE','TAXI_FARE','PROPERTY_BUY','PROPERTY_SELL',
 'MARKET_BUY','MARKET_SELL','CREATOR_ROYALTY','REFUND','ADMIN_ADJUSTMENT','MIGRATION_OPENING_BALANCE',
 'VEHICLE_GENERATION','LOTTERY_TICKET','LOTTERY_PRIZE','LOAN_DISBURSE','LOAN_REPAY','PROPERTY_INCOME','PROPERTY_BUILD',
 'CASINO_BET','CASINO_PRIZE','VEHICLE_MODEL_PURCHASE',
 'FARM_SEED_BUY','FARM_CROP_SELL','FARM_EXPAND'));

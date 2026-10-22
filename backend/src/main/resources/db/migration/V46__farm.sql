-- ============================================================================
--  V46 농사 (docs/designs/farming-mvp.md)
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
--  번호: main 의 V45(분당 수익) 다음. 팀 채널에서 V46 선점.
-- ============================================================================

-- 1) 경제 등급 FARM: 시간 수익 · 유지비 없음 (수입은 작물 판매로 들어온다) ----------------
ALTER TABLE property_class_configs DROP CONSTRAINT ck_property_class_code;
ALTER TABLE property_class_configs ADD CONSTRAINT ck_property_class_code
    CHECK (property_class IN ('SMALL_GARAGE', 'WORKSHOP', 'SHOP', 'LAND', 'HOME', 'FARM'));
INSERT INTO property_class_configs (property_class, display_name, garage_slots, income_per_minute, maintenance_per_minute)
VALUES ('FARM', '텃밭', 0, 0, 0);

-- 2) 외관 FARM: V43 에서 이름 없이 만든 CHECK 를 이름 붙여 다시 건다 ---------------------
ALTER TABLE property_parcels DROP CONSTRAINT property_parcels_exterior_style_check;
ALTER TABLE property_parcels ADD CONSTRAINT ck_property_parcel_exterior_style
    CHECK (exterior_style IN ('LAND', 'HANOK', 'COTTAGE', 'GARAGE', 'WORKSHOP', 'SHOP', 'FARM'));

-- 3) 농장섬 필지 (시세 이력은 V44 트리거가 남긴다) ---------------------------------------
INSERT INTO property_parcels (id, parcel_code, name, district, property_type, property_class, base_price, sort_order,
                              development_stage, exterior_style, furniture_allowance) VALUES
 ('50000000-0000-0000-0000-000000000501', 'FARMISLAND-F01', '농장섬 1번 텃밭', '농장섬', 'STUDIO', 'FARM', 500, 21, 'BUILT', 'FARM', '{}'),
 ('50000000-0000-0000-0000-000000000502', 'FARMISLAND-F02', '농장섬 2번 텃밭', '농장섬', 'STUDIO', 'FARM', 500, 22, 'BUILT', 'FARM', '{}'),
 ('50000000-0000-0000-0000-000000000503', 'FARMISLAND-F03', '농장섬 3번 텃밭', '농장섬', 'STUDIO', 'FARM', 500, 23, 'BUILT', 'FARM', '{}'),
 ('50000000-0000-0000-0000-000000000504', 'FARMISLAND-F04', '농장섬 4번 텃밭', '농장섬', 'STUDIO', 'FARM', 500, 24, 'BUILT', 'FARM', '{}'),
 ('50000000-0000-0000-0000-000000000505', 'FARMISLAND-F05', '농장섬 5번 텃밭', '농장섬', 'STUDIO', 'FARM', 500, 25, 'BUILT', 'FARM', '{}'),
 ('50000000-0000-0000-0000-000000000506', 'FARMISLAND-F06', '농장섬 6번 텃밭', '농장섬', 'STUDIO', 'FARM', 500, 26, 'BUILT', 'FARM', '{}'),
 ('50000000-0000-0000-0000-000000000507', 'FARMISLAND-F07', '농장섬 7번 텃밭', '농장섬', 'STUDIO', 'FARM', 500, 27, 'BUILT', 'FARM', '{}'),
 ('50000000-0000-0000-0000-000000000508', 'FARMISLAND-F08', '농장섬 8번 텃밭', '농장섬', 'STUDIO', 'FARM', 500, 28, 'BUILT', 'FARM', '{}');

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

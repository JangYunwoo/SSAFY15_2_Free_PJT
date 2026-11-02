-- story_home_car_racing_growth
-- 2번작업 5단계: 집 · 차 유지비 정산과 2막 성장 단계.
--  1) 집 · 차 유지비(UPKEEP_PAYMENT): 한국시간 주(월요일 시작)마다 한 번, 서버가 보유 집 · 차로 금액을 정해 낸다 (UpkeepService).
--  2) 2막에서 가구 배치(PLACE_FIRST_FURNITURE)를 필수에서 뺐다 (집 꾸미기는 완료 조건이 아니다). 그 단계에 머문 진행자를 옮긴다.
--     완료 기록 · 보물 · 냥 보상은 건드리지 않는다. StoryProgressionService.reconcile 도 같은 이전을 하므로 배포 순서와 무관하다.

ALTER TABLE coin_transactions DROP CONSTRAINT ck_coin_transaction_reason;
ALTER TABLE coin_transactions ADD CONSTRAINT ck_coin_transaction_reason CHECK (reason_type IN (
 'QUEST_REWARD','GAME_REWARD','SHOP_PURCHASE','VEHICLE_SAVE','TAXI_FARE','PROPERTY_BUY','PROPERTY_SELL',
 'MARKET_BUY','MARKET_SELL','CREATOR_ROYALTY','REFUND','ADMIN_ADJUSTMENT','MIGRATION_OPENING_BALANCE',
 'VEHICLE_GENERATION','LOTTERY_TICKET','LOTTERY_PRIZE','LOAN_DISBURSE','LOAN_REPAY','PROPERTY_INCOME','PROPERTY_BUILD',
 'CASINO_BET','CASINO_PRIZE','VEHICLE_MODEL_PURCHASE',
 'FARM_SEED_BUY','FARM_CROP_SELL','FARM_EXPAND','FARM_FERTILIZER_BUY',
 'DESIGN_LICENSE_BUY','DESIGN_LICENSE_SELL','QA_REWARD','FISH_SALE','DRAWN_VEHICLE_SAVE','MAIN_STORY_REWARD',
 'NICKNAME_CHANGE','PROPERTY_MOVE','CASINO_CHIP_BUY','CASINO_CHIP_SELL','UPKEEP_PAYMENT'));

-- 주간 유지비 정산 한 건 = 한 사람 · 한 주 한 번 (uq 가 중복 정산을 막는다).
-- premium_apartment = 정산 당시 프리미엄 아파트(APARTMENT · PENTHOUSE)를 갖고 있었는가 (5막 "정상 유지비 정산" 판정).
CREATE TABLE upkeep_settlements (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    player_id             UUID        NOT NULL REFERENCES players (id),
    week_start            DATE        NOT NULL,
    home_amount           BIGINT      NOT NULL,
    vehicle_amount        BIGINT      NOT NULL,
    total_amount          BIGINT      NOT NULL,
    homes                 INTEGER     NOT NULL,
    vehicles              INTEGER     NOT NULL,
    premium_apartment     BOOLEAN     NOT NULL DEFAULT false,
    balance_after         BIGINT      NOT NULL,
    business_operation_id UUID        NOT NULL REFERENCES business_operations (id),
    created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_upkeep_settlement_week UNIQUE (player_id, week_start),
    CONSTRAINT ck_upkeep_amounts CHECK (home_amount >= 0 AND vehicle_amount >= 0
        AND total_amount = home_amount + vehicle_amount AND total_amount > 0 AND balance_after >= 0)
);
CREATE INDEX ix_upkeep_settlements_player_time ON upkeep_settlements (player_id, created_at DESC);

-- 가구 배치에 머문 4장 진행자: 상환을 마쳤으면 유지비 정산으로, 아니면 대출 상환으로.
UPDATE main_story_progress p
   SET current_step = CASE WHEN EXISTS (SELECT 1 FROM main_story_step_completions s
                                         WHERE s.player_id=p.player_id AND s.story_version=1 AND s.step_code='REPAY_STORY_LOAN')
                           THEN 'SETTLE_UPKEEP' ELSE 'REPAY_STORY_LOAN' END,
       consecutive_failures=0, assist_level=0, updated_at=now()
 WHERE p.current_chapter=4 AND p.current_step='PLACE_FIRST_FURNITURE';

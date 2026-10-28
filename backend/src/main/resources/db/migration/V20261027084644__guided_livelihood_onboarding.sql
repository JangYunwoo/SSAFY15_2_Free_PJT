-- 먹고살기를 한 가지 선택이 아니라 배달 -> 미니게임 -> 낚시 -> 농사 순서의 실제 체험으로 바꾼다.
-- 이미 2장을 진행 중인 주민도 첫 체험부터 이어 간다. 완료한 2장은 건드리지 않는다.
UPDATE main_story_progress
SET current_step = 'TRY_DELIVERY', updated_at = now()
WHERE current_chapter = 2 AND status = 'ACTIVE' AND current_step = 'EARN_FIRST_BELL';

-- 아직 첫 자동차 장을 끝내지 않은 주민도 자동차 제작·장착을 먼저 거치게 한다.
-- 이미 4장 이상으로 넘어간 진행과 완료 보상은 되돌리지 않는다.
UPDATE main_story_progress
SET current_step = 'CREATE_FIRST_VEHICLE', updated_at = now()
WHERE current_chapter = 3 AND status = 'ACTIVE'
  AND current_step IN ('GET_DRIVING_LICENSE', 'COMPLETE_FIRST_RACE')
  AND NOT EXISTS (
      SELECT 1 FROM main_story_step_completions s
      WHERE s.player_id = main_story_progress.player_id
        AND s.story_version = main_story_progress.story_version
        AND s.step_code = 'CREATE_FIRST_VEHICLE'
  );

-- 세 체험 뒤 텃밭 분양·상추 씨앗에 쓸 정착 지원금은 일반 퀘스트 보상과 구분해 원장에 남긴다.
ALTER TABLE coin_transactions DROP CONSTRAINT ck_coin_transaction_reason;
ALTER TABLE coin_transactions ADD CONSTRAINT ck_coin_transaction_reason CHECK (reason_type IN (
 'QUEST_REWARD','GAME_REWARD','SHOP_PURCHASE','VEHICLE_SAVE','TAXI_FARE','PROPERTY_BUY','PROPERTY_SELL',
 'MARKET_BUY','MARKET_SELL','CREATOR_ROYALTY','REFUND','ADMIN_ADJUSTMENT','MIGRATION_OPENING_BALANCE',
 'VEHICLE_GENERATION','LOTTERY_TICKET','LOTTERY_PRIZE','LOAN_DISBURSE','LOAN_REPAY','PROPERTY_INCOME','PROPERTY_BUILD',
 'CASINO_BET','CASINO_PRIZE','VEHICLE_MODEL_PURCHASE',
 'FARM_SEED_BUY','FARM_CROP_SELL','FARM_EXPAND',
 'DESIGN_LICENSE_BUY','DESIGN_LICENSE_SELL','QA_REWARD','FISH_SALE','DRAWN_VEHICLE_SAVE','MAIN_STORY_REWARD'));

-- qa_rewards
-- 베타 테스터 QA 보상 (docs/designs/qa-pipeline.md §1)
--   신고(feedback_tickets)를 관리자가 QA 보드에서 받아들이면(TRIAGED · IN_PROGRESS · RESOLVED) 기본 보상,
--   [👍 좋은 신고] 를 켜면 추가 보상. 베타 테스터 계정만 받는다. 원장 사유 QA_REWARD.

ALTER TABLE players ADD COLUMN beta_tester BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE feedback_tickets ADD COLUMN good BOOLEAN NOT NULL DEFAULT false;
-- 실제로 준 코인 (안 줬으면 NULL). 한 번만 주는 건 business_operations (QA_REWARD, qa:{ticket}:BASE|BONUS) 가 보장
ALTER TABLE feedback_tickets ADD COLUMN reward_base_coins INT;
ALTER TABLE feedback_tickets ADD COLUMN reward_bonus_coins INT;

ALTER TABLE coin_transactions DROP CONSTRAINT ck_coin_transaction_reason;
ALTER TABLE coin_transactions ADD CONSTRAINT ck_coin_transaction_reason CHECK (reason_type IN (
 'QUEST_REWARD','GAME_REWARD','SHOP_PURCHASE','VEHICLE_SAVE','TAXI_FARE','PROPERTY_BUY','PROPERTY_SELL',
 'MARKET_BUY','MARKET_SELL','CREATOR_ROYALTY','REFUND','ADMIN_ADJUSTMENT','MIGRATION_OPENING_BALANCE',
 'VEHICLE_GENERATION','LOTTERY_TICKET','LOTTERY_PRIZE','LOAN_DISBURSE','LOAN_REPAY','PROPERTY_INCOME','PROPERTY_BUILD',
 'CASINO_BET','CASINO_PRIZE','VEHICLE_MODEL_PURCHASE',
 'FARM_SEED_BUY','FARM_CROP_SELL','FARM_EXPAND',
 'DESIGN_LICENSE_BUY','DESIGN_LICENSE_SELL',
 'QA_REWARD'));

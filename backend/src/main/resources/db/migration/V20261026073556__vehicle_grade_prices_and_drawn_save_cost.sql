-- vehicle_grade_prices_and_drawn_save_cost
-- 탈것 경제 조정: 성능 모델 값 3배 · 그린 탈것 저장 비용 원장 사유.
--  등급별 보유 한도(5대)는 서버 코드(VehicleGradeLimits)가 플레이어 행을 잠그고 센다 — 표는 바꾸지 않는다.

UPDATE vehicle_grades SET price = CASE code
    WHEN 'COMMON'  THEN 2400
    WHEN 'PREMIUM' THEN 4800
    WHEN 'RARE'    THEN 9600
    WHEN 'ELITE'   THEN 19200
END
WHERE code IN ('COMMON', 'PREMIUM', 'RARE', 'ELITE');

-- 그린 탈것 저장(200벨 · 환불 없음)은 원장에 새 사유로 남기되 기존 허용 사유를 유지한다.
ALTER TABLE coin_transactions DROP CONSTRAINT ck_coin_transaction_reason;
ALTER TABLE coin_transactions ADD CONSTRAINT ck_coin_transaction_reason CHECK (reason_type IN (
 'QUEST_REWARD','GAME_REWARD','SHOP_PURCHASE','VEHICLE_SAVE','TAXI_FARE','PROPERTY_BUY','PROPERTY_SELL',
 'MARKET_BUY','MARKET_SELL','CREATOR_ROYALTY','REFUND','ADMIN_ADJUSTMENT','MIGRATION_OPENING_BALANCE',
 'VEHICLE_GENERATION','LOTTERY_TICKET','LOTTERY_PRIZE','LOAN_DISBURSE','LOAN_REPAY','PROPERTY_INCOME','PROPERTY_BUILD',
 'CASINO_BET','CASINO_PRIZE','VEHICLE_MODEL_PURCHASE',
 'FARM_SEED_BUY','FARM_CROP_SELL','FARM_EXPAND',
 'DESIGN_LICENSE_BUY','DESIGN_LICENSE_SELL','QA_REWARD','FISH_SALE','DRAWN_VEHICLE_SAVE'));

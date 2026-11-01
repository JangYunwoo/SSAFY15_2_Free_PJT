-- business_settlement_tax_basis
-- 13번 4-1 사업 세금 기준 수정 (BUSINESS_TAX_V2). 정산 행마다 어느 식으로 세금 · 순이익을 계산했는지 남긴다.
--   GROSS = 예전 식: 세전 이익 = 매출 + 보너스 − 운영비 − 위약금 (이미 받은 매출 포함). 지금까지의 모든 행.
--   MADE  = v2: 세전 이익 = 보너스 − 운영비 − 위약금 (사업이 새로 만든 돈). 순이익 = 지갑 증감.
-- 이미 정산된 행은 바꾸지 않는다 (기본값 GROSS 로 그대로 맞고, 4막 흑자 판정도 옛 net_profit 그대로 센다).
ALTER TABLE business_settlements ADD COLUMN tax_basis VARCHAR(8) NOT NULL DEFAULT 'GROSS';

ALTER TABLE business_settlements DROP CONSTRAINT ck_business_settlement_amounts;
ALTER TABLE business_settlements ADD CONSTRAINT ck_business_settlement_amounts CHECK (
    revenue >= 0 AND bonus >= 0 AND operating_cost >= 0 AND penalty >= 0 AND tax >= 0 AND sales_count >= 0 AND balance_after >= 0
    AND tax_basis IN ('GROSS', 'MADE')
    AND coin_delta = bonus - operating_cost - penalty - tax
    AND net_profit = CASE tax_basis WHEN 'MADE' THEN coin_delta ELSE revenue + coin_delta END
);

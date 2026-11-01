-- casino_slot_rtp_paytable
-- 13번 6장: 777 슬롯 기대값 0.92 배당표 (CasinoRules). 7-7-7 ×200 · 같은 숫자 3개 ×38 · 7 두 개 ×5 · 7 한 개 ×1.
-- 예전 행(7-7-7 ×100, 나머지 0)도 그대로 통과하도록 허용 값만 넓힌다. 배당 계산은 서버 CasinoRules 가 한다.
ALTER TABLE casino_chip_spins DROP CONSTRAINT IF EXISTS casino_chip_spins_payout_check;
ALTER TABLE casino_chip_spins DROP CONSTRAINT IF EXISTS casino_chip_spins_check;
ALTER TABLE casino_chip_spins ADD CONSTRAINT ck_casino_chip_spins_payout CHECK (payout IN (0, 1, 5, 38, 100, 200));

ALTER TABLE casino_spins DROP CONSTRAINT IF EXISTS casino_spins_payout_check;
ALTER TABLE casino_spins ADD CONSTRAINT ck_casino_spins_payout CHECK (payout IN (0, 100, 500, 3800, 10000, 20000));

-- sea_fish_price_x10
-- 생선 한 마리 값이 다른 벌이(상추 45 · 딸기 150 · 옷 200~650벨)보다 너무 싸서 판매가를 10배로 올린다.
-- 원본 backend/src/main/resources/fishing/fish-catalog.v2.json basePrice 도 같이 10배 했다.
-- 낚시 시간당 목표(IncomeSource.FISHING)도 900 → 9000 으로 같이 올렸다. 하루 생선 판매 한도(app.fishing.daily-sale-cap)는
-- 경제 시뮬 게이트(scripts/test-economy-sim.mjs) 안에서 1500 → 2000 만 올렸다 — 하루 낚시 수입 총량은 거의 그대로, 한 마리 값만 커진다.

-- v2: 기준가 10배 (관리자가 바꾼 값이 있어도 그 값의 10배)
UPDATE fish_species SET v2_price = v2_price * 10, updated_at = now();

-- 이미 낚았지만 아직 안 판 생선도 새 값으로 판다. 판 생선(SOLD)의 기록은 그대로 둔다.
UPDATE sea_fish_catches SET sale_price = sale_price * 10
 WHERE status IN ('CASTING','OWNED') AND sale_price IS NOT NULL;

-- v1(FISHING_V2 를 끈 때만 쓰는 예전 6종 공식: base_price + 반올림(길이 cm / cm_divisor))도 같은 수준으로 맞춘다.
--  송사리 40~60 · 멸치 62~90 · 전갱이 120~180 · 고등어 200~300 · 우럭 350~550 · 참돔 600~900
UPDATE fish_species SET base_price = v.base_price, cm_divisor = v.cm_divisor
FROM (VALUES
 ('MINNOW', 15, 0.20),
 ('ANCHOVY', 30, 0.25),
 ('JACK_MACKEREL', 30, 0.20),
 ('MACKEREL', 75, 0.20),
 ('ROCKFISH', 150, 0.10),
 ('SEA_BREAM', 300, 0.10)
) AS v(code, base_price, cm_divisor)
WHERE fish_species.code = v.code AND fish_species.legacy;

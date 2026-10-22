-- ============================================================================
--  V58 농장 빌딩 (수직 농장, docs/designs/farming-mvp.md)
--
--   - 텃밭은 기본으로 맵에 없고, 주민이 분양받을 때 하나씩 생긴다 (FarmService.claim).
--   - farm_lots: 텃밭 번호(1부터) ↔ FARM 필지. 번호로 농장 빌딩의 층 · 자리가 정해진다
--       (층 = (번호 − 1) / lotsPerFloor + 1, shared/crops.json farm.lotsPerFloor). 다 차면 위층이 새로 생긴다.
--   - 판매 · 압류로 풀린 텃밭(필지 AVAILABLE · 살아 있는 소유 없음)은 가장 아래 번호부터 다시 분양한다.
--   - V53 의 농장섬 필지 8개(FARMISLAND-F01~F08)는 1 ~ 8번(1 · 2층)이 된다. 이미 산 주민의 작물 · 칸은 그대로다.
--
--  번호: 팀 채널에서 V58 선점.
-- ============================================================================

CREATE TABLE farm_lots (
    lot_no     INTEGER     PRIMARY KEY,
    parcel_id  UUID        NOT NULL REFERENCES property_parcels (id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_farm_lot_no CHECK (lot_no >= 1),
    CONSTRAINT uq_farm_lot_parcel UNIQUE (parcel_id)
);

INSERT INTO farm_lots (lot_no, parcel_id)
SELECT row_number() OVER (ORDER BY parcel_code), id
FROM property_parcels
WHERE parcel_code LIKE 'FARMISLAND-F%' AND property_class = 'FARM';

-- 이름을 빌딩 층 기준으로 (층당 4개 — shared/crops.json farm.lotsPerFloor 와 같음)
UPDATE property_parcels pp
SET name = '농장 빌딩 ' || ((fl.lot_no - 1) / 4 + 1) || '층 ' || ((fl.lot_no - 1) % 4 + 1) || '번 텃밭'
FROM farm_lots fl
WHERE fl.parcel_id = pp.id;

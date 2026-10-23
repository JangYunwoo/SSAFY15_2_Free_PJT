-- ============================================================================
--  V68 농장 빌딩 (수직 농장, docs/designs/farming-mvp.md §5-1)
--
--   - 텃밭은 기본으로 맵에 없고, 주민이 부동산에서 분양받을 때 하나씩 생긴다 (FarmService.claim).
--   - farm_lots: 텃밭 번호(1부터) ↔ FARM 필지. 번호로 농장 빌딩의 층 · 자리가 정해진다
--       (층 = (번호 − 1) / lotsPerFloor + 1, shared/crops.json farm.lotsPerFloor = 16). 다 차면 위층이 새로 생긴다.
--   - 주인이 없는 번호는 가장 아래부터 다시 분양한다. 그 번호의 필지가 판매 중지면 새 필지로 갈아 끼운다.
--   - 지도에 건물이 없는 집 · 아파트 · 오피스텔 7개도 새로 팔지 않는다 (파일 끝).
--   - V58(농장섬 전체 매매)의 섬 매물은 새로 팔지 않는다. 이미 산 주민은 그대로(수익 · 농사 · 판매) 두고,
--     그 밭은 빌딩 1번 텃밭 자리에 보이게 한다. V58에서 환불로 끝난 섬 텃밭 8개(FARMISLAND-F01~F08)는 쓰지 않는다.
--
--  번호: 팀 채널에서 V68 선점 (V58 · V65 는 main 의 farm_island_ownership · kart_race_tickets 가 먼저 씀).
-- ============================================================================

CREATE TABLE farm_lots (
    lot_no     INTEGER     PRIMARY KEY,
    parcel_id  UUID        NOT NULL REFERENCES property_parcels (id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_farm_lot_no CHECK (lot_no >= 1),
    CONSTRAINT uq_farm_lot_parcel UNIQUE (parcel_id)
);

-- 농장섬 전체 매매: 새 분양 중지 (이미 산 주민의 소유 · 수익 · 판매는 그대로)
UPDATE property_parcels SET sale_status = 'DISABLED' WHERE parcel_code = 'FARMISLAND';
UPDATE property_class_configs SET display_name = '텃밭' WHERE property_class = 'FARM';

-- 지금 섬을 가진 주민의 밭 → 빌딩 1층 1번 자리 (팔고 나면 1번은 새 필지로 다시 분양된다)
INSERT INTO farm_lots (lot_no, parcel_id)
SELECT 1, pp.id FROM property_parcels pp
WHERE pp.parcel_code = 'FARMISLAND'
  AND EXISTS (SELECT 1 FROM property_instances pi JOIN owned_assets oa ON oa.id = pi.owned_asset_id
              WHERE pi.parcel_id = pp.id AND pi.released_at IS NULL AND oa.lifecycle_status IN ('ACTIVE', 'SUSPENDED'));

-- ============================================================================
--  지도에 건물이 없는 주거 매물 판매 중지
--   서버 카탈로그(V50 · V55)에만 있고 서울섬 지도(frontend propertyLots.js · residences.js)에 건물이 없는
--   집 · 아파트 · 오피스텔은 새로 팔지 않는다. 이미 산 주민의 소유 · 수익 · 판매 · 입장은 그대로다.
--   지도에 있는 매물: 종로 하늘아파트 301호(JONGNO-301), 송파 주거 단지 세대(SONGPA-*), 종로 차고 · 정비소(JONGNO-1xx · 2xx)
-- ============================================================================
UPDATE property_parcels SET sale_status = 'DISABLED'
WHERE parcel_code IN ('GARDEN-HOME', 'BUKCHON-HOME', 'HANNAM-HOME', 'JONGNO-302', 'JONGNO-501', 'GANGNAM-OFFICE-601', 'GANGNAM-OFFICE-602');

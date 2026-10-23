-- ============================================================================
--  V71 송파 주거 세대(주택 · 아파트 · 오피스텔)는 빈 집으로 입주
--
--   - 구매할 때 기본 가구(starter_layout)를 놓지 않게 바뀌어서 (PropertyService.buyParcel) 매물 설명만 맞춘다
--   - starter_layout 은 그대로 둔다: 모델하우스 둘러보기 화면에만 쓴다
--   - 이미 산 집에 놓인 가구는 건드리지 않음
-- ============================================================================

UPDATE property_parcels SET description = replace(description, '침대와 식탁이 놓인 채로 입주할 수 있어요.', '빈 집으로 입주해 직접 골라 꾸밀 수 있어요.')
 WHERE parcel_code LIKE 'SONGPA-%';
UPDATE property_parcels SET description = replace(description, '소파와 TV가 있는 거실로 입주할 수 있고, ', '빈 집으로 입주해 ')
 WHERE parcel_code LIKE 'SONGPA-%';
UPDATE property_parcels SET description = replace(description, '책상과 책장이 놓인 작업 공간으로 입주할 수 있어요.', '빈 방으로 입주해 직접 골라 꾸밀 수 있어요.')
 WHERE parcel_code LIKE 'SONGPA-%';

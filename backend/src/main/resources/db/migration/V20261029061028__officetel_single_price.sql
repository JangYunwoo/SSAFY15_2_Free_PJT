-- officetel_single_price
--   오피스텔은 호실마다 값이 달랐던 것(송파 별빛 4,600~6,200 · 강남 리프 5,200/6,800)을 모두 5,000냥으로 통일
--   이미 산 세대의 구매가(property_instances.purchase_price)는 그대로 · 시세 이력은 V44 트리거가 남김
--   윗층 분양(PropertyService.releaseFloorsIfSoldOut)은 꼭대기 층 값을 본뜨므로 새로 풀리는 세대도 5,000냥
UPDATE property_parcels SET base_price = 5000 WHERE property_class = 'OFFICETEL' AND base_price <> 5000;

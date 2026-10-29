-- home_expansion
-- 배치형 단독주택 넓히기 (shared/home-sites.json levels · HomeSiteService.expand): 1~5단계, 4단계부터 2층집.
--  - space_instances.home_level: 방 크기 단계. 다른 집(아파트 · 오피스텔 …)은 늘 1단계 = 예전 방 크기 그대로.
--  - placed_assets.floor: 가구가 놓인 층 (0 = 1층, 1 = 2층).
--  - 가구 좌표 제약을 가장 큰 방(5단계 반폭 7.0 × 5.4, 중심은 벽에서 0.5 · 앞쪽 0.6 안)까지 넓힌다. 단계별 실제 범위는 서버(PropertyService)가 본다.
--  - 넓히는 돈의 원장 사유는 기존 PROPERTY_BUILD (부동산 건축) 를 쓴다.
ALTER TABLE space_instances ADD COLUMN home_level SMALLINT NOT NULL DEFAULT 1;
ALTER TABLE space_instances ADD CONSTRAINT ck_space_instance_home_level CHECK (home_level BETWEEN 1 AND 5);

ALTER TABLE placed_assets ADD COLUMN floor SMALLINT NOT NULL DEFAULT 0;
ALTER TABLE placed_assets ADD CONSTRAINT ck_placed_asset_floor CHECK (floor BETWEEN 0 AND 1);
ALTER TABLE placed_assets DROP CONSTRAINT ck_placed_asset_x;
ALTER TABLE placed_assets ADD CONSTRAINT ck_placed_asset_x CHECK (position_x BETWEEN -6.5 AND 6.5);
ALTER TABLE placed_assets DROP CONSTRAINT ck_placed_asset_z;
ALTER TABLE placed_assets ADD CONSTRAINT ck_placed_asset_z CHECK (position_z BETWEEN -4.9 AND 4.8);

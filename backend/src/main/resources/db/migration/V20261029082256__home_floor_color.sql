-- home_floor_color
-- 집 바닥 색 (논현 홈데코에서 냥을 내고 바꿈 · shared/home-decor.json · HomeDecorService) — 벽지(V20261029080717)와 같은 방식
--  - space_instances.floor_color: 실내 바닥 색 '#rrggbb' (소문자). NULL 이면 집 종류별 기본 바닥 그대로.
ALTER TABLE space_instances ADD COLUMN floor_color VARCHAR(7);
ALTER TABLE space_instances ADD CONSTRAINT ck_space_instance_floor CHECK (floor_color ~ '^#[0-9a-f]{6}$');

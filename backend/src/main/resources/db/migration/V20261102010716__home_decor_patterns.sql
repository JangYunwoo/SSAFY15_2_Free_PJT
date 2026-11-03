-- home_decor_patterns
-- 집 무늬 꾸미기 (논현 홈데코 · shared/home-decor.json patterns · HomeDecorService) — 벽지 · 바닥 색(V20261029080717 · V20261029082256)과 같은 칸 옆에
--  - wallpaper_pattern · floor_pattern: 무늬 벽지 · 바닥 id (예: pink_tile). 색 칸과 둘 중 하나만 씀 (무늬를 바르면 색은 NULL, 색을 칠하면 무늬는 NULL)
--  - door_style · stairs_style: 실내 입구 문 · 계단 모양 id (예: white_panel). NULL 이면 기본 나무 문 · 나무 계단
--  고를 수 있는 id 는 서버가 home-decor.json 으로 확인 (여기서는 모양만) → 무늬를 더해도 마이그레이션은 필요 없음
ALTER TABLE space_instances ADD COLUMN wallpaper_pattern VARCHAR(40);
ALTER TABLE space_instances ADD COLUMN floor_pattern VARCHAR(40);
ALTER TABLE space_instances ADD COLUMN door_style VARCHAR(40);
ALTER TABLE space_instances ADD COLUMN stairs_style VARCHAR(40);
ALTER TABLE space_instances ADD CONSTRAINT ck_space_instance_wallpaper_pattern CHECK (wallpaper_pattern ~ '^[a-z0-9_]{1,40}$');
ALTER TABLE space_instances ADD CONSTRAINT ck_space_instance_floor_pattern CHECK (floor_pattern ~ '^[a-z0-9_]{1,40}$');
ALTER TABLE space_instances ADD CONSTRAINT ck_space_instance_door_style CHECK (door_style ~ '^[a-z0-9_]{1,40}$');
ALTER TABLE space_instances ADD CONSTRAINT ck_space_instance_stairs_style CHECK (stairs_style ~ '^[a-z0-9_]{1,40}$');
ALTER TABLE space_instances ADD CONSTRAINT ck_space_instance_wallpaper_one CHECK (wallpaper_color IS NULL OR wallpaper_pattern IS NULL);
ALTER TABLE space_instances ADD CONSTRAINT ck_space_instance_floor_one CHECK (floor_color IS NULL OR floor_pattern IS NULL);

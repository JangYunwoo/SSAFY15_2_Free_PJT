-- home_wallpaper
-- 집 벽지 색 (논현 가구점에서 냥을 내고 바꿈 · shared/wallpaper.json · WallpaperService)
--  - space_instances.wallpaper_color: 실내 벽 색 '#rrggbb' (소문자). NULL 이면 집 종류별 기본 벽 색 그대로.
--  - 낸 돈의 원장 사유는 기존 SHOP_PURCHASE (가구점에서 산 것) 를 쓴다.
ALTER TABLE space_instances ADD COLUMN wallpaper_color VARCHAR(7);
ALTER TABLE space_instances ADD CONSTRAINT ck_space_instance_wallpaper CHECK (wallpaper_color ~ '^#[0-9a-f]{6}$');

-- placed_asset_shelf
-- 받침 가구의 몇 번째 단에 올린 소품인지 (0 = 윗면 · 1, 2 = 위 선반 · 선반장 shared/items.json shelves)
ALTER TABLE placed_assets ADD COLUMN shelf SMALLINT NOT NULL DEFAULT 0;
ALTER TABLE placed_assets ADD CONSTRAINT ck_placed_asset_shelf CHECK (shelf BETWEEN 0 AND 2);

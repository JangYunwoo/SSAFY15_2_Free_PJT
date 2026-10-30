-- remove_old_furniture
-- 2026-10-30 기획: 논현 가구점 가구를 새 25종으로 바꾸면서 예전 가구 12종을 완전히 없앤다 (환불 없음).
--  민트 소파 sofa_mint · 동그란 탁자 table_round · 나무 의자 chair_wood · 분홍 침대 bed_pink · 스탠드 조명 lamp_floor · 책장 shelf_book
--  화분 plant_pot · 동그란 러그 rug_round · 레트로 TV tv_retro · 피아노 piano · 냉장고 fridge · 방석 cushion
-- shared/items.json · customization.json 에서 빠져 서버가 모르는 id 가 됐다 — 남아 있으면 집 배치 · 보관함을 읽다 실패한다.
-- 레이싱 보상 트로피(racing_trophy · racing_trophy_season)는 그대로 둔다. npc_gifts(단짝 선물 받은 기록)도 그대로 둔다.
-- 배치를 지운 집은 layout_version · revision 을 올려 열려 있던 화면이 새로 읽게 한다.
CREATE TEMP TABLE old_furniture (code TEXT PRIMARY KEY) ON COMMIT DROP;
INSERT INTO old_furniture VALUES ('sofa_mint'), ('table_round'), ('chair_wood'), ('bed_pink'), ('lamp_floor'), ('shelf_book'),
    ('plant_pot'), ('rug_round'), ('tv_retro'), ('piano'), ('fridge'), ('cushion');

-- 1) 부동산 집에 놓인 가구 (placed_assets)
UPDATE space_instances SET layout_version = layout_version + 1, updated_at = now()
 WHERE id IN (SELECT DISTINCT space_id FROM placed_assets WHERE item_code IN (SELECT code FROM old_furniture));
DELETE FROM placed_assets WHERE item_code IN (SELECT code FROM old_furniture);

-- 2) 예전 내 집 배치 (player_customization.house: [{itemId, x, z, rot}])
UPDATE player_customization pc
   SET house = (SELECT COALESCE(jsonb_agg(e ORDER BY n), '[]'::jsonb)
                  FROM jsonb_array_elements(pc.house) WITH ORDINALITY AS a(e, n)
                 WHERE e->>'itemId' NOT IN (SELECT code FROM old_furniture)),
       revision = revision + 1
 WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(pc.house) e WHERE e->>'itemId' IN (SELECT code FROM old_furniture));

-- 3) 보관함: 가구점 · 단짝 선물 (customization_stock) · 부동산 가구 구매 (inventory_stacks · item_definitions MVP5_FURNITURE_<id>)
DELETE FROM customization_stock WHERE item_code IN (SELECT code FROM old_furniture);
DELETE FROM inventory_stacks
 WHERE item_definition_id IN (SELECT id FROM item_definitions WHERE item_type = 'FURNITURE'
                                AND code IN (SELECT 'MVP5_FURNITURE_' || code FROM old_furniture));

-- 4) 매물 기본 가구 (furniture_allowance) · 모델하우스 둘러보기 배치 (starter_layout): 예전 가구만 뺀다 (새 가구로 채우지 않음)
UPDATE property_parcels
   SET furniture_allowance = furniture_allowance - ARRAY(SELECT code FROM old_furniture)
 WHERE furniture_allowance ?| ARRAY(SELECT code FROM old_furniture);
UPDATE property_parcels pp
   SET starter_layout = (SELECT COALESCE(jsonb_agg(e ORDER BY n), '[]'::jsonb)
                           FROM jsonb_array_elements(pp.starter_layout) WITH ORDINALITY AS a(e, n)
                          WHERE e->>'itemId' NOT IN (SELECT code FROM old_furniture))
 WHERE starter_layout IS NOT NULL
   AND EXISTS (SELECT 1 FROM jsonb_array_elements(pp.starter_layout) e WHERE e->>'itemId' IN (SELECT code FROM old_furniture));

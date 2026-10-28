-- ============================================================================
--  overalls_to_bottom_knit_slot: 청멜빵을 한벌옷 → 하의로 · 니트/스웨터(knit) 부위 추가
--
--   - 청멜빵(overalls_denim)은 상의와 같이 입는 하의가 됨 (shared/customization.json · items.json 의 slot/kind)
--     이미 한벌옷(onepiece)으로 입고 있거나 코디에 저장한 것을 하의(bottom) 키로 옮긴다
--     (상의는 그대로 · 한벌옷을 입을 때 벗겨져 없던 상의는 기본 티셔츠)
--   - 손님 상점에서 사서 상의(top)로 입던 것도 하의로 옮긴다 (player.look_json · 상의는 기본 티셔츠)
--   - 니트(knit)는 새 부위라 옮길 데이터가 없다 · 옛 코디에 knit 키가 없으면 안 입은 것
--   - 보유 목록(customization_stock · player_item)은 아이템 id 로만 저장돼 바꿀 것이 없다
-- ============================================================================

-- 지금 입은 옷 (equipped: 벗은 부위는 키가 없음)
UPDATE player_customization
   SET equipped = (equipped - 'onepiece') || jsonb_build_object('bottom', equipped -> 'onepiece'),
       revision = revision + 1, updated_at = now()
 WHERE equipped ->> 'onepiece' = 'overalls_denim';

-- 저장한 코디 (outfit: 벗은 부위도 값이 있음 · 한벌옷 기본값은 'none')
UPDATE player_outfits
   SET outfit = jsonb_set(outfit, '{onepiece}', '"none"') || jsonb_build_object('bottom', outfit -> 'onepiece')
 WHERE outfit ->> 'onepiece' = 'overalls_denim';

-- 손님 (look_json 은 text · 다른 값이 든 행은 건드리지 않음)
UPDATE player
   SET look_json = ((look_json::jsonb) || jsonb_build_object('top', 'tee', 'bottom', 'overalls_denim'))::text
 WHERE CASE WHEN look_json LIKE '%"overalls_denim"%' THEN (look_json::jsonb) ->> 'top' = 'overalls_denim' ELSE false END;

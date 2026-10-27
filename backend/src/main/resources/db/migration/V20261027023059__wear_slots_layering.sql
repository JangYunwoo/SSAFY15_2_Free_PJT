-- ============================================================================
--  wear_slots_layering: 옷 부위를 나눠 겹쳐 입기
--
--   - "옷"(top) 하나였던 부위를 상의(top) · 하의(bottom) · 한벌옷(onepiece) · 아우터(outer) · 목 소품(neckAcc) 으로 나눔
--     (shared/customization.json 의 slot · CustomizationService.SLOTS)
--   - 이미 top 에 장착 · 코디 저장한 아이템 중 새 부위로 옮긴 것을 그 부위 키로 옮긴다
--       갈색 재킷(jacket_brown) → outer · 분홍 원피스(dress_pink) · 청멜빵(overalls_denim) · 레이싱 슈트(racing_suit) → onepiece
--     줄무늬 셔츠 · 노란 후드티는 그대로 상의(top)
--   - 보유 목록(customization_stock)은 아이템 id 로만 저장돼 바꿀 것이 없다
-- ============================================================================

-- 지금 입은 옷 (equipped: 벗은 부위는 키가 없음 → 옮긴 뒤 top 키를 지우면 기본 티셔츠)
UPDATE player_customization
   SET equipped = (equipped - 'top') || jsonb_build_object('outer', equipped -> 'top'),
       revision = revision + 1, updated_at = now()
 WHERE equipped ->> 'top' = 'jacket_brown';

UPDATE player_customization
   SET equipped = (equipped - 'top') || jsonb_build_object('onepiece', equipped -> 'top'),
       revision = revision + 1, updated_at = now()
 WHERE equipped ->> 'top' IN ('dress_pink', 'overalls_denim', 'racing_suit');

-- 저장한 코디 (outfit: 벗은 부위도 값이 있음 · 상의 기본값은 'tee')
UPDATE player_outfits
   SET outfit = jsonb_set(outfit, '{top}', '"tee"') || jsonb_build_object('outer', outfit -> 'top')
 WHERE outfit ->> 'top' = 'jacket_brown';

UPDATE player_outfits
   SET outfit = jsonb_set(outfit, '{top}', '"tee"') || jsonb_build_object('onepiece', outfit -> 'top')
 WHERE outfit ->> 'top' IN ('dress_pink', 'overalls_denim', 'racing_suit');

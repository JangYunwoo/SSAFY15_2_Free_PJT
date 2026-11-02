-- grant_clinic_items_for_paid_base_faces
-- ============================================================================
--  옷장 무료 얼굴을 콩알 눈 · 작은 입 · 발그레 볼만 남기고, 나머지 모양은 성형외과 유료 아이템으로 옮긴다
--   (shared/items.json faces · shared/customization.json eyes_round … cheek_none)
--
--   - 그 모양을 기본 모습(base_look)으로 쓰던 사람에게는 같은 모양의 성형외과 아이템을 무료로 준다 (보유 1개)
--   - 그 부위에 장착한 성형외과 아이템이 없으면 받은 아이템을 장착해 얼굴이 그대로 보이게 한다
--   - 기본 모습은 그 부위 기본값(콩알 눈 · 작은 입 · 발그레)으로 돌린다 → 장착을 풀면 무료 기본 얼굴
-- ============================================================================

DO $$
DECLARE
    m RECORD;
BEGIN
    FOR m IN
        SELECT * FROM (VALUES
            ('eyes',  'round',    'eyeItem',   'eyes_round',     'dot'),
            ('eyes',  'smile',    'eyeItem',   'eyes_smile',     'dot'),
            ('eyes',  'sleepy',   'eyeItem',   'eyes_sleepy',    'dot'),
            ('eyes',  'wink',     'eyeItem',   'eyes_wink',      'dot'),
            ('mouth', 'cat',      'mouthItem', 'mouth_cat',      'small'),
            ('mouth', 'open',     'mouthItem', 'mouth_open',     'small'),
            ('mouth', 'none',     'mouthItem', 'mouth_none',     'small'),
            ('cheek', 'freckles', 'cheekItem', 'cheek_freckles', 'blush'),
            ('cheek', 'none',     'cheekItem', 'cheek_none',     'blush')
        ) AS t(part, shape, slot, item, fallback)
    LOOP
        INSERT INTO customization_stock(player_id, item_code, quantity)
            SELECT player_id, m.item, 1 FROM player_customization WHERE base_look ->> m.part = m.shape
            ON CONFLICT (player_id, item_code) DO NOTHING;

        UPDATE player_customization
           SET equipped = equipped || jsonb_build_object(m.slot, m.item)
         WHERE base_look ->> m.part = m.shape
           AND NOT (equipped ? m.slot);

        UPDATE player_customization
           SET base_look = jsonb_set(base_look, ARRAY[m.part], to_jsonb(m.fallback)), revision = revision + 1, updated_at = now()
         WHERE base_look ->> m.part = m.shape;
    END LOOP;
END $$;

-- ============================================================================
--  V70 성형외과: 얼굴 세트 → 눈 · 코 · 입 따로
--
--   - 얼굴 세트(face_bright · face_smile · face_wink)는 옷장에서 공짜로 고르는 눈 · 입 조합이라 판매를 접는다
--     (shared/customization.json 에서 빠짐 → 남겨 두면 CustomizationCatalog.item 이 INVALID_ITEM 을 던짐)
--   - 산 사람에게는 산 값(300벨)을 그대로 돌려주고 보유 · 장착을 지운다
--   - 장착 부위 faceItem 은 eyeItem · noseItem · mouthItem 으로 나뉨 → 기본 모습에 남은 faceItem 키도 지운다
-- ============================================================================

DO $$
DECLARE
    sold RECORD;
    after_balance BIGINT;
BEGIN
    FOR sold IN
        SELECT player_id, SUM(quantity)::BIGINT * 300 AS refund
        FROM customization_stock
        WHERE item_code IN ('face_bright', 'face_smile', 'face_wink')
        GROUP BY player_id ORDER BY player_id
    LOOP
        UPDATE players SET coin_balance = coin_balance + sold.refund, row_version = row_version + 1, updated_at = now()
            WHERE id = sold.player_id RETURNING coin_balance INTO after_balance;
        INSERT INTO coin_transactions(player_id, amount, balance_after, reason_type)
            VALUES (sold.player_id, sold.refund, after_balance, 'REFUND');
    END LOOP;
END $$;

DELETE FROM customization_stock WHERE item_code IN ('face_bright', 'face_smile', 'face_wink');

UPDATE player_customization
   SET equipped = equipped - 'faceItem', base_look = base_look - 'faceItem', revision = revision + 1, updated_at = now()
 WHERE equipped ? 'faceItem' OR base_look ? 'faceItem';

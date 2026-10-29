-- remove_jongno_sky_apartment
-- 2026-10-29 기획: 종로 하늘아파트(building_code JONGNO-SKY · 301 · 302 · 501호)를 지도 · 매물 · DB 에서 없앤다.
-- V20261026072951(송파 단독주택 철거)과 같은 순서: 산 값 환불(REFUND) → 안에 있던 사람을 섬 위치로 → 가구 배치 · 초대 정리
--  → 보유 끝(BURNED) · 기록(property_home_retirements) · 메일. 산 가구는 인벤토리에 남는다(배치만 지움).
-- 담보 대출이 걸려 있으면 멈추지 않고 남은 빚(원금 + 이자)을 환불에서 빼고 대출을 닫는다(FORECLOSED). 빚이 산 값보다 크면 나머지는 탕감.
-- 한 번도 팔린 적 없는 세대 행은 지운다(시세 이력은 ON DELETE CASCADE). 소유 기록이 있는 세대는 냥 · 소유 이력이
-- 가리키므로 행을 남기고 분양만 끈다(DISABLED) — 매물 목록 · 지도 어디에도 나오지 않는다.
DO $$
DECLARE
    unit RECORD;
    debt BIGINT;
    refund BIGINT;
    after_balance BIGINT;
BEGIN
    FOR unit IN
        SELECT oa.id, oa.owner_player_id, pi.purchase_price, pp.name
        FROM owned_assets oa JOIN property_instances pi ON pi.owned_asset_id = oa.id
        JOIN property_parcels pp ON pp.id = pi.parcel_id
        WHERE pp.building_code = 'JONGNO-SKY' AND pi.released_at IS NULL
          AND oa.lifecycle_status IN ('ACTIVE', 'SUSPENDED')
        ORDER BY oa.owner_player_id, oa.id FOR UPDATE OF oa, pi
    LOOP
        PERFORM id FROM players WHERE id = unit.owner_player_id FOR UPDATE;
        SELECT COALESCE(sum(principal_left + interest_left), 0) INTO debt FROM loans WHERE collateral_asset_id = unit.id AND status = 'ACTIVE';
        UPDATE loans SET status = 'FORECLOSED', closed_at = now() WHERE collateral_asset_id = unit.id AND status = 'ACTIVE';
        refund := GREATEST(unit.purchase_price - debt, 0);
        INSERT INTO property_home_retirements VALUES (unit.id, unit.owner_player_id, refund, CURRENT_TIMESTAMP);
        IF refund > 0 THEN
            UPDATE players SET coin_balance = coin_balance + refund, row_version = row_version + 1, updated_at = now()
                WHERE id = unit.owner_player_id RETURNING coin_balance INTO after_balance;
            INSERT INTO coin_transactions (player_id, amount, balance_after, reason_type, reason_id)
                VALUES (unit.owner_player_id, refund, after_balance, 'REFUND', unit.id);
        END IF;
        -- 안에 있던 사람(주인 · 손님)은 들어가기 전 섬 위치로
        UPDATE players p SET last_position = presence.return_position, row_version = p.row_version + 1, updated_at = now()
            FROM player_space_presence presence JOIN space_instances si ON si.id = presence.space_id
            WHERE p.id = presence.player_id AND si.property_asset_id = unit.id;
        DELETE FROM player_space_presence WHERE space_id IN (SELECT id FROM space_instances WHERE property_asset_id = unit.id);
        DELETE FROM placed_assets WHERE space_id IN (SELECT id FROM space_instances WHERE property_asset_id = unit.id);
        UPDATE space_invitations SET revoked_at = now()
            WHERE space_id IN (SELECT id FROM space_instances WHERE property_asset_id = unit.id) AND revoked_at IS NULL;
        UPDATE property_instances SET released_at = CURRENT_TIMESTAMP, income_calculated_at = CURRENT_TIMESTAMP WHERE owned_asset_id = unit.id;
        UPDATE owned_assets SET lifecycle_status = 'BURNED', tradable = FALSE, row_version = row_version + 1, updated_at = now() WHERE id = unit.id;
        INSERT INTO asset_transfers (asset_id, from_player_id, to_player_id, transfer_type) VALUES (unit.id, unit.owner_player_id, NULL, 'SALE');
        INSERT INTO player_mail (player_id, kind, title, body, data, dedupe_key)
            VALUES (unit.owner_player_id, 'ADMIN_NOTICE', '종로 하늘아파트를 돌려받았어요',
                '''' || unit.name || '''이(가) 철거돼 ' ||
                CASE WHEN debt > 0 THEN '담보 대출 남은 빚 ' || debt || '냥을 빼고 ' ELSE '' END ||
                '산 값 ' || refund || '냥을 돌려드렸어요. 부동산에서 다른 집을 골라 보세요.',
                jsonb_build_object('propertyName', unit.name, 'refund', refund, 'loanSettled', debt), 'retire-sky:' || unit.id)
            ON CONFLICT (player_id, dedupe_key) DO NOTHING;
    END LOOP;
END $$;

DELETE FROM property_parcels pp WHERE pp.building_code = 'JONGNO-SKY'
    AND NOT EXISTS (SELECT 1 FROM property_instances pi WHERE pi.parcel_id = pp.id)
    AND NOT EXISTS (SELECT 1 FROM farm_lots fl WHERE fl.parcel_id = pp.id);
UPDATE property_parcels SET sale_status = 'DISABLED' WHERE building_code = 'JONGNO-SKY';

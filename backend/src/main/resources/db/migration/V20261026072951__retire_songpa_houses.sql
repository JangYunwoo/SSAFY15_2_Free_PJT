-- retire_songpa_houses
-- 2026-10-26 기획: 지도에 세워 둔 송파 단독주택 3채(SONGPA-H1-101 · H2-101 · H3-101)를 없앤다.
-- 단독주택은 이제 사서 빈 땅에 직접 놓는다(home_placements). 산 주민에게는 산 값을 돌려주고 메일로 알린다.
-- V51(상점 정리)과 같은 순서: 산 값 환불(REFUND) → 안에 있던 사람을 섬 위치로 → 가구 배치 · 초대 정리 → 보유 끝(BURNED) · 기록.
-- 산 가구는 인벤토리에 남는다(배치만 지움). 담보 대출이 걸린 집이 있으면 멈춘다 — 먼저 갚게 하고 다시 배포한다.
CREATE TABLE IF NOT EXISTS property_home_retirements (
    property_asset_id UUID PRIMARY KEY REFERENCES property_instances (owned_asset_id),
    player_id         UUID        NOT NULL REFERENCES players (id),
    purchase_refund   BIGINT      NOT NULL CHECK (purchase_refund >= 0),
    retired_at        TIMESTAMPTZ NOT NULL
);

DO $$
DECLARE
    house RECORD;
    after_balance BIGINT;
BEGIN
    IF EXISTS (SELECT 1 FROM loans l JOIN property_instances pi ON pi.owned_asset_id = l.collateral_asset_id
        JOIN property_parcels pp ON pp.id = pi.parcel_id
        WHERE pp.parcel_code IN ('SONGPA-H1-101', 'SONGPA-H2-101', 'SONGPA-H3-101') AND l.status = 'ACTIVE') THEN
        RAISE EXCEPTION 'Settle active loans on Songpa houses before retiring them';
    END IF;
    FOR house IN
        SELECT oa.id, oa.owner_player_id, pi.purchase_price, pp.name
        FROM owned_assets oa JOIN property_instances pi ON pi.owned_asset_id = oa.id
        JOIN property_parcels pp ON pp.id = pi.parcel_id
        WHERE pp.parcel_code IN ('SONGPA-H1-101', 'SONGPA-H2-101', 'SONGPA-H3-101') AND pi.released_at IS NULL
          AND oa.lifecycle_status IN ('ACTIVE', 'SUSPENDED')
        ORDER BY oa.owner_player_id, oa.id FOR UPDATE OF oa, pi
    LOOP
        PERFORM id FROM players WHERE id = house.owner_player_id FOR UPDATE;
        INSERT INTO property_home_retirements VALUES (house.id, house.owner_player_id, house.purchase_price, CURRENT_TIMESTAMP);
        IF house.purchase_price > 0 THEN
            UPDATE players SET coin_balance = coin_balance + house.purchase_price, row_version = row_version + 1, updated_at = now()
                WHERE id = house.owner_player_id RETURNING coin_balance INTO after_balance;
            INSERT INTO coin_transactions (player_id, amount, balance_after, reason_type, reason_id)
                VALUES (house.owner_player_id, house.purchase_price, after_balance, 'REFUND', house.id);
        END IF;
        -- 안에 있던 사람(주인 · 손님)은 들어가기 전 섬 위치로
        UPDATE players p SET last_position = presence.return_position, row_version = p.row_version + 1, updated_at = now()
            FROM player_space_presence presence JOIN space_instances si ON si.id = presence.space_id
            WHERE p.id = presence.player_id AND si.property_asset_id = house.id;
        DELETE FROM player_space_presence WHERE space_id IN (SELECT id FROM space_instances WHERE property_asset_id = house.id);
        DELETE FROM placed_assets WHERE space_id IN (SELECT id FROM space_instances WHERE property_asset_id = house.id);
        UPDATE space_invitations SET revoked_at = now()
            WHERE space_id IN (SELECT id FROM space_instances WHERE property_asset_id = house.id) AND revoked_at IS NULL;
        UPDATE property_instances SET released_at = CURRENT_TIMESTAMP, income_calculated_at = CURRENT_TIMESTAMP WHERE owned_asset_id = house.id;
        UPDATE owned_assets SET lifecycle_status = 'BURNED', tradable = FALSE, row_version = row_version + 1, updated_at = now() WHERE id = house.id;
        INSERT INTO asset_transfers (asset_id, from_player_id, to_player_id, transfer_type) VALUES (house.id, house.owner_player_id, NULL, 'SALE');
        INSERT INTO player_mail (player_id, kind, title, body, data, dedupe_key)
            VALUES (house.owner_player_id, 'ADMIN_NOTICE', '송파 단독주택을 돌려받았어요',
                '''' || house.name || '''이(가) 철거돼 산 값 ' || house.purchase_price || '벨을 돌려드렸어요. 이제 부동산에서 단독주택을 사서 원하는 빈 땅에 직접 지을 수 있어요.',
                jsonb_build_object('propertyName', house.name, 'refund', house.purchase_price), 'retire-house:' || house.id)
            ON CONFLICT (player_id, dedupe_key) DO NOTHING;
    END LOOP;
END $$;

UPDATE property_parcels SET sale_status = 'DISABLED' WHERE parcel_code IN ('SONGPA-H1-101', 'SONGPA-H2-101', 'SONGPA-H3-101');

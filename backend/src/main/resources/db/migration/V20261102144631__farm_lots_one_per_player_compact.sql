-- farm_lots_one_per_player_compact
-- 2026-11-02 기획: 텃밭은 한 사람당 하나 (2026-10-26 규칙, PropertyService.MAX_FARMS) — 규칙 전에 여러 개 받은 주민은 하나만 남긴다.
--   1) 한 주민이 가진 텃밭(FARM 필지)이 둘 이상이면 칸이 가장 많은 것을 남긴다 (같으면 농장 빌딩 번호가 앞인 것 → 먼저 받은 것).
--      나머지는 산 값(분양가 purchase_price) + 칸 넓히기에 낸 냥(coin_transactions FARM_EXPAND)을 돌려주고(REFUND) 메일로 알린 뒤
--      보유를 끝낸다(BURNED · released_at). 심어 둔 작물은 그 텃밭과 함께 없어진다. 담보 대출이 걸린 텃밭이 있으면 멈춘다.
--   2) 농장 빌딩 번호(farm_lots.lot_no)를 빈자리 없이 당긴다: 주인 있는 텃밭만 지금 순서대로 1, 2, 3 … (1층 1번부터).
--      주인 없는 번호는 지우고 그 필지는 판매 중지(DISABLED) — 다음 분양은 FarmService.claim 이 맨 뒤 번호에 새 필지로 만든다.
--      번호가 바뀐 필지는 이름(농장 빌딩 N층 M번 텃밭) · 정렬 순서를 새 번호로 고친다 (층당 16개 = shared/crops.json farm.lotsPerFloor).
--   FarmService.claim 과 같은 advisory lock 으로 분양과 겹치지 않게 한다.
CREATE TABLE IF NOT EXISTS farm_lot_dedupe_refunds (
    property_asset_id UUID PRIMARY KEY REFERENCES property_instances (owned_asset_id),
    player_id         UUID        NOT NULL REFERENCES players (id),
    kept_asset_id     UUID        NOT NULL REFERENCES property_instances (owned_asset_id),
    purchase_refund   BIGINT      NOT NULL CHECK (purchase_refund >= 0),
    expand_refund     BIGINT      NOT NULL CHECK (expand_refund >= 0),
    retired_at        TIMESTAMPTZ NOT NULL
);

DO $$
DECLARE
    farm RECORD;
    refund BIGINT;
    after_balance BIGINT;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtext('farm_lots'));

    -- 주민마다 가진 텃밭에 순위: 1위만 남김
    CREATE TEMP TABLE farm_rank ON COMMIT DROP AS
    SELECT oa.id, oa.owner_player_id AS player_id, pi.purchase_price, pp.name,
           row_number() OVER (PARTITION BY oa.owner_player_id
                              ORDER BY COALESCE(fi.plot_count, 4) DESC, fl.lot_no ASC NULLS LAST, oa.created_at ASC, oa.id ASC) AS rk
    FROM owned_assets oa
    JOIN property_instances pi ON pi.owned_asset_id = oa.id AND pi.released_at IS NULL
    JOIN property_parcels pp ON pp.id = pi.parcel_id AND pp.property_class = 'FARM'
    LEFT JOIN farm_instances fi ON fi.owned_asset_id = oa.id
    LEFT JOIN farm_lots fl ON fl.parcel_id = pp.id
    WHERE oa.asset_type = 'PROPERTY' AND oa.lifecycle_status IN ('ACTIVE', 'SUSPENDED');

    IF EXISTS (SELECT 1 FROM loans l JOIN farm_rank r ON r.id = l.collateral_asset_id WHERE r.rk > 1 AND l.status = 'ACTIVE') THEN
        RAISE EXCEPTION 'Settle active loans on duplicate farm lots before removing them';
    END IF;

    FOR farm IN
        SELECT r.*, k.id AS kept_id, k.name AS kept_name
        FROM farm_rank r JOIN farm_rank k ON k.player_id = r.player_id AND k.rk = 1
        WHERE r.rk > 1
        ORDER BY r.player_id, r.id
    LOOP
        PERFORM id FROM players WHERE id = farm.player_id FOR UPDATE;
        PERFORM 1 FROM owned_assets WHERE id = farm.id FOR UPDATE;
        SELECT COALESCE(sum(-amount), 0) INTO refund FROM coin_transactions
            WHERE player_id = farm.player_id AND reason_type = 'FARM_EXPAND' AND reason_id = farm.id AND amount < 0;
        INSERT INTO farm_lot_dedupe_refunds VALUES (farm.id, farm.player_id, farm.kept_id, farm.purchase_price, refund, CURRENT_TIMESTAMP);
        refund := refund + farm.purchase_price;
        IF refund > 0 THEN
            UPDATE players SET coin_balance = coin_balance + refund, row_version = row_version + 1, updated_at = now()
                WHERE id = farm.player_id RETURNING coin_balance INTO after_balance;
            INSERT INTO coin_transactions (player_id, amount, balance_after, reason_type, reason_id)
                VALUES (farm.player_id, refund, after_balance, 'REFUND', farm.id);
        END IF;
        -- 보유 끝 (PropertyService.terminate 와 같은 정리: 안에 있던 사람 · 배치 · 초대)
        UPDATE players p SET last_position = presence.return_position, row_version = p.row_version + 1, updated_at = now()
            FROM player_space_presence presence JOIN space_instances si ON si.id = presence.space_id
            WHERE p.id = presence.player_id AND si.property_asset_id = farm.id;
        DELETE FROM player_space_presence WHERE space_id IN (SELECT id FROM space_instances WHERE property_asset_id = farm.id);
        DELETE FROM placed_assets WHERE space_id IN (SELECT id FROM space_instances WHERE property_asset_id = farm.id);
        UPDATE space_invitations SET revoked_at = now()
            WHERE space_id IN (SELECT id FROM space_instances WHERE property_asset_id = farm.id) AND revoked_at IS NULL;
        UPDATE property_instances SET released_at = CURRENT_TIMESTAMP, income_calculated_at = CURRENT_TIMESTAMP WHERE owned_asset_id = farm.id;
        UPDATE owned_assets SET lifecycle_status = 'BURNED', tradable = FALSE, row_version = row_version + 1, updated_at = now() WHERE id = farm.id;
        INSERT INTO asset_transfers (asset_id, from_player_id, to_player_id, transfer_type) VALUES (farm.id, farm.player_id, NULL, 'SALE');
        INSERT INTO player_mail (player_id, kind, title, body, data, dedupe_key)
            VALUES (farm.player_id, 'ADMIN_NOTICE', '텃밭을 하나로 정리했어요',
                '텃밭은 한 사람당 하나예요. ''' || farm.kept_name || '''은(는) 그대로 두고, ''' || farm.name || '''은(는) 정리하면서 분양가와 칸 넓히기 비용 '
                    || refund || '냥을 돌려드렸어요. 농장 상점에서 남은 텃밭을 16칸까지 넓힐 수 있어요.',
                jsonb_build_object('propertyName', farm.name, 'keptName', farm.kept_name, 'refund', refund), 'farm-dedupe:' || farm.id)
            ON CONFLICT (player_id, dedupe_key) DO NOTHING;
    END LOOP;

    -- 주인 없는 번호: 지우고 필지 판매 중지
    CREATE TEMP TABLE farm_free_parcels ON COMMIT DROP AS
    SELECT fl.parcel_id FROM farm_lots fl
    WHERE NOT EXISTS (SELECT 1 FROM property_instances pi JOIN owned_assets oa ON oa.id = pi.owned_asset_id
                      WHERE pi.parcel_id = fl.parcel_id AND pi.released_at IS NULL AND oa.lifecycle_status IN ('ACTIVE', 'SUSPENDED'));
    DELETE FROM farm_lots WHERE parcel_id IN (SELECT parcel_id FROM farm_free_parcels);
    UPDATE property_parcels SET sale_status = 'DISABLED' WHERE id IN (SELECT parcel_id FROM farm_free_parcels);

    -- 남은 번호를 1부터 빈자리 없이 (기본 키 겹침을 피해 잠깐 큰 수로 옮긴 뒤 다시)
    UPDATE farm_lots SET lot_no = lot_no + 1000000;
    UPDATE farm_lots fl SET lot_no = r.n
        FROM (SELECT lot_no, row_number() OVER (ORDER BY lot_no) AS n FROM farm_lots) r
        WHERE fl.lot_no = r.lot_no;
    UPDATE property_parcels pp
        SET name = '농장 빌딩 ' || ((fl.lot_no - 1) / 16 + 1) || '층 ' || ((fl.lot_no - 1) % 16 + 1) || '번 텃밭',
            sort_order = 20 + fl.lot_no
        FROM farm_lots fl
        WHERE fl.parcel_id = pp.id AND pp.parcel_code LIKE 'FARMTOWER-%';
END $$;

-- Retire property shops. Keep historic purchases, layouts, goods and ledgers.
-- Each held shop receives its original purchase price plus complete minutes of
-- active income (the same 24-minute cap as PropertyIncome). No sale fee applies.
CREATE TABLE IF NOT EXISTS property_shop_retirements (
    property_asset_id UUID PRIMARY KEY REFERENCES property_instances(owned_asset_id),
    player_id UUID NOT NULL REFERENCES players(id),
    purchase_refund BIGINT NOT NULL CHECK (purchase_refund >= 0),
    income_refund BIGINT NOT NULL CHECK (income_refund >= 0),
    retired_at TIMESTAMPTZ NOT NULL
);

DO $$
DECLARE
    shop RECORD;
    after_balance BIGINT;
    income BIGINT;
BEGIN
    -- Never silently destroy outstanding collateral on another deployment.
    IF EXISTS (SELECT 1 FROM loans l JOIN property_instances pi ON pi.owned_asset_id=l.collateral_asset_id
        JOIN property_parcels pp ON pp.id=pi.parcel_id WHERE pp.property_class='SHOP' AND l.status='ACTIVE') THEN
        RAISE EXCEPTION 'Settle active property-shop collateral loans before retiring shops';
    END IF;
    FOR shop IN
        SELECT oa.id,oa.owner_player_id,oa.lifecycle_status,pi.purchase_price,pi.income_calculated_at,
            COALESCE(pp.income_per_minute,c.income_per_minute) AS gross,
            COALESCE(pp.maintenance_per_minute,c.maintenance_per_minute) AS maintenance,c.offline_cap_minutes
        FROM owned_assets oa JOIN property_instances pi ON pi.owned_asset_id=oa.id
        JOIN property_parcels pp ON pp.id=pi.parcel_id
        JOIN property_class_configs c ON c.property_class=pp.property_class
        WHERE pp.property_class='SHOP' AND pi.released_at IS NULL
          AND oa.lifecycle_status IN ('ACTIVE','SUSPENDED')
        ORDER BY oa.owner_player_id,oa.id FOR UPDATE OF oa,pi
    LOOP
        PERFORM id FROM players WHERE id=shop.owner_player_id FOR UPDATE;
        income := CASE WHEN shop.lifecycle_status='ACTIVE' THEN
            LEAST(FLOOR(GREATEST(EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP-shop.income_calculated_at)),0)/60),shop.offline_cap_minutes)::BIGINT
            * GREATEST(shop.gross-shop.maintenance,0) ELSE 0 END;
        INSERT INTO property_shop_retirements VALUES(shop.id,shop.owner_player_id,shop.purchase_price,income,CURRENT_TIMESTAMP);
        IF shop.purchase_price > 0 THEN
            UPDATE players SET coin_balance=coin_balance+shop.purchase_price,row_version=row_version+1,updated_at=now()
                WHERE id=shop.owner_player_id RETURNING coin_balance INTO after_balance;
            INSERT INTO coin_transactions(player_id,amount,balance_after,reason_type,reason_id)
                VALUES(shop.owner_player_id,shop.purchase_price,after_balance,'REFUND',shop.id);
        END IF;
        IF income > 0 THEN
            UPDATE players SET coin_balance=coin_balance+income,row_version=row_version+1,updated_at=now()
                WHERE id=shop.owner_player_id RETURNING coin_balance INTO after_balance;
            INSERT INTO coin_transactions(player_id,amount,balance_after,reason_type,reason_id,leg_type)
                VALUES(shop.owner_player_id,income,after_balance,'PROPERTY_INCOME',shop.id,'INCOME_CREDIT');
        END IF;
        -- Restore visitors outside before closing access, without erasing decor.
        UPDATE players p SET last_position=presence.return_position,row_version=p.row_version+1,updated_at=now()
            FROM player_space_presence presence JOIN space_instances si ON si.id=presence.space_id
            WHERE p.id=presence.player_id AND si.property_asset_id=shop.id;
        DELETE FROM player_space_presence WHERE space_id IN (SELECT id FROM space_instances WHERE property_asset_id=shop.id);
        UPDATE vehicle_instances SET parked_property_asset_id=NULL,row_version=row_version+1 WHERE parked_property_asset_id=shop.id;
        UPDATE property_instances SET released_at=CURRENT_TIMESTAMP,income_calculated_at=CURRENT_TIMESTAMP WHERE owned_asset_id=shop.id;
        UPDATE owned_assets SET lifecycle_status='BURNED',tradable=FALSE,row_version=row_version+1,updated_at=now() WHERE id=shop.id;
        INSERT INTO asset_transfers(asset_id,from_player_id,to_player_id,transfer_type)
            VALUES(shop.id,shop.owner_player_id,NULL,'SALE');
    END LOOP;
END $$;

UPDATE property_parcels SET sale_status='DISABLED',income_per_minute=0,maintenance_per_minute=0 WHERE property_class='SHOP';
UPDATE property_class_configs SET garage_slots=0,income_per_minute=0,maintenance_per_minute=0 WHERE property_class='SHOP';

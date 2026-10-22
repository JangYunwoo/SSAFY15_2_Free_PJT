-- V53 farming, V54 road races and V55 officetel remain unchanged.
-- Sell the existing farm island as one property. Never create another island or
-- erase historic plots/crops. Refund the superseded separate land purchases.
CREATE TABLE IF NOT EXISTS property_farm_retirements (
    property_asset_id UUID PRIMARY KEY REFERENCES property_instances(owned_asset_id),
    player_id UUID NOT NULL REFERENCES players(id),
    purchase_refund BIGINT NOT NULL,
    income_refund BIGINT NOT NULL,
    cultivation_refund BIGINT NOT NULL,
    retired_at TIMESTAMPTZ NOT NULL
);

DO $$
DECLARE
    farm RECORD;
    earned BIGINT;
    cultivation BIGINT;
    after_balance BIGINT;
BEGIN
    IF EXISTS (SELECT 1 FROM loans l JOIN property_instances pi ON pi.owned_asset_id=l.collateral_asset_id
        JOIN property_parcels pp ON pp.id=pi.parcel_id
        WHERE (pp.property_class='FARMLAND' OR pp.parcel_code LIKE 'FARMISLAND-F%') AND l.status='ACTIVE') THEN
        RAISE EXCEPTION 'Settle superseded farm collateral loans before converting to island ownership';
    END IF;
    FOR farm IN
        SELECT oa.id,oa.owner_player_id,oa.lifecycle_status,pi.purchase_price,pi.income_calculated_at,
            COALESCE(pp.income_per_minute,c.income_per_minute) AS gross,
            COALESCE(pp.maintenance_per_minute,c.maintenance_per_minute) AS maintenance,c.offline_cap_minutes
        FROM owned_assets oa JOIN property_instances pi ON pi.owned_asset_id=oa.id
        JOIN property_parcels pp ON pp.id=pi.parcel_id
        JOIN property_class_configs c ON c.property_class=pp.property_class
        WHERE (pp.property_class='FARMLAND' OR pp.parcel_code LIKE 'FARMISLAND-F%')
          AND pi.released_at IS NULL AND oa.lifecycle_status IN ('ACTIVE','SUSPENDED')
        ORDER BY oa.owner_player_id,oa.id FOR UPDATE OF oa,pi
    LOOP
        PERFORM id FROM players WHERE id=farm.owner_player_id FOR UPDATE;
        earned := CASE WHEN farm.lifecycle_status='ACTIVE' THEN
            LEAST(FLOOR(GREATEST(EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP-farm.income_calculated_at)),0)/60),farm.offline_cap_minutes)::BIGINT
            * GREATEST(farm.gross-farm.maintenance,0) ELSE 0 END;
        -- Restore paid expansion costs and seeds currently planted; harvested
        -- crops and unused seeds stay in the player's existing inventory.
        SELECT COALESCE(-SUM(amount),0) INTO cultivation FROM coin_transactions
            WHERE player_id=farm.owner_player_id AND reason_type='FARM_EXPAND' AND reason_id=farm.id;
        cultivation := cultivation + (SELECT COALESCE(SUM(d.base_price),0)
            FROM farm_plots fp JOIN item_definitions d ON d.code='SEED_'||fp.crop_code
            WHERE fp.property_asset_id=farm.id AND fp.crop_code IS NOT NULL);
        INSERT INTO property_farm_retirements VALUES(farm.id,farm.owner_player_id,farm.purchase_price,earned,cultivation,CURRENT_TIMESTAMP);
        IF farm.purchase_price+cultivation > 0 THEN
            UPDATE players SET coin_balance=coin_balance+farm.purchase_price+cultivation,row_version=row_version+1,updated_at=now()
                WHERE id=farm.owner_player_id RETURNING coin_balance INTO after_balance;
            INSERT INTO coin_transactions(player_id,amount,balance_after,reason_type,reason_id)
                VALUES(farm.owner_player_id,farm.purchase_price+cultivation,after_balance,'REFUND',farm.id);
        END IF;
        IF earned > 0 THEN
            UPDATE players SET coin_balance=coin_balance+earned,row_version=row_version+1,updated_at=now()
                WHERE id=farm.owner_player_id RETURNING coin_balance INTO after_balance;
            INSERT INTO coin_transactions(player_id,amount,balance_after,reason_type,reason_id,leg_type)
                VALUES(farm.owner_player_id,earned,after_balance,'PROPERTY_INCOME',farm.id,'INCOME_CREDIT');
        END IF;
        UPDATE players p SET last_position=presence.return_position,row_version=p.row_version+1,updated_at=now()
            FROM player_space_presence presence JOIN space_instances si ON si.id=presence.space_id
            WHERE p.id=presence.player_id AND si.property_asset_id=farm.id;
        DELETE FROM player_space_presence WHERE space_id IN (SELECT id FROM space_instances WHERE property_asset_id=farm.id);
        UPDATE property_instances SET released_at=CURRENT_TIMESTAMP,income_calculated_at=CURRENT_TIMESTAMP WHERE owned_asset_id=farm.id;
        UPDATE owned_assets SET lifecycle_status='BURNED',tradable=FALSE,row_version=row_version+1,updated_at=now() WHERE id=farm.id;
        INSERT INTO asset_transfers(asset_id,from_player_id,to_player_id,transfer_type)
            VALUES(farm.id,farm.owner_player_id,NULL,'SALE');
    END LOOP;
END $$;

UPDATE property_parcels SET sale_status='DISABLED',income_per_minute=0,maintenance_per_minute=0
    WHERE property_class='FARMLAND' OR parcel_code LIKE 'FARMISLAND-F%';
UPDATE property_class_configs SET display_name='농장섬' WHERE property_class='FARM';

ALTER TABLE property_parcels DROP CONSTRAINT property_parcels_exterior_style_check;
ALTER TABLE property_parcels ADD CONSTRAINT property_parcels_exterior_style_check CHECK
 (exterior_style IN ('LAND','HANOK','COTTAGE','GARAGE','WORKSHOP','SHOP','LOFT','APT_301','APT_302','APT_501','BAKERY','FLORIST','BOOKSHOP',
 'FARM_GARDEN','FARM_RIVER','FARM_FIELD','FARM_ORCHARD','FARM','FARM_ISLAND','OFFICE_601','OFFICE_602'));
ALTER TABLE property_parcels DROP CONSTRAINT ck_property_development;
ALTER TABLE property_parcels ADD CONSTRAINT ck_property_development CHECK (
 (development_stage='LAND' AND property_class='LAND' AND exterior_style='LAND') OR
 (development_stage='LAND' AND property_class='FARMLAND' AND exterior_style LIKE 'FARM_%') OR
 (development_stage='BUILT' AND property_class='FARM' AND exterior_style IN ('FARM','FARM_ISLAND')) OR
 (development_stage='BUILT' AND property_class NOT IN ('LAND','FARMLAND','FARM') AND exterior_style<>'LAND' AND exterior_style NOT LIKE 'FARM_%'));

INSERT INTO property_parcels(id,parcel_code,name,district,property_type,property_class,base_price,sort_order,development_stage,exterior_style,
 income_per_minute,maintenance_per_minute,area_m2,soil_type,water_supply,description,furniture_allowance)
 VALUES('50000000-0000-0000-0000-000000000900','FARMISLAND','농장섬','동쪽 바다','DELUXE','FARM',12000,9,'BUILT','FARM_ISLAND',
 64,16,280,'기존 농장섬 밭 8구역','섬 공용 급수',
 '동쪽 바다에 있는 농장섬 전체를 소유해요. 기존 선착장·광장·밭 8구역을 포함한 섬 하나가 거래 단위예요. 농사 칸은 4칸부터 12칸까지 넓힐 수 있고, 섬 운영 순수익은 분당 48벨이에요.','{}')
 ON CONFLICT(parcel_code) DO NOTHING;

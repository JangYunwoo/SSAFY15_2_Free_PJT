-- vehicle_market_copy_sales
-- Keep historical ownership-transfer trades intact; new purchases mint independent vehicles.
ALTER TABLE vehicle_trades DROP CONSTRAINT vehicle_trades_listing_id_key;
ALTER TABLE vehicle_trades ADD COLUMN purchased_vehicle_asset_id UUID REFERENCES owned_assets(id);
ALTER TABLE vehicle_trades ADD CONSTRAINT ck_vehicle_copy_distinct
    CHECK (purchased_vehicle_asset_id IS NULL OR purchased_vehicle_asset_id <> vehicle_asset_id);
CREATE UNIQUE INDEX uq_vehicle_copy_listing_buyer ON vehicle_trades(listing_id,buyer_player_id)
    WHERE purchased_vehicle_asset_id IS NOT NULL;
CREATE UNIQUE INDEX uq_vehicle_copy_asset ON vehicle_trades(purchased_vehicle_asset_id)
    WHERE purchased_vehicle_asset_id IS NOT NULL;

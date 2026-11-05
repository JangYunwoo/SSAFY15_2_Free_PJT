-- drawn_vehicle_market_asset_type
ALTER TABLE owned_assets DROP CONSTRAINT ck_owned_asset_type;
ALTER TABLE owned_assets ADD CONSTRAINT ck_owned_asset_type CHECK (
    asset_type IN ('VEHICLE', 'PROPERTY', 'GENERATED_ART', 'UNIQUE_FURNITURE', 'UNIQUE_COSMETIC', 'DRAWN_VEHICLE'));

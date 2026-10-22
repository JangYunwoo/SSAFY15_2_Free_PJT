-- Preserve the value and fractional progress earned under the hourly rules.
-- CURRENT_TIMESTAMP is the fixed transaction/cutover instant. Cap before compressing
-- so an old offline interval never becomes a retroactive 60x payout.
UPDATE property_instances pi
SET income_calculated_at = CURRENT_TIMESTAMP - (
    LEAST(EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - pi.income_calculated_at)), c.offline_cap_hours * 3600)
    / 60.0 * INTERVAL '1 second')
FROM property_parcels pp
JOIN property_class_configs c ON c.property_class = pp.property_class
WHERE pi.parcel_id = pp.id
  AND pi.released_at IS NULL
  AND pi.income_calculated_at <= CURRENT_TIMESTAMP;

ALTER TABLE property_class_configs RENAME COLUMN hourly_income TO income_per_minute;
ALTER TABLE property_class_configs RENAME COLUMN hourly_maintenance TO maintenance_per_minute;
ALTER TABLE property_class_configs RENAME COLUMN offline_cap_hours TO offline_cap_minutes;

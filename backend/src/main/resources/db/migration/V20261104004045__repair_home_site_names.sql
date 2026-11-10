UPDATE property_parcels pp
SET name = p.nickname || '의 집'
FROM property_instances pi
JOIN owned_assets oa ON oa.id = pi.owned_asset_id
JOIN players p ON p.id = oa.owner_player_id
WHERE pp.id = pi.parcel_id
  AND pp.parcel_code LIKE 'HOMESITE-%'
  AND pi.released_at IS NULL
  AND pp.name IS DISTINCT FROM p.nickname || '의 집';

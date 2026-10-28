-- Every current operator should have the same non-drawable F1 garage reward.
-- Accounts that already own an active F1 vehicle are intentionally left untouched.
CREATE TEMP TABLE admin_f1_grant ON COMMIT DROP AS
SELECT p.id AS player_id,
       gen_random_uuid() AS asset_id,
       gen_random_uuid() AS operation_id,
       vt.id AS vehicle_template_id,
       vt.template_item_id
  FROM accounts a
  JOIN players p ON p.account_id = a.id
 CROSS JOIN LATERAL (
       SELECT id, template_item_id
         FROM vehicle_templates
        WHERE code = 'seoul-car' AND status = 'ACTIVE'
        ORDER BY version DESC
        LIMIT 1
 ) vt
 WHERE a.role = 'ADMIN'
   AND a.status = 'ACTIVE'
   AND NOT EXISTS (
       SELECT 1
         FROM owned_assets oa
         JOIN vehicle_instances vi ON vi.owned_asset_id = oa.id
        WHERE oa.owner_player_id = p.id
          AND oa.lifecycle_status = 'ACTIVE'
          AND vi.model_code = 'racing-f1'
   );

INSERT INTO racing_rewards
    (player_id, code, kind, ref, label, coins, granted_at)
SELECT player_id, 'admin:f1', 'vehicle', 'racing-f1', '운영자 F1 (섬 차고)', 0, now()
  FROM admin_f1_grant
ON CONFLICT (player_id, code) DO NOTHING;

INSERT INTO business_operations
    (id, actor_player_id, operation_type, idempotency_key, request_hash, status,
     response_status, response_body_json, completed_at)
SELECT operation_id, player_id, 'RACING_REWARD', 'racing-reward-vehicle:admin:f1',
       repeat('0', 64), 'COMMITTED', 201, jsonb_build_object('modelCode', 'racing-f1'), now()
  FROM admin_f1_grant;

INSERT INTO owned_assets
    (id, asset_type, template_item_id, creator_player_id, owner_player_id, lifecycle_status, tradable)
SELECT asset_id, 'VEHICLE', template_item_id, player_id, player_id, 'ACTIVE', FALSE
  FROM admin_f1_grant;

INSERT INTO vehicle_instances
    (owned_asset_id, vehicle_template_id, appearance_kind, model_code)
SELECT asset_id, vehicle_template_id, 'PROCEDURAL', 'racing-f1'
  FROM admin_f1_grant;

INSERT INTO asset_transfers
    (id, asset_id, from_player_id, to_player_id, transfer_type, business_operation_id)
SELECT gen_random_uuid(), asset_id, NULL, player_id, 'CREATE', operation_id
  FROM admin_f1_grant;

INSERT INTO racing_reward_vehicles(player_id, reward_code, owned_asset_id)
SELECT player_id, 'admin:f1', asset_id
  FROM admin_f1_grant;

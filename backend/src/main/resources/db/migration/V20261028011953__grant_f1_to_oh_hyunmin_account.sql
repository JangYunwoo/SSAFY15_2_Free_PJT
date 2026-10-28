-- The demo account was renamed from tst1234 to test1234. Grant the promised
-- non-drawable F1 reward to either identity without depending on racing profile history.
CREATE TEMP TABLE oh_hyunmin_f1_grant ON COMMIT DROP AS
SELECT DISTINCT p.id AS player_id,
       gen_random_uuid() AS asset_id,
       gen_random_uuid() AS operation_id,
       vt.id AS vehicle_template_id,
       vt.template_item_id
  FROM auth_identities ai
  JOIN players p ON p.account_id = ai.account_id
 CROSS JOIN LATERAL (
       SELECT id, template_item_id
         FROM vehicle_templates
        WHERE code = 'seoul-car' AND status = 'ACTIVE'
        ORDER BY version DESC
        LIMIT 1
 ) vt
 WHERE lower(ai.provider_subject) IN ('test1234', 'tst1234')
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
SELECT player_id, 'completion:f1', 'vehicle', 'racing-f1', '레이싱 완주 F1 (섬 차고)', 0, now()
  FROM oh_hyunmin_f1_grant
ON CONFLICT (player_id, code) DO NOTHING;

INSERT INTO business_operations
    (id, actor_player_id, operation_type, idempotency_key, request_hash, status,
     response_status, response_body_json, completed_at)
SELECT operation_id, player_id, 'RACING_REWARD', 'racing-reward-vehicle:completion:f1',
       repeat('0', 64), 'COMMITTED', 201, jsonb_build_object('modelCode', 'racing-f1'), now()
  FROM oh_hyunmin_f1_grant
ON CONFLICT (actor_player_id, operation_type, idempotency_key) DO NOTHING;

INSERT INTO owned_assets
    (id, asset_type, template_item_id, creator_player_id, owner_player_id, lifecycle_status, tradable)
SELECT asset_id, 'VEHICLE', template_item_id, player_id, player_id, 'ACTIVE', FALSE
  FROM oh_hyunmin_f1_grant;

INSERT INTO vehicle_instances
    (owned_asset_id, vehicle_template_id, appearance_kind, model_code)
SELECT asset_id, vehicle_template_id, 'PROCEDURAL', 'racing-f1'
  FROM oh_hyunmin_f1_grant;

INSERT INTO asset_transfers
    (id, asset_id, from_player_id, to_player_id, transfer_type, business_operation_id)
SELECT gen_random_uuid(), asset_id, NULL, player_id, 'CREATE', operation_id
  FROM oh_hyunmin_f1_grant;

INSERT INTO racing_reward_vehicles(player_id, reward_code, owned_asset_id)
SELECT player_id, 'completion:f1', asset_id
  FROM oh_hyunmin_f1_grant
ON CONFLICT (player_id, reward_code) DO NOTHING;

-- Existing ADMIN accounts receive the hidden racing F1 once. Future admin OAuth sign-ins
-- are handled by GitLabAdminAccounts with the same operation key.
INSERT INTO business_operations(id, actor_player_id, operation_type, idempotency_key,
                                request_hash, status, response_status, response_body_json, completed_at)
SELECT gen_random_uuid(), p.id, 'ADMIN_F1_GRANT', 'admin-f1:racing-f1', repeat('0', 64),
       'COMMITTED', 200, jsonb_build_object('modelCode', 'racing-f1'), now()
  FROM players p
  JOIN accounts a ON a.id = p.account_id
 WHERE a.role = 'ADMIN'
   AND NOT EXISTS (
       SELECT 1 FROM player_vehicle_models owned
        WHERE owned.player_id = p.id AND owned.model_code = 'racing-f1'
   )
ON CONFLICT(actor_player_id, operation_type, idempotency_key) DO NOTHING;

INSERT INTO player_vehicle_models(player_id, model_code, price_paid, business_operation_id, purchased_at)
SELECT actor_player_id, 'racing-f1', 0, id, now()
  FROM business_operations
 WHERE operation_type = 'ADMIN_F1_GRANT'
   AND idempotency_key = 'admin-f1:racing-f1'
ON CONFLICT(player_id, model_code) DO NOTHING;

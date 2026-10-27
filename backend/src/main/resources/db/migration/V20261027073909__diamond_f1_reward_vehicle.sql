-- 다이아 F1을 재사용 가능한 성능 모델이 아닌, 차고에서 직접 고르고 타는 독립 차량으로 전환한다.
CREATE TABLE racing_reward_vehicles (
    player_id      UUID        NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    reward_code    VARCHAR(64) NOT NULL,
    owned_asset_id UUID        NOT NULL UNIQUE REFERENCES owned_assets(id),
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, reward_code),
    FOREIGN KEY (player_id, reward_code) REFERENCES racing_rewards(player_id, code) ON DELETE CASCADE
);

CREATE TEMP TABLE diamond_f1_grant ON COMMIT DROP AS
SELECT r.player_id,
       gen_random_uuid() AS asset_id,
       coalesce(pvm.business_operation_id, gen_random_uuid()) AS operation_id,
       (pvm.business_operation_id IS NULL) AS needs_operation,
       vt.id AS vehicle_template_id,
       vt.template_item_id
  FROM racing_rewards r
  LEFT JOIN player_vehicle_models pvm
    ON pvm.player_id = r.player_id AND pvm.model_code = 'racing-f1'
 CROSS JOIN LATERAL (
       SELECT id, template_item_id FROM vehicle_templates
        WHERE code = 'seoul-car' AND status = 'ACTIVE'
        ORDER BY version DESC LIMIT 1
 ) vt
 WHERE r.code = 'promo:diamond'
   AND NOT EXISTS (
       SELECT 1 FROM racing_reward_vehicles rv
        WHERE rv.player_id = r.player_id AND rv.reward_code = r.code
   );

INSERT INTO business_operations
    (id, actor_player_id, operation_type, idempotency_key, request_hash, status,
     response_status, response_body_json, completed_at)
SELECT operation_id, player_id, 'RACING_REWARD', 'racing-reward-vehicle:promo:diamond',
       repeat('0', 64), 'COMMITTED', 201, jsonb_build_object('modelCode', 'racing-f1'), now()
  FROM diamond_f1_grant
 WHERE needs_operation;

INSERT INTO owned_assets
    (id, asset_type, template_item_id, creator_player_id, owner_player_id, lifecycle_status, tradable)
SELECT asset_id, 'VEHICLE', template_item_id, player_id, player_id, 'ACTIVE', FALSE
  FROM diamond_f1_grant;

INSERT INTO vehicle_instances
    (owned_asset_id, vehicle_template_id, appearance_kind, model_code)
SELECT asset_id, vehicle_template_id, 'PROCEDURAL', 'racing-f1'
  FROM diamond_f1_grant;

INSERT INTO asset_transfers
    (id, asset_id, from_player_id, to_player_id, transfer_type, business_operation_id)
SELECT gen_random_uuid(), asset_id, NULL, player_id, 'CREATE', operation_id
  FROM diamond_f1_grant;

INSERT INTO racing_reward_vehicles(player_id, reward_code, owned_asset_id)
SELECT player_id, 'promo:diamond', asset_id FROM diamond_f1_grant;

-- 기존 차에 적용한 F1 스킨은 해제한다. 지급 차량만 racing-f1 차체를 쓸 수 있다.
UPDATE vehicle_instances vi
   SET model_code = NULL
 WHERE vi.model_code = 'racing-f1'
   AND NOT EXISTS (SELECT 1 FROM racing_reward_vehicles rv WHERE rv.owned_asset_id = vi.owned_asset_id);

DELETE FROM player_vehicle_models WHERE model_code = 'racing-f1';

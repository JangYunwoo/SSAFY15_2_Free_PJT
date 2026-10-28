-- Six designated operators. GitLab OAuth itself never grants ADMIN; only this explicit list does.
CREATE TEMP TABLE operator_players ON COMMIT DROP AS
SELECT DISTINCT p.id AS player_id, p.account_id
  FROM players p
 WHERE p.nickname IN (
    '운영-kdyarchive','운영-hy32214','운영-ohm4001',
    '운영-dbsdn653','운영-c2016012','운영-sa051'
 )
    OR EXISTS (
       SELECT 1 FROM auth_identities ai
        WHERE ai.account_id=p.account_id AND ai.provider='GITLAB'
          AND ai.provider_subject IN ('kdyarchive','hy32214','ohm4001','dbsdn653','c2016012','sa051')
    );

UPDATE accounts a SET role='ADMIN', updated_at=now()
 WHERE EXISTS (SELECT 1 FROM operator_players o WHERE o.account_id=a.id);

-- 1,000,000,000 is the product-safe maximum: exact in JavaScript and leaves headroom for reward arithmetic.
WITH balances AS MATERIALIZED (
  SELECT p.id, p.coin_balance AS before_balance
    FROM players p JOIN operator_players o ON o.player_id=p.id
   WHERE p.coin_balance < 1000000000
), raised AS (
  UPDATE players p SET coin_balance=1000000000,row_version=row_version+1,updated_at=now()
   FROM balances b WHERE p.id=b.id RETURNING p.id
)
INSERT INTO coin_transactions(player_id,amount,balance_after,reason_type,leg_type)
SELECT b.id,1000000000-b.before_balance,1000000000,'ADMIN_ADJUSTMENT','PRIMARY'
  FROM balances b JOIN raised r ON r.id=b.id;

-- Highest permanent learning title and the documented fifth racing-experience stage.
INSERT INTO development_xp_accounts(player_id,total_xp,updated_at)
SELECT player_id,2000,now() FROM operator_players
ON CONFLICT(player_id) DO UPDATE SET total_xp=GREATEST(development_xp_accounts.total_xp,2000),updated_at=now();

INSERT INTO racing_xp(player_id,xp,races,wins,updated_at)
SELECT player_id,200,0,0,now() FROM operator_players
ON CONFLICT(player_id) DO UPDATE SET xp=GREATEST(racing_xp.xp,200),updated_at=now();

-- Main story and every published quest appear completed without minting their normal rewards again.
INSERT INTO main_story_progress(player_id,story_version,enrollment_type,status,current_chapter,current_step,completed_at,updated_at)
SELECT player_id,1,'OPT_IN','COMPLETED',6,'COMPLETED',now(),now() FROM operator_players
ON CONFLICT(player_id) DO UPDATE SET status='COMPLETED',current_chapter=6,current_step='COMPLETED',
  consecutive_failures=0,assist_level=0,completed_at=COALESCE(main_story_progress.completed_at,now()),updated_at=now();

UPDATE quest_runs qr
   SET status='CLAIMED',current_count=target_count,claimed_at=COALESCE(claimed_at,now())
 WHERE status IN ('ACCEPTED','IN_PROGRESS','READY_TO_CLAIM')
   AND EXISTS (SELECT 1 FROM operator_players o WHERE o.player_id=qr.player_id);

INSERT INTO quest_runs(player_id,quest_definition_id,attempt_no,status,current_count,target_count,
                       reward_coins_snapshot,content_version_id,claimed_at)
SELECT o.player_id,q.id,
       COALESCE((SELECT max(x.attempt_no)+1 FROM quest_runs x WHERE x.player_id=o.player_id AND x.quest_definition_id=q.id),1),
       'CLAIMED',GREATEST(COALESCE((q.objective_config->>'targetCount')::integer,1),1),
       GREATEST(COALESCE((q.objective_config->>'targetCount')::integer,1),1),q.reward_coins,q.content_version_id,now()
  FROM operator_players o CROSS JOIN quest_definitions q
 WHERE q.status='PUBLISHED'
   AND NOT EXISTS (SELECT 1 FROM quest_runs x WHERE x.player_id=o.player_id AND x.quest_definition_id=q.id AND x.status='CLAIMED');

-- Own every current usable performance model. Business operations preserve ownership provenance.
INSERT INTO business_operations(id,actor_player_id,operation_type,idempotency_key,request_hash,status,
                                response_status,response_body_json,completed_at)
SELECT gen_random_uuid(),o.player_id,'OPERATOR_VEHICLE_GRANT','operator-vehicle:'||v.model_code,
       repeat('0',64),'COMMITTED',200,jsonb_build_object('modelCode',v.model_code),now()
  FROM operator_players o CROSS JOIN vehicle_models v
 WHERE v.status IN ('ACTIVE','HIDDEN')
ON CONFLICT(actor_player_id,operation_type,idempotency_key) DO NOTHING;

INSERT INTO player_vehicle_models(player_id,model_code,price_paid,business_operation_id,purchased_at)
SELECT b.actor_player_id,substring(b.idempotency_key from length('operator-vehicle:')+1),0,b.id,now()
  FROM business_operations b
 WHERE b.operation_type='OPERATOR_VEHICLE_GRANT'
   AND EXISTS (SELECT 1 FROM operator_players o WHERE o.player_id=b.actor_player_id)
ON CONFLICT(player_id,model_code) DO NOTHING;

BEGIN READ ONLY;
SET LOCAL statement_timeout='5s';
SET LOCAL TIME ZONE 'UTC';
WITH bounds AS (
  SELECT now() - interval '10 minutes' AS from_at, now() AS to_at
), targets AS (
  SELECT p.id, p.nickname, c.login_id, c.enabled
  FROM agent_cards c
  JOIN auth_identities ai ON ai.provider='LOCAL' AND ai.provider_subject=c.login_id
  JOIN players p ON p.account_id=ai.account_id
  WHERE c.login_id IN ('agentddf5b910de62','agente30629857ada','agentfae1bb57315c')
), runs AS (
  SELECT a.* FROM agent_action_runs a, bounds b
  WHERE a.player_id IN (SELECT id FROM targets) AND a.selected_at>=b.from_at AND a.selected_at<b.to_at
), actions AS (
  SELECT player_id,activity,source,status,count(*) AS samples,
    round(avg(extract(epoch FROM (finished_at-started_at))) FILTER (WHERE status='DONE')::numeric,2) AS mean_done_seconds,
    min(started_at) AS first_started_at,max(finished_at) AS last_finished_at
  FROM runs GROUP BY player_id,activity,source,status
), decisions AS (
  SELECT player_id,decided_by,policy_source,reason_code,count(*) AS samples
  FROM agent_decisions a,bounds b WHERE player_id IN (SELECT id FROM targets) AND created_at>=b.from_at AND created_at<b.to_at
  GROUP BY player_id,decided_by,policy_source,reason_code
), heartbeat AS (
  SELECT DISTINCT ON (player_id) player_id,activity,state,place,at
  FROM agent_heartbeats WHERE player_id IN (SELECT id FROM targets) ORDER BY player_id,at DESC
), homes AS (
  SELECT a.owner_player_id AS player_id,p.property_class,count(*) AS samples
  FROM owned_assets a JOIN property_instances i ON i.owned_asset_id=a.id JOIN property_parcels p ON p.id=i.parcel_id
  WHERE a.owner_player_id IN (SELECT id FROM targets) AND a.lifecycle_status='ACTIVE'
  GROUP BY a.owner_player_id,p.property_class
), goals AS (
  SELECT player_id,kind,status,count(*) AS samples FROM agent_goals WHERE player_id IN (SELECT id FROM targets)
  GROUP BY player_id,kind,status
), overlap_counts AS (
  SELECT a.player_id,count(*) AS pairs FROM runs a JOIN runs b ON a.player_id=b.player_id AND a.id<b.id
  CROSS JOIN bounds w
  WHERE a.started_at<LEAST(COALESCE(b.finished_at,w.to_at),w.to_at)
    AND b.started_at<LEAST(COALESCE(a.finished_at,w.to_at),w.to_at)
  GROUP BY a.player_id
)
SELECT json_build_object(
  'schema','agent-presentation-observation-v1','sampling','retrospective-selected-at-window',
  'window',(SELECT row_to_json(b) FROM bounds b),
  'targets',COALESCE((SELECT json_agg(t ORDER BY t.nickname) FROM targets t),'[]'::json),
  'actions',COALESCE((SELECT json_agg(a ORDER BY a.player_id,a.activity,a.status) FROM actions a),'[]'::json),
  'decisions',COALESCE((SELECT json_agg(d ORDER BY d.player_id,d.reason_code) FROM decisions d),'[]'::json),
  'heartbeat',COALESCE((SELECT json_agg(h ORDER BY h.player_id) FROM heartbeat h),'[]'::json),
  'ownedPropertyClasses',COALESCE((SELECT json_agg(h ORDER BY h.player_id,h.property_class) FROM homes h),'[]'::json),
  'goals',COALESCE((SELECT json_agg(g ORDER BY g.player_id,g.kind,g.status) FROM goals g),'[]'::json),
  'overlappingSelectedRuns',COALESCE((SELECT json_agg(o ORDER BY o.player_id) FROM overlap_counts o),'[]'::json)
);
COMMIT;

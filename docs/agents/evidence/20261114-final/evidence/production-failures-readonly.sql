BEGIN READ ONLY;
SET LOCAL statement_timeout='5s';
SET LOCAL TIME ZONE 'UTC';
SELECT COALESCE(json_agg(x),'[]'::json) FROM (
 SELECT player_id,activity,source,status,failure_code,failure_class,evidence_level,started_at,finished_at
 FROM agent_action_runs WHERE player_id IN ('05335054-6ac0-4bea-8fe0-8c0b7ca38ab0','25964b26-6f15-4dcd-8a58-181791b5e00e','c5e4aaf7-c7c6-4a7a-95e3-65be9bd6add7')
 AND selected_at>='2026-11-14T00:04:25.585510Z' AND selected_at<'2026-11-14T00:14:25.585510Z' AND status<>'DONE' ORDER BY player_id,started_at
) x;
COMMIT;

\set since '''' :since ''''
\echo == 행동별 (끝난 것만)
SELECT activity, count(*) AS tries,
  count(*) FILTER (WHERE status='DONE') AS ok,
  count(*) FILTER (WHERE status='FAILED') AS fail,
  count(*) FILTER (WHERE status='CANCELLED') AS cancel,
  round(100.0*count(*) FILTER (WHERE status='DONE')/NULLIF(count(*) FILTER (WHERE status IN ('DONE','FAILED')),0),1) AS ok_pct,
  round(percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM finished_at-selected_at)) FILTER (WHERE status='DONE')::numeric,1) AS p50_s,
  round(percentile_cont(0.95) WITHIN GROUP (ORDER BY extract(epoch FROM finished_at-selected_at)) FILTER (WHERE status='DONE')::numeric,1) AS p95_s
FROM agent_action_runs WHERE selected_at >= :since AND status IN ('DONE','FAILED','CANCELLED')
GROUP BY 1 ORDER BY tries DESC;
\echo == 실패 코드
SELECT failure_code, count(*) FROM agent_action_runs WHERE selected_at >= :since AND status='FAILED' GROUP BY 1 ORDER BY 2 DESC LIMIT 12;
\echo == 전체
SELECT count(*) AS tries, count(*) FILTER (WHERE status='DONE') AS ok, count(*) FILTER (WHERE status='FAILED') AS fail,
 round(100.0*count(*) FILTER (WHERE status='DONE')/NULLIF(count(*) FILTER (WHERE status IN ('DONE','FAILED')),0),1) AS ok_pct
FROM agent_action_runs WHERE selected_at >= :since AND status IN ('DONE','FAILED','CANCELLED');
\echo == 실패 뒤 자동 복구 (recovered_from 으로 이어진 다음 행동)
SELECT count(*) AS recoveries, count(*) FILTER (WHERE status='DONE') AS recovered_ok,
 round(100.0*count(*) FILTER (WHERE status='DONE')/NULLIF(count(*) FILTER (WHERE status IN ('DONE','FAILED')),0),1) AS recover_pct
FROM agent_action_runs WHERE selected_at >= :since AND recovered_from IS NOT NULL AND status IN ('DONE','FAILED','CANCELLED');
\echo == 막힘 (하트비트): 5초 이상 막힘 보고 에이전트·횟수
SELECT count(*) AS stuck_beats, count(DISTINCT player_id) AS agents, max(stuck_seconds) AS max_s FROM agent_heartbeats WHERE at >= :since AND stuck_reason IS NOT NULL;
\echo == 이동 수단 하트비트
SELECT travel_mode, travel_phase, count(*) FROM agent_heartbeats WHERE at >= :since AND travel_mode IS NOT NULL GROUP BY 1,2 ORDER BY 3 DESC;

#!/usr/bin/env node
// 결과 JSON 을 표 한 줄로: node performance/run/report.mjs results/load/before-high [...]
import { readFileSync, existsSync } from 'node:fs';
const f = (v, d = 1) => (v === undefined || v === null || Number.isNaN(v) ? '미측정' : Number(v).toFixed(d));
for (const base of process.argv.slice(2)) {
  const s = JSON.parse(readFileSync(`${base}.summary.json`, 'utf8'));
  const r = existsSync(`${base}.resources.json`) ? JSON.parse(readFileSync(`${base}.resources.json`, 'utf8')) : {};
  const m = s.metrics, d = m.http_req_duration?.values, sec = s.durationSeconds;
  console.log(`\n## ${base}  (${f(sec, 0)}s)`);
  if (d) console.log(`HTTP  reqs=${m.http_reqs.values.count} rps=${f(m.http_reqs.values.rate)} avg=${f(d.avg)} med=${f(d.med)} p90=${f(d['p(90)'])} p95=${f(d['p(95)'])} p99=${f(d['p(99)'])} max=${f(d.max)} fail=${f(m.http_req_failed.values.rate * 100, 2)}%` +
    (m.biz_tx ? ` tps=${f(m.biz_tx.values.rate, 2)} bizOk=${f(m.biz_ok.values.rate * 100, 2)}%` : '') + (m.rate_limited_429 ? ` 429=${m.rate_limited_429.values.count}` : ''));
  const g = (k) => r[k] ? `${f(r[k].avg, 2)}/${f(r[k].max, 2)}` : '미측정';
  console.log(`RES(avg/max) cpu=${g('process_cpu')} sysCpu=${g('system_cpu')} heapMB=${g('heap_used_mb')} threads=${g('threads_live')} dbActive=${g('db_active')} dbPending=${g('db_pending')} tomcatBusy=${g('tomcat_busy')} pgActive=${g('pg_active')} gcMaxMs=${g('gc_pause_max_ms')} gcCount=${r.gc_pause_count ? r.gc_pause_count.last - r.gc_pause_count.first : '미측정'} wsIsland=${g('ws_island')} tickMaxMs=${g('island_tick_time_max_ms')}`);
  const dl = (k) => (r[k] ? r[k].last - r[k].first : NaN);
  if (r.db_usage_count && dl('http_server_count') > 0) {
    const n = dl('http_server_count');
    console.log(`DB/요청  연결대여=${f(dl('db_usage_count') / n, 2)}회 트랜잭션=${f(dl('pg_xact_total') / n, 2)}개 대여1회보유=${f(dl('db_usage_total_ms') / dl('db_usage_count'), 2)}ms 대여1회대기=${f(dl('db_acquire_total_ms') / dl('db_acquire_count'), 2)}ms idleInTx=${g('pg_idle_in_tx')} pgConn=${g('pg_connections')}`);
  }
  const rows = Object.entries(m).filter(([k]) => /^http_req_duration\{name:/.test(k)).map(([k, v]) => [k.slice(23, -1), m[`http_reqs{name:${k.slice(23, -1)}}`]?.values.count ?? '', v.values]);
  rows.sort((a, b) => (b[2]['p(95)'] || 0) - (a[2]['p(95)'] || 0));
  for (const [n, c, v] of rows.slice(0, Number(process.env.TOP || 8))) console.log(`  ${n.padEnd(26)} n=${String(c).padStart(5)} avg=${f(v.avg).padStart(7)} p95=${f(v['p(95)']).padStart(7)} p99=${f(v['p(99)']).padStart(7)} max=${f(v.max).padStart(7)}`);
  for (const [k, v] of Object.entries(m)) if (/^(ws_|npc_|eco_)/.test(k)) {
    const x = v.values;
    console.log(`  ${k.padEnd(40)} ` + (v.type === 'trend' ? `avg=${f(x.avg)} med=${f(x.med)} p95=${f(x['p(95)'])} p99=${f(x['p(99)'])} max=${f(x.max)}` : v.type === 'rate' ? `rate=${f(x.rate * 100, 2)}% (${x.passes}/${x.passes + x.fails})` : `count=${x.count} ${f(x.rate, 2)}/s`));
  }
}

#!/usr/bin/env node
// 측정 중 서버 자원 표본: actuator metrics(CPU · heap · GC · 스레드 · DB pool · WebSocket · tick) + PostgreSQL 연결 수.
// 2초마다 CSV 한 줄, 멈춤 파일(<out>.stop)이 생기면 요약 JSON 을 쓰고 끝난다.
// actuator metrics 는 프록시 헤더(X-Forwarded-For)가 없는 로컬 요청에만 열려 있다.
//   node performance/run/sample.mjs --base http://localhost:18080 --out results/x.resources [--pg seoulisland-postgres --db seoulisland_k6]
import { writeFileSync, appendFileSync, existsSync, rmSync } from 'node:fs';
import { execFile } from 'node:child_process';

const arg = (n, d) => {
  const i = process.argv.indexOf(`--${n}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const BASE = arg('base', 'http://localhost:18080');
const OUT = arg('out', 'resources');
const PG = arg('pg', 'seoulisland-postgres');
const DB = arg('db', 'seoulisland_k6');
const EVERY = Number(arg('every', 2000));

// [열 이름, metric 이름, 통계, 태그, 곱할 값]
const METRICS = [
  ['process_cpu', 'process.cpu.usage', 'VALUE'],
  ['system_cpu', 'system.cpu.usage', 'VALUE'],
  ['heap_used_mb', 'jvm.memory.used', 'VALUE', 'area:heap', 1 / 1048576],
  ['threads_live', 'jvm.threads.live', 'VALUE'],
  ['gc_pause_count', 'jvm.gc.pause', 'COUNT'],
  ['gc_pause_total_ms', 'jvm.gc.pause', 'TOTAL_TIME', null, 1000],
  ['gc_pause_max_ms', 'jvm.gc.pause', 'MAX', null, 1000],
  ['db_active', 'hikaricp.connections.active', 'VALUE'],
  ['db_pending', 'hikaricp.connections.pending', 'VALUE'],
  ['db_acquire_max_ms', 'hikaricp.connections.acquire', 'MAX', null, 1000],
  // 누적값: (마지막 - 처음)으로 '요청 1건당 연결을 몇 번 빌렸나 · 한 번에 얼마나 쥐고 있었나 · 얼마나 기다렸나'를 구한다
  ['db_acquire_count', 'hikaricp.connections.acquire', 'COUNT'],
  ['db_acquire_total_ms', 'hikaricp.connections.acquire', 'TOTAL_TIME', null, 1000],
  ['db_usage_count', 'hikaricp.connections.usage', 'COUNT'],
  ['db_usage_total_ms', 'hikaricp.connections.usage', 'TOTAL_TIME', null, 1000],
  ['tomcat_busy', 'tomcat.threads.busy', 'VALUE'],
  ['ws_island', 'ws.connections', 'VALUE', 'endpoint:island'],
  ['island_tick_time_max_ms', 'tick.time', 'MAX', 'game:island', 1000],
  ['island_tick_lag_max_ms', 'tick.lag', 'MAX', 'game:island', 1000],
  ['ws_sent_bytes', 'ws.sent.bytes', 'COUNT', 'game:island'],
  ['ws_send_failed', 'ws.send.failed', 'COUNT'],
  ['http_server_count', 'http.server.requests', 'COUNT'],
];

async function metric([, name, stat, tag, scale]) {
  try {
    const res = await fetch(`${BASE}/actuator/metrics/${name}${tag ? `?tag=${tag}` : ''}`, { signal: AbortSignal.timeout(1500) });
    if (!res.ok) return '';
    const m = (await res.json()).measurements.find((x) => x.statistic === stat);
    return m ? +(m.value * (scale || 1)).toFixed(3) : '';
  } catch {
    return '';
  }
}

const PG_SQL = `SELECT count(*) FILTER (WHERE state='active') || ',' || count(*) || ',' || count(*) FILTER (WHERE wait_event_type='Lock') || ',' || count(*) FILTER (WHERE state LIKE 'idle in transaction%') || ',' || (SELECT xact_commit + xact_rollback FROM pg_stat_database WHERE datname='${DB}') FROM pg_stat_activity WHERE datname='${DB}' AND pid <> pg_backend_pid()`;
const pgActive = () => new Promise((resolve) => {
  execFile('docker', ['exec', PG, 'psql', '-Atq', '-U', 'seoulisland', '-d', DB, '-c', PG_SQL], { timeout: 1800 },
    (err, out) => resolve(err ? ',,,,' : out.trim()));
});

const cols = ['t', ...METRICS.map((m) => m[0]), 'pg_active', 'pg_connections', 'pg_lock_waiting', 'pg_idle_in_tx', 'pg_xact_total'];
writeFileSync(`${OUT}.csv`, `${cols.join(',')}\n`);
const rows = [];
const t0 = Date.now();

async function tick() {
  const [vals, pg] = await Promise.all([Promise.all(METRICS.map(metric)), pgActive()]);
  const row = [((Date.now() - t0) / 1000).toFixed(1), ...vals, ...pg.split(',')];
  rows.push(row);
  appendFileSync(`${OUT}.csv`, `${row.join(',')}\n`);
}

function finish() {
  const summary = { samples: rows.length, everyMs: EVERY };
  cols.slice(1).forEach((c, i) => {
    const nums = rows.map((r) => r[i + 1]).filter((x) => x !== '' && x !== undefined).map(Number).filter(Number.isFinite);
    summary[c] = nums.length
      ? { avg: +(nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(3), max: Math.max(...nums), first: nums[0], last: nums[nums.length - 1] }
      : null;
  });
  writeFileSync(`${OUT}.json`, JSON.stringify(summary, null, 2));
  process.exit(0);
}

const STOP = `${OUT}.stop`;
for (;;) {
  if (existsSync(STOP)) {
    rmSync(STOP);
    finish();
  }
  const started = Date.now();
  await tick();
  await new Promise((r) => setTimeout(r, Math.max(100, EVERY - (Date.now() - started))));
}

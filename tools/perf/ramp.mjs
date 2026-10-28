// ============================================================
//  섬 한계 찾기 (단계 부하) — EC2 섬에 봇 묶음을 하나씩 더해 가며 언제 버거워지는지 본다
//
//  1) 굵게: --step 명씩 올린다 (기본 50). 단계마다 --hold 초 머물며 15초마다 서버 · 봇 숫자를 잰다
//  2) "문제" 가 1분(표본 4개) 넘게 이어지면 그 단계를 빼고, 마지막으로 괜찮았던 인원부터 --fine 명씩 (기본 10) 다시 올린다
//  3) 다시 문제가 나온 바로 아래 인원 = 한계. 모든 봇을 내보내고 끝
//  아주 나쁘면 (API 3초 · 봇 state/s 3 아래 · 서버가 끊음) 바로 모두 멈춘다
//
//  문제 = 섬 tick 처리 p99 > 100ms (0.1초 tick 을 못 맞춤) · tick 지연 p99 > 200ms · 서버 CPU > 90% · API > 1초
//         · 가장 느린 봇 묶음 state/s < 5 (화면이 뚝뚝 끊김) · 서버가 끊은 소켓이 늘어남
//
//  봇 묶음 하나 = loadtest.mjs (realtime.mjs) 프로세스 하나. --stop-file 로 하나씩 정상 종료(결과 JSON 남김)
//  사용: node tools/perf/ramp.mjs --base https://k15b206.p.ssafy.io --metrics-base http://localhost:18090 \
//          --max 2000 --out docs/perf/results/ec2/ramp-YYYYMMDD
//  계정: 이미 있는 봇 (--reuse ec2n:50:1,ec2m:48:51 = 접두어:수:닉네임 시작) 먼저, 그다음 --new-prefix 로 새로 만든다
// ============================================================
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, appendFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1]?.startsWith('--') || all[i + 1] === undefined ? 'true' : all[i + 1]]);
  return acc;
}, []));
const BASE = args.base ?? 'https://k15b206.p.ssafy.io';
// 배포(blue/green)로 서버가 바뀌어도 읽게 둘 다: 쉼표로 여러 주소, 응답하는 쪽을 씀
const METRICS = String(args['metrics-base'] ?? 'http://localhost:18091,http://localhost:18092').split(',');
const STEP = Number(args.step ?? 50);
const FINE = Number(args.fine ?? 10);
const HOLD_S = Number(args.hold ?? 150);
const MAX = Number(args.max ?? 2000);
const OUT = args.out ?? `docs/perf/results/ec2/ramp-${new Date().toISOString().slice(0, 10)}`;
const NEW_PREFIX = args['new-prefix'] ?? 'ec2p';
const NEW_NAME_FROM = Number(args['new-name-from'] ?? 201);
const REUSE = String(args.reuse ?? 'ec2n:50:1,ec2m:48:51,ec2k:50:101,ec2j:50:151')
  .split(',').filter(Boolean).map((x) => { const [prefix, n, from] = x.split(':'); return { prefix, n: +n, from: +from }; });
const LIMITS = { tickTime: 0.1, tickLag: 0.2, cpu: 0.9, api: 1, state: 5 };
const BAD_RUN = 4; // 15초 × 4 = 1분 넘게 이어지면 문제
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hms = () => new Date().toTimeString().slice(0, 8);
mkdirSync(OUT, { recursive: true });
const CSV = join(OUT, 'ramp.csv');
writeFileSync(CSV, 'time,target,online,tickTimeP99ms,tickLagP99ms,sysCpu,jvmCpu,heapMB,apiMs,minState,closed,bad,why\n');
const log = (s) => { console.log(`${hms()} ${s}`); appendFileSync(join(OUT, 'ramp.log'), `${hms()} ${s}\n`); };

// ---------- 봇 묶음 ----------
const batches = []; // { label, n, proc, state, closed, stop }
let reuseAt = 0, newOffset = 0;
function nextAccounts(n) {
  // 이미 있는 계정 묶음을 통째로 먼저 (그 수만큼), 다 쓰면 새 접두어
  if (reuseAt < REUSE.length && REUSE[reuseAt].n <= n) return { ...REUSE[reuseAt++], idFrom: 0 };
  const a = { prefix: NEW_PREFIX, n, from: NEW_NAME_FROM + newOffset, idFrom: newOffset };
  newOffset += n;
  return a;
}
function launch(n) {
  const a = nextAccounts(n);
  const label = `ramp-${a.prefix}-${a.idFrom}-${a.n}`;
  const stop = join(OUT, `${label}.stop`);
  const proc = spawn(process.execPath, ['tools/perf/loadtest.mjs', '--base', BASE, '--scenario', 'A', '--users', String(a.n),
    '--duration', '14400', '--warmup', '10', '--moving', '1', '--spread', 'clusters', '--proto', 'v2',
    '--bot-prefix', a.prefix, '--id-from', String(a.idFrom), '--bot-name', 'bot', '--bot-from', String(a.from),
    '--login-per-min', '600', '--live', '--no-metrics', '--stop-file', stop,
    '--label', label, '--out', join(OUT, `${label}.json`)], { stdio: ['ignore', 'pipe', 'pipe'] });
  const b = { label, n: a.n, proc, state: null, closed: 0, stop, done: false };
  const onLine = (buf) => {
    appendFileSync(join(OUT, `${label}.log`), buf);
    for (const m of String(buf).matchAll(/state\/s=([\d.]+) closed=(\d+)/g)) { b.state = +m[1]; b.closed = +m[2]; }
  };
  proc.stdout.on('data', onLine); proc.stderr.on('data', onLine);
  proc.on('exit', () => { b.done = true; });
  batches.push(b);
  log(`+ ${label} (봇 ${a.n}명 · 닉네임 bot${a.from}~)`);
  return b;
}
async function retire(b) {
  writeFileSync(b.stop, 'stop');
  log(`- ${b.label} 내보내는 중`);
  for (let i = 0; i < 60 && !b.done; i++) await sleep(1000);
  if (!b.done) b.proc.kill();
  batches.splice(batches.indexOf(b), 1);
}
const botsUp = () => batches.reduce((s, b) => s + b.n, 0);

// ---------- 재기 ----------
let cookie = '';
async function login() {
  const r = await fetch(`${BASE}/api/v1/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ loginId: `${REUSE[0]?.prefix ?? NEW_PREFIX}r0`, password: 'perf-password-1' }) });
  cookie = (r.headers.getSetCookie?.() ?? []).map((x) => x.split(';')[0]).join('; ');
  await r.text();
}
async function metric(name, tags = {}, retried = false) {
  const q = Object.entries(tags).map(([k, v]) => `tag=${encodeURIComponent(`${k}:${v}`)}`).join('&');
  for (const base of METRICS) {
    const r = await fetch(`${base}/actuator/metrics/${name}${q ? '?' + q : ''}`, { headers: { Cookie: cookie }, signal: AbortSignal.timeout(5000) }).catch(() => null);
    if (r?.status === 401 && !retried) { await r.text(); await login(); return metric(name, tags, true); }
    if (!r || !r.ok || !String(r.headers.get('content-type')).includes('json')) { await r?.text().catch(() => { }); continue; }
    const j = await r.json();
    return Object.fromEntries((j.measurements ?? []).map((m) => [m.statistic, m.value]));
  }
  return null;
}
let lastClosed = 0;
async function measure(target) {
  const t0 = performance.now();
  const island = await fetch(`${BASE}/api/island`).then((r) => r.json()).catch(() => null);
  const apiMs = performance.now() - t0;
  const [time, lag, sys, jvm, heap] = await Promise.all([
    metric('tick.time.percentile', { game: 'island', phi: '0.99' }), metric('tick.lag.percentile', { game: 'island', phi: '0.99' }),
    metric('system.cpu.usage'), metric('process.cpu.usage'), metric('jvm.memory.used', { area: 'heap' })]);
  const live = batches.filter((b) => b.state != null);
  const minState = live.length ? Math.min(...live.map((b) => b.state)) : null;
  const closed = batches.reduce((s, b) => s + b.closed, 0);
  const row = { target, online: island?.online ?? null, tickTime: time?.VALUE ?? null, tickLag: lag?.VALUE ?? null,
    sys: sys?.VALUE ?? null, jvm: jvm?.VALUE ?? null, heapMB: heap?.VALUE != null ? heap.VALUE / 1048576 : null, apiMs, minState, closed };
  const why = [];
  if (row.tickTime > LIMITS.tickTime) why.push(`tick처리 ${(row.tickTime * 1000).toFixed(0)}ms`);
  if (row.tickLag > LIMITS.tickLag) why.push(`tick지연 ${(row.tickLag * 1000).toFixed(0)}ms`);
  if (row.sys > LIMITS.cpu) why.push(`CPU ${(row.sys * 100).toFixed(0)}%`);
  if (apiMs > LIMITS.api * 1000) why.push(`API ${apiMs.toFixed(0)}ms`);
  if (minState != null && minState < LIMITS.state) why.push(`봇 state/s ${minState}`);
  if (closed > lastClosed) why.push(`서버가 끊음 +${closed - lastClosed}`);
  // 배포 전환: 섬 인원이 한꺼번에 빠지고 (새 서버) 서버 지표가 비거나 리셋 → 한계가 아님
  row.deploy = row.online != null && row.online < (target + baseline) * 0.5 && closed - lastClosed >= Math.max(5, target * 0.5);
  row.severe = apiMs > 3000 || (minState != null && minState < 3) || closed - lastClosed >= 10;
  lastClosed = closed;
  row.bad = why.length > 0; row.why = why.join(' · ');
  const f = (v, k = 1) => (v == null ? '' : (v * k).toFixed(1));
  appendFileSync(CSV, `${hms()},${target},${row.online ?? ''},${f(row.tickTime, 1000)},${f(row.tickLag, 1000)},${f(row.sys, 100)},${f(row.jvm, 100)},${f(row.heapMB)},${apiMs.toFixed(0)},${minState ?? ''},${closed},${row.bad ? 1 : 0},${row.why}\n`);
  log(`  [${target}] 섬 ${row.online} · tick처리 ${f(row.tickTime, 1000)}ms · 지연 ${f(row.tickLag, 1000)}ms · CPU ${f(row.sys, 100)}% · API ${apiMs.toFixed(0)}ms · 봇 state/s 최저 ${minState ?? '-'}${row.bad ? ` ⚠ ${row.why}` : ''}`);
  return row;
}

// 한 단계: 봇이 다 들어올 때까지 기다린 뒤 HOLD 동안 잰다 → 'ok' | 'bad' | 'severe'
async function holdAt(target) {
  const want = target + baseline;
  for (let i = 0; i < 40; i++) { // 들어오기 최대 10분
    const n = await fetch(`${BASE}/api/island`).then((r) => r.json()).then((j) => j.online).catch(() => 0);
    if (n >= want - Math.max(2, target * 0.02)) break;
    await sleep(15000);
  }
  await sleep(30000); // 들어오는 순간의 튐은 빼고
  let run = 0;
  const until = Date.now() + HOLD_S * 1000;
  while (Date.now() < until) {
    const row = await measure(target);
    if (row.deploy) return { result: 'deploy', why: `섬 인원 ${row.online} · 끊김 ${row.why} → 배포 전환으로 보임` };
    if (row.severe) return { result: 'severe', why: row.why };
    run = row.bad ? run + 1 : 0;
    if (run >= BAD_RUN) return { result: 'bad', why: row.why };
    await sleep(15000);
  }
  return { result: 'ok' };
}

// ---------- 실행 ----------
await login();
const baseline = await fetch(`${BASE}/api/island`).then((r) => r.json()).then((j) => j.online).catch(() => 0);
log(`시작: 섬에 사람 ${baseline}명 (봇 아님) · 굵게 ${STEP} · 가늘게 ${FINE} · 단계마다 ${HOLD_S}초 · 최대 ${MAX}`);
let lastGood = 0, limit = null, stopWhy = '', interrupted = '';
const finish = async () => { for (const b of [...batches].reverse()) await retire(b); };
process.on('SIGINT', async () => { log('Ctrl+C: 모두 내보냄'); await finish(); process.exit(1); });

// 1) 굵게
let failedAt = null;
while (botsUp() < MAX) {
  let add = STEP;
  while (add > 0) { const b = launch(Math.min(add, STEP)); add -= b.n; }
  const target = botsUp();
  const r = await holdAt(target);
  log(`= ${target}명: ${r.result}${r.why ? ` (${r.why})` : ''}`);
  if (r.result === 'ok') { lastGood = target; continue; }
  if (r.result === 'deploy') { interrupted = r.why; break; }
  failedAt = target; stopWhy = r.why;
  if (r.result === 'severe') { limit = lastGood; break; }
  // 2) 문제 → 그 단계를 빼고 가늘게
  while (botsUp() > lastGood) await retire(batches.at(-1));
  log(`2분 쉬며 서버 지표가 내려오길 기다림 (p99 창이 약 2분)`);
  await sleep(150000);
  while (botsUp() + FINE < failedAt) {
    launch(FINE);
    const t = botsUp();
    const f = await holdAt(t);
    log(`= ${t}명: ${f.result}${f.why ? ` (${f.why})` : ''}`);
    if (f.result === 'deploy') { interrupted = f.why; break; }
    if (f.result !== 'ok') { failedAt = t; stopWhy = f.why; break; }
    lastGood = t;
  }
  limit = lastGood;
  break;
}
if (interrupted) { limit = null; log(`중단: ${interrupted} — 한계가 아님. 봇 ${lastGood}명까지는 괜찮았음`); }
else if (limit == null) { limit = lastGood; stopWhy = `최대 ${MAX}명까지 문제 없음`; }
if (!interrupted) log(`결과: 봇 ${limit}명까지 괜찮음${failedAt ? ` · ${failedAt}명에서 문제 (${stopWhy})` : ''} (섬 실제 인원 = 봇 + 사람 ${baseline})`);
writeFileSync(join(OUT, 'result.json'), JSON.stringify({ at: new Date().toISOString(), baseline, step: STEP, fine: FINE, holdS: HOLD_S, limits: LIMITS, interrupted: interrupted || null, lastGoodBots: interrupted ? lastGood : limit, failedAtBots: failedAt, why: stopWhy }, null, 2));
await finish();
log('끝: 모든 봇 내보냄');

// ============================================================
//  이벤트 부하 실험 A (docs/perf/EC2-이벤트부하-실험설계.md) — 봇은 한 번만 올리고, 인원마다 섬 tick 일꾼 수만 바꿔 가며 잰다
//
//  E: 이벤트 봇(--event)을 --from 명부터 --step 명씩 올림. 인원마다 일꾼 1 · 2 · 3 · 4 를 차례로 (/actuator/islandtuning, 재시작 없음)
//     바꾼 뒤 10초 쉬고 기록을 비우고 60초 잼 (섬 tick 처리 p50/p95/p99/max · 100ms 넘은 tick 수 · 서버 CPU · 봇 state/s · 채팅)
//     tick p99 > 100ms 인 일꾼 수는 그 위 인원에서 뺌. 모두 빠지거나, CPU > 90% 거나, 아주 나쁘면 E 를 끝냄
//  G: E 에서 고른 일꾼 수로 섬 --g-island 명 + 배틀로얄 연습방 0 → 2 → 4 → 8 개 (방마다 봇 1 + 서버 AI 7). 단계마다 --g-hold 초
//  끝: 모든 봇 내보냄, 일꾼 수 = 고른 수 · 정원 = --final-max 로 되돌림 (재시작하면 설정값으로 돌아감)
//
//  사용: node tools/perf/ramp-workers.mjs --out docs/perf/results/ec2/event-YYYY-MM-DD
//  전제: 운영자 PC 에서 SSH 터널 18091 → 8081 · 18092 → 8082
// ============================================================
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1]?.startsWith('--') || all[i + 1] === undefined ? 'true' : all[i + 1]]);
  return acc;
}, []));
const BASE = args.base ?? 'https://k15b206.p.ssafy.io';
const TUNNELS = String(args['metrics-base'] ?? 'http://localhost:18091,http://localhost:18092').split(',');
const FROM = Number(args.from ?? 200);
const STEP = Number(args.step ?? 50);
const MAX = Number(args.max ?? 800);
const WORKERS = String(args.workers ?? '1,2,3,4').split(',').map(Number);
const SETTLE_S = Number(args.settle ?? 10);
const MEASURE_S = Number(args.measure ?? 60);
const G_ISLAND = Number(args['g-island'] ?? 300);
const G_ROOMS = String(args['g-rooms'] ?? '0,2,4,8').split(',').map(Number);
const G_HOLD_S = Number(args['g-hold'] ?? 120);
const FINAL_MAX = Number(args['final-max'] ?? 300);
const NO_CHAT = args['no-chat'] === 'true';
const OUT = args.out ?? `docs/perf/results/ec2/event-${new Date().toISOString().slice(0, 10)}`;
const LIMIT = { tickP99: 100, cpu: 0.9, api: 1000, state: 5, chatP95: 3000 };
// 이미 있는 봇 계정 (접두어:수:닉네임 시작). 그 뒤는 ec2p 를 이어서 (ec2p 0~211 은 이미 있음 → 그 뒤는 새로 가입)
const REUSE = [['ec2n', 50, 1], ['ec2m', 48, 51], ['ec2k', 50, 101], ['ec2j', 50, 151]];
const P_EXISTING = 212;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hms = () => new Date().toTimeString().slice(0, 8);
mkdirSync(OUT, { recursive: true });
const log = (s) => { console.log(`${hms()} ${s}`); appendFileSync(join(OUT, 'run.log'), `${hms()} ${s}\n`); };
const CSV = join(OUT, 'measure.csv');
writeFileSync(CSV, 'time,phase,bots,battleRooms,workers,joined,ticks,tickP50,tickP95,tickP99,tickMax,over100,sysCpu,jvmCpu,apiMs,minState,chatP95,muted,closed,battleMsgsPerRoom,ok,why\n');

// ---------- 봇 묶음 (loadtest.mjs 프로세스) ----------
const batches = [];
let reuseAt = 0, pNext = 0;
function launch(n, extra = []) {
  let prefix, idFrom = 0, from, lpm = 50;
  if (reuseAt < REUSE.length && REUSE[reuseAt][1] <= n) [prefix, n, from] = REUSE[reuseAt++];
  else { prefix = 'ec2p'; idFrom = pNext; from = 201 + pNext; pNext += n; if (pNext > P_EXISTING) lpm = 18; }
  const label = `${prefix}-${idFrom}-${n}${extra.length ? '-g' : ''}`;
  const stop = join(OUT, `${label}.stop`);
  const proc = spawn(process.execPath, ['tools/perf/loadtest.mjs', '--base', BASE, '--scenario', 'A', '--users', String(n),
    '--duration', '14400', '--warmup', '5', '--moving', '1', '--proto', 'v2', '--event',
    '--bot-prefix', prefix, '--id-from', String(idFrom), '--bot-name', 'bot', '--bot-from', String(from),
    '--login-per-min', String(lpm), '--live', '--no-metrics', '--stop-file', stop,
    '--label', label, '--out', join(OUT, `${label}.json`), ...(NO_CHAT ? ['--no-chat'] : []), ...extra], { stdio: ['ignore', 'pipe', 'pipe'] });
  const b = { label, n, proc, stop, done: false, state: null, closed: 0, chatP95: null, muted: 0, battleRate: null, battle: extra.length > 0 };
  const onLine = (buf) => {
    appendFileSync(join(OUT, `${label}.log`), buf);
    for (const m of String(buf).matchAll(/state\/s=([\d.]+) closed=(\d+)(?: chat=\S+ chatP95=(\S+) muted=(\d+))?(?:.*battleMsgs\/s=([\d.]+))?/g)) {
      b.state = +m[1]; b.closed = +m[2];
      if (m[3] && m[3] !== '-') b.chatP95 = +m[3];
      if (m[4]) b.muted = +m[4];
      if (m[5]) b.battleRate = +m[5];
    }
  };
  proc.stdout.on('data', onLine); proc.stderr.on('data', onLine);
  proc.on('exit', () => { b.done = true; });
  batches.push(b);
  log(`+ ${label} (봇 ${n}명${extra.length ? ` · ${extra.join(' ')}` : ''})`);
  return b;
}
async function retire(b) {
  writeFileSync(b.stop, 'stop');
  for (let i = 0; i < 60 && !b.done; i++) await sleep(1000);
  if (!b.done) b.proc.kill();
  batches.splice(batches.indexOf(b), 1);
  log(`- ${b.label}`);
}
const islandBots = () => batches.filter((b) => !b.battle).reduce((s, b) => s + b.n, 0);
// 한 묶음이 로그인을 다 마치고 섬에 들어올 때까지 (첫 live 줄) — 묶음을 동시에 띄우면 IP 당 POST 60회/분 제한에 걸린다
async function settled(b) {
  for (let i = 0; i < 300 && b.state == null && !b.done; i++) await sleep(1000);
  if (b.done) log(`  ! ${b.label} 가 일찍 끝남 (로그인 실패?) — ${b.label}.log`);
}
async function grow(target) {
  while (islandBots() < target) await settled(launch(Math.min(50, target - islandBots())));
}

// ---------- 서버 ----------
let cookie = '';
async function login() {
  const r = await fetch(`${BASE}/api/v1/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ loginId: 'ec2nr0', password: 'perf-password-1' }) });
  cookie = (r.headers.getSetCookie?.() ?? []).map((x) => x.split(';')[0]).join('; ');
  await r.text();
}
async function actuator(path, init = {}, retried = false) {
  for (const base of TUNNELS) {
    const r = await fetch(`${base}/actuator/${path}`, { ...init, headers: { Cookie: cookie, 'Content-Type': 'application/json', ...(init.headers ?? {}) }, signal: AbortSignal.timeout(5000) }).catch(() => null);
    if (r?.status === 401 && !retried) { await r.text(); await login(); return actuator(path, init, true); }
    if (!r || !r.ok || !String(r.headers.get('content-type')).includes('json')) { await r?.text().catch(() => { }); continue; }
    return r.json();
  }
  return null;
}
const tune = (body) => actuator('islandtuning', { method: 'POST', body: JSON.stringify(body) });
const stats = () => actuator('islandtuning');
const metric = async (name) => (await actuator(`metrics/${name}`))?.measurements?.[0]?.value ?? null;
async function apiMs() {
  const t0 = performance.now();
  const j = await fetch(`${BASE}/api/island`).then((r) => r.json()).catch(() => null);
  return { ms: performance.now() - t0, online: j?.online ?? null };
}
async function waitJoined(want) {
  for (let i = 0; i < 60; i++) {
    const s = await stats();
    if (s && s.joined >= want - Math.max(2, want * 0.02)) return s.joined;
    await sleep(10000);
  }
  return (await stats())?.joined ?? 0;
}

// 지금 설정으로 MEASURE 초 잼 (시작할 때 tick 기록을 비움) → 한 줄
let lastClosed = 0, expectedMax = 0;
async function measure(phase, workers, battleRooms) {
  await tune({ workers });
  await sleep(SETTLE_S * 1000);
  await tune({ workers }); // 기록 비우기 (바뀐 직후의 흔들림은 빼고)
  const cpu = [], jvm = [], api = [];
  const until = Date.now() + MEASURE_S * 1000;
  while (Date.now() < until) {
    const [s, j, a] = await Promise.all([metric('system.cpu.usage'), metric('process.cpu.usage'), apiMs()]);
    if (s != null) cpu.push(s); if (j != null) jvm.push(j); api.push(a.ms);
    await sleep(5000);
  }
  const st = await stats();
  const isl = batches.filter((b) => !b.battle && b.state != null);
  const minState = isl.length ? Math.min(...isl.map((b) => b.state)) : null;
  const chats = batches.filter((b) => b.chatP95 != null).map((b) => b.chatP95);
  const chatP95 = chats.length ? Math.max(...chats) : null;
  const muted = batches.reduce((s, b) => s + b.muted, 0);
  const closed = batches.reduce((s, b) => s + b.closed, 0);
  const br = batches.filter((b) => b.battle && b.battleRate != null).map((b) => b.battleRate);
  const battleRate = br.length ? Math.min(...br) : null;
  const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const row = { phase, bots: islandBots(), battleRooms, workers, joined: st?.joined, ticks: st?.ticks, p50: st?.p50Ms, p95: st?.p95Ms, p99: st?.p99Ms, max: st?.maxMs,
    over100: st?.over100, sysCpu: avg(cpu), jvmCpu: avg(jvm), apiMs: Math.max(...api), minState, chatP95, muted, closed, battleRate };
  const why = [];
  if (st == null) why.push('지표 없음');
  if (st && expectedMax && st.maxPlayers !== expectedMax) why.push('배포로 설정이 초기화됨');
  if (row.p99 > LIMIT.tickP99) why.push(`tick p99 ${row.p99.toFixed(0)}ms`);
  if (row.sysCpu > LIMIT.cpu) why.push(`CPU ${(row.sysCpu * 100).toFixed(0)}%`);
  if (row.apiMs > LIMIT.api) why.push(`API ${row.apiMs.toFixed(0)}ms`);
  if (minState != null && minState < LIMIT.state) why.push(`봇 state/s ${minState}`);
  if (chatP95 != null && chatP95 > LIMIT.chatP95) why.push(`채팅 p95 ${chatP95}ms`);
  if (closed > lastClosed) why.push(`서버가 끊음 +${closed - lastClosed}`);
  row.deploy = why.includes('배포로 설정이 초기화됨') || (closed - lastClosed >= Math.max(5, islandBots() * 0.5));
  row.severe = row.apiMs > 3000 || (minState != null && minState < 3);
  lastClosed = closed;
  row.ok = why.length === 0; row.why = why.join(' · ');
  const f = (v, d = 1) => (v == null ? '' : (+v).toFixed(d));
  appendFileSync(CSV, [hms(), phase, row.bots, battleRooms, workers, row.joined ?? '', row.ticks ?? '', f(row.p50), f(row.p95), f(row.p99), f(row.max), row.over100 ?? '',
    f(row.sysCpu * 100), f(row.jvmCpu * 100), f(row.apiMs, 0), row.minState ?? '', row.chatP95 ?? '', muted, closed, battleRate ?? '', row.ok ? 1 : 0, row.why].join(',') + '\n');
  log(`  [${phase} 봇 ${row.bots}${battleRooms ? ` · 배틀 ${battleRooms}판` : ''} · 일꾼 ${workers}] tick p50 ${f(row.p50)} · p99 ${f(row.p99)} · max ${f(row.max)}ms (100ms 넘음 ${row.over100}/${row.ticks})`
    + ` · CPU ${f(row.sysCpu * 100, 0)}% · API ${f(row.apiMs, 0)}ms · 봇 state/s ${minState ?? '-'} · 채팅 p95 ${chatP95 ?? '-'}ms 거절 ${muted}${battleRate != null ? ` · 배틀 msg/s ${battleRate}` : ''}${row.ok ? '' : ` ⚠ ${row.why}`}`);
  return row;
}

// ---------- 실행 ----------
await login();
const first = await stats();
if (!first) { log('islandtuning 을 읽지 못함 (터널 · 배포 확인)'); process.exit(1); }
expectedMax = 1000;
await tune({ workers: 1, maxPlayers: expectedMax });
log(`시작: 섬 ${first.joined}명 · 일꾼 ${WORKERS.join('/')} · ${FROM}명부터 ${STEP}씩 · 설정마다 ${SETTLE_S}+${MEASURE_S}초 · 정원 잠깐 ${expectedMax}`);
const finish = async (workers) => {
  for (const b of [...batches].reverse()) await retire(b);
  await tune({ workers, maxPlayers: FINAL_MAX });
  log(`끝: 봇 모두 내보냄 · 일꾼 ${workers} · 정원 ${FINAL_MAX} (다음 배포 때 설정값으로)`);
};
let stopping = false;
process.on('SIGINT', async () => { if (stopping) return; stopping = true; log('Ctrl+C'); await finish(1); process.exit(1); });

const rows = [];
let active = [...WORKERS], interrupted = '', stopWhy = '';
const best = {}; // 일꾼 수 → 괜찮았던 가장 큰 인원
// E: 이벤트 섬
for (let target = FROM; target <= MAX && active.length; target += STEP) {
  await grow(target);
  const joined = await waitJoined(target + first.joined);
  log(`= 봇 ${target}명 (섬 ${joined}명)`);
  const order = (target / STEP) % 2 ? active : [...active].reverse(); // 순서 치우침을 줄이려고 번갈아
  let levelBad = false;
  for (const w of order) {
    const r = await measure('E', w, 0);
    rows.push(r);
    if (r.deploy) { interrupted = r.why; break; }
    if (r.severe) { stopWhy = `아주 나쁨: ${r.why}`; levelBad = true; break; }
    if (r.ok) best[w] = target;
    else if (r.p99 > LIMIT.tickP99) active = active.filter((x) => x !== w); // 이 일꾼 수는 여기까지
    if (r.sysCpu > LIMIT.cpu) levelBad = true;
  }
  if (interrupted || stopWhy) break;
  if (levelBad) { stopWhy = stopWhy || `봇 ${target}명에서 CPU · 체감 지표가 넘음`; break; }
}
if (!active.length && !stopWhy) stopWhy = '모든 일꾼 수에서 tick p99 가 100ms 를 넘음';
log(`E 결과: ${WORKERS.map((w) => `일꾼 ${w} → ${best[w] ?? '-'}명`).join(' · ')}${stopWhy ? ` (멈춘 이유: ${stopWhy})` : ''}${interrupted ? ` · 배포로 중단: ${interrupted}` : ''}`);

// 고르기: 가장 많이 버틴 인원 중 가장 적은 일꾼 수 (같으면 2 를 먼저 — 사용자 예상 2/2)
const top = Math.max(0, ...Object.values(best));
const candidates = WORKERS.filter((w) => best[w] === top);
const chosen = candidates.includes(2) ? 2 : candidates[0] ?? 1;
log(`고른 일꾼 수: ${chosen} (봇 ${top}명까지 괜찮음)`);

// G: 섬 + 배틀로얄
if (!interrupted && G_ISLAND > 0) {
  while (islandBots() > G_ISLAND) await retire(batches.filter((b) => !b.battle).at(-1));
  await grow(G_ISLAND);
  await waitJoined(G_ISLAND + first.joined);
  await tune({ workers: chosen });
  let rooms = 0;
  for (const want of G_ROOMS) {
    if (want > rooms) { await settled(launch(1, ['--battle', String(want - rooms)])); rooms = want; await sleep(20000); }
    const r = await measure('G', chosen, rooms);
    rows.push(r);
    // 배틀로얄 방 상태는 길게 봄: 2분 창
    if (G_HOLD_S > SETTLE_S + MEASURE_S) await sleep((G_HOLD_S - SETTLE_S - MEASURE_S) * 1000);
    if (r.deploy) { interrupted = r.why; break; }
    if (r.severe) { log(`G 멈춤: ${r.why}`); break; }
  }
}
writeFileSync(join(OUT, 'result.json'), JSON.stringify({ at: new Date().toISOString(), baseline: first.joined, from: FROM, step: STEP, workers: WORKERS, limit: LIMIT,
  best, chosen, top, stopWhy: stopWhy || null, interrupted: interrupted || null, rows }, null, 2));
await finish(chosen);

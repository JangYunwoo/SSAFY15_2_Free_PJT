#!/usr/bin/env node
// ============================================================
//  동시 접속 부하 테스트 (9/12 동시 접속·성능 안정화)
//
//  가상 사용자(VU) 한 명이 하는 일 — 실제 브라우저 흐름을 그대로 흉내 낸다
//    1. 가입 · 로그인 (세션 쿠키)
//    2. 월드 접속: GET /worlds · active-vehicle · /me/assets + WebSocket /ws/island 입장
//    3. 섬에서 움직이기: 0.1초마다 위치 전송 (절반은 걷고 절반은 서 있음)
//    4. 차 만들기: presign → PUT → finalize → 생성 요청(같은 요청 2개 동시) → 끝날 때까지 상태 조회
//  가짜 worker 여러 대가 claim → heartbeat → 결과 업로드 → complete 를 돈다.
//
//  측정: 엔드포인트별 응답시간(p50/p95/p99/max) · 오류율 · 처리량,
//        WebSocket 수신량, 작업당 상태 조회 횟수, 중복 claim 여부, DB connection 수.
//
//  로컬에서 잰 숫자는 로컬 숫자일 뿐이다. 운영 환경 성능으로 읽지 않는다.
//
//  실시간 시나리오 (서버 다듬기 S0, 설계 E-2): --scenario A|C|D|E|F → tools/perf/realtime.mjs
//    A 섬 단독 · C 섬 + 게임방 · D 느린 클라이언트 · F 백그라운드 흉내. 자세한 옵션은 realtime.mjs 머리말.
//
//  사용법 (Node 22+, 의존성 없음):
//    node tools/perf/loadtest.mjs --base http://localhost:18080 --users 10 --duration 60 \
//         --worker-id perf-worker --worker-secret <비밀> --workers 2 --poll fixed --out result.json
// ============================================================
import { createHash, randomUUID } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { execFile } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1]?.startsWith('--') || all[i + 1] === undefined ? 'true' : all[i + 1]]);
  return acc;
}, []));

const BASE = args.base ?? 'http://localhost:18080';
const USERS = Number(args.users ?? 10);
const DURATION_S = Number(args.duration ?? 60);
const WORKERS = Number(args.workers ?? 2);
const WORKER_ID = args['worker-id'] ?? 'perf-worker';
const WORKER_SECRET = args['worker-secret'] ?? '';
const WORKER_DELAY_MS = Number(args['worker-delay-ms'] ?? 3000);
// fixed = 예전 프론트 (2초 고정), adaptive = 바뀐 프론트 (대기 중엔 점점 길게, 최대 10초)
const POLL = args.poll ?? 'fixed';
// off = 예전 프론트 (월드에 들어올 때마다 GLB 를 새로 받음), on = 바뀐 프론트 (자산 id 로 한 번만 받음)
const GLB_CACHE = (args['glb-cache'] ?? 'off') === 'on';
const PG_CONTAINER = args['pg-container'] ?? 'seoulisland-postgres';
const PG_DB = args['pg-db'] ?? 'seoulisland_perf';
const OUT = args.out;
const LABEL = args.label ?? `${USERS}vu`;
const RUN_ID = Date.now().toString(36);

// ---------- 측정 ----------

const stats = new Map(); // label -> { lat: [], ok, fail4, fail5, net }
function rec(label, ms, status) {
  let s = stats.get(label);
  if (!s) stats.set(label, s = { lat: [], ok: 0, c4: 0, c5: 0, net: 0, codes: {} });
  s.lat.push(ms);
  if (status === 0) s.net++;
  else if (status >= 500) s.c5++;
  else if (status >= 400) s.c4++;
  else s.ok++;
  s.codes[status] = (s.codes[status] ?? 0) + 1;
}
const pct = (arr, p) => (arr.length ? arr[Math.min(arr.length - 1, Math.floor((p / 100) * arr.length))] : 0);

const counters = {
  jobsCreated: 0, jobsDone: 0, jobsSucceeded: 0, pollsPerJob: [], endToEndMs: [],
  duplicateCreateAccepted: 0, duplicateCreatePairs: 0,
  claims: 0, duplicateClaims: 0, completes: 0, completeConflicts: 0,
  saves: 0, savePairs: 0, saveDoubleCharged: 0, glbDownloads: 0, glbBytes: 0, glbCacheHits: 0,
  wsOpened: 0, wsFailed: 0, wsClosedByServer: 0, wsBytes: 0, wsMessages: 0, wsSentMessages: 0,
  dbSamples: [],
};

async function http(label, method, path, { body, cookie, headers = {}, raw = false, url } = {}) {
  const started = performance.now();
  let res;
  try {
    res = await fetch(url ?? BASE + path, {
      method,
      headers: {
        ...(body !== undefined && !raw ? { 'Content-Type': 'application/json' } : {}),
        ...(cookie ? { Cookie: cookie } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    const text = await res.text();
    rec(label, performance.now() - started, res.status);
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* 본문이 JSON 이 아님 */ }
    return { status: res.status, json, headers: res.headers };
  } catch (e) {
    rec(label, performance.now() - started, 0);
    return { status: 0, json: null, error: e };
  }
}

// ---------- 고정 입력 ----------

// 64x64 단색 PNG (서버 ImageProbe 가 실제로 디코드해서 크기를 잰다)
function png(w = 64, h = 64) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const row = Buffer.alloc(1 + w * 3);
  for (let x = 0; x < w; x++) { row[1 + x * 3] = 200; row[2 + x * 3] = 60; row[3 + x * 3] = 60; }
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

// 서버 검사를 통과하는 최소 GLB (backend 테스트 GlbFixtures.car() 와 같은 모양)
function glb() {
  const json = JSON.stringify({
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }], materials: [{ name: 'body' }],
    accessors: [{ type: 'VEC3', componentType: 5126, count: 8, min: [-0.9, 0, -2.15], max: [0.9, 1.45, 2.15] }],
  });
  let j = Buffer.from(json);
  if (j.length % 4) j = Buffer.concat([j, Buffer.alloc(4 - (j.length % 4), 0x20)]);
  const head = Buffer.alloc(20);
  head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(20 + j.length, 8);
  head.writeUInt32LE(j.length, 12); head.writeUInt32LE(0x4e4f534a, 16);
  return Buffer.concat([head, j]);
}

const PNG = png();
const PNG_SHA = createHash('sha256').update(PNG).digest('hex');
const GLB = glb();

// ---------- 가상 사용자 ----------

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let stopAt = 0;
const running = () => Date.now() < stopAt;

async function login(i) {
  const loginId = `p${RUN_ID}${i}`.slice(0, 20);
  const password = 'perf-password-1';
  await http('auth.signup', 'POST', '/api/v1/auth/signup', { body: { loginId, password, nickname: `부하${i}`.slice(0, 8) } });
  const res = await fetch(BASE + '/api/v1/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ loginId, password }),
  });
  const cookie = (res.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).join('; ');
  await res.text();
  if (!res.ok || !cookie) throw new Error(`login failed ${res.status}`);
  await grantCoins(loginId);
  return { cookie, name: `부하${i}`, glbCache: new Set() };
}

// 측정용 DB 에서만: 저장(구매)까지 돌 수 있게 코인을 넣어 둔다
function grantCoins(loginId) {
  return new Promise((resolve) => execFile('docker', ['exec', PG_CONTAINER, 'psql', '-q', '-U', 'seoulisland', '-d', PG_DB, '-c',
    `UPDATE players SET coin_balance = 1000000 WHERE account_id = (SELECT account_id FROM auth_identities WHERE provider_subject = '${loginId}')`],
  { timeout: 10_000 }, () => resolve()));
}

async function enterWorld(u) {
  const worlds = await http('world.list', 'GET', '/api/v1/worlds', { cookie: u.cookie });
  const world = worlds.json?.items?.[0];
  u.worldId = world?.id;
  if (world) {
    const active = await http('world.activeVehicle', 'GET', `/api/v1/me/worlds/${world.id}/active-vehicle`, { cookie: u.cookie });
    const v = active.json;
    if (v?.vehicleAssetId && v.glbUrl) {
      if (GLB_CACHE && u.glbCache.has(v.vehicleAssetId)) counters.glbCacheHits++;
      else {
        const started = performance.now();
        try {
          const r = await fetch(v.glbUrl, { signal: AbortSignal.timeout(30_000) });
          const buf = await r.arrayBuffer();
          rec('glb.download', performance.now() - started, r.status);
          counters.glbDownloads++; counters.glbBytes += buf.byteLength;
          if (r.ok) u.glbCache.add(v.vehicleAssetId);
        } catch { rec('glb.download', performance.now() - started, 0); }
      }
    }
  }
  await http('me.assets', 'GET', '/api/v1/me/assets?type=VEHICLE', { cookie: u.cookie });
}

function wsUrl() { return BASE.replace(/^http/, 'ws') + '/ws/island'; }

// 섬에 들어가서 움직인다. 절반은 걷고(위치가 계속 바뀜) 절반은 서 있다(2초마다 같은 위치 = keepalive)
function walkOnIsland(u, i) {
  return new Promise((resolve) => {
    let ws;
    try { ws = new WebSocket(wsUrl()); } catch { counters.wsFailed++; resolve(); return; }
    let timer = 0, x = (i % 10) * 3, z = Math.floor(i / 10) * 3, last = '', lastAt = 0, step = 0;
    const walker = i % 2 === 0;
    ws.onopen = () => {
      counters.wsOpened++;
      ws.send(JSON.stringify({ t: 'hello', name: u.name, look: {}, x, z }));
      // 브라우저 net.js 와 같은 규칙: 0.1초마다, 바뀌었을 때만 · 아니면 2초마다 한 번
      timer = setInterval(() => {
        if (!running()) { clearInterval(timer); ws.close(); return; }
        step++;
        if (walker) { x += Math.sin(step / 20) * 0.4; z += Math.cos(step / 20) * 0.4; }
        const msg = JSON.stringify({ t: 'move', x: +x.toFixed(2), y: 0, z: +z.toFixed(2), yaw: walker ? +(step / 20 % 6).toFixed(2) : 0, a: walker ? 'walk' : 'idle', pl: 'world' });
        const now = Date.now();
        if (msg === last && now - lastAt < 2000) return;
        last = msg; lastAt = now;
        ws.send(msg); counters.wsSentMessages++;
      }, 100);
    };
    ws.onmessage = (e) => {
      counters.wsMessages++;
      counters.wsBytes += typeof e.data === 'string' ? Buffer.byteLength(e.data) : e.data.byteLength ?? 0;
    };
    ws.onerror = () => { };
    ws.onclose = () => { clearInterval(timer); if (running()) counters.wsClosedByServer++; resolve(); };
  });
}

function nextPollDelay(status, same) {
  if (POLL === 'fixed') return 2000;
  // 바뀐 프론트(frontend/src/api/generationApi.js nextPollDelay)와 같은 규칙. 탭은 늘 보인다고 친다.
  const base = status === 'QUEUED' ? 3000 : 2000;
  return Math.min(10_000, Math.round(base * 1.5 ** Math.min(same, 6)));
}

async function makeCar(u) {
  const presign = await http('upload.presign', 'POST', '/api/v1/uploads/presign', {
    cookie: u.cookie, body: { mimeType: 'image/png', sizeBytes: PNG.length, checksum: PNG_SHA },
  });
  if (presign.status !== 201 && presign.status !== 200) return;
  const t = presign.json;
  await http('upload.put', t.method ?? 'PUT', null, { url: t.uploadUrl, headers: t.requiredHeaders ?? {}, body: PNG, raw: true });
  const fin = await http('upload.finalize', 'POST', `/api/v1/uploads/${t.fileId}/finalize`, { cookie: u.cookie });
  if (fin.status >= 300) return;

  // 같은 생성 요청을 동시에 2개 (더블 클릭 · 네트워크 재전송). 하나만 접수돼야 한다.
  // 생성이 유료면 Idempotency-Key 가 필수다. 더블 클릭은 같은 키로 두 번 가는 것과 같다.
  const body = { inputs: [{ fileId: t.fileId, viewRole: 'FRONT' }] };
  const headers = { 'Idempotency-Key': randomUUID() };
  const [a, b] = await Promise.all([
    http('job.create', 'POST', '/api/v1/generation-jobs', { cookie: u.cookie, body, headers }),
    http('job.create', 'POST', '/api/v1/generation-jobs', { cookie: u.cookie, body, headers }),
  ]);
  counters.duplicateCreatePairs++;
  const accepted = [a, b].filter((r) => r.status === 202);
  // 같은 작업을 두 번 돌려준 것(재생)은 정상. 서로 다른 작업이 둘 생기면 중복 접수다
  if (new Set(accepted.map((r) => r.json?.jobId)).size > 1) counters.duplicateCreateAccepted++;
  const job = accepted[0]?.json;
  if (!job) return;
  counters.jobsCreated++;

  const started = Date.now();
  let polls = 0, same = 0, last = null, status = job.status ?? 'QUEUED';
  while (running()) {
    await sleep(nextPollDelay(status, same));
    const r = await http('job.get', 'GET', `/api/v1/generation-jobs/${job.jobId}`, { cookie: u.cookie });
    polls++;
    if (r.status === 429) { await sleep(Number(r.headers?.get('retry-after') ?? 2) * 1000); continue; }
    status = r.json?.status ?? status;
    const key = `${status}:${r.json?.progressPercent ?? ''}`;
    same = key === last ? same + 1 : 0;
    last = key;
    if (['SUCCEEDED', 'FAILED', 'TIMEOUT', 'CANCELLED'].includes(status)) {
      counters.jobsDone++;
      if (status === 'SUCCEEDED') counters.jobsSucceeded++;
      counters.pollsPerJob.push(polls);
      counters.endToEndMs.push(Date.now() - started);
      if (status === 'SUCCEEDED') await saveCar(u, job.jobId);
      return;
    }
  }
}

// 저장 = 결제. 같은 키로 동시에 2번 (더블 클릭). 코인은 한 번만 빠져야 한다.
async function saveCar(u, jobId) {
  const key = randomUUID();
  const [a, b] = await Promise.all([0, 1].map(() => http('job.save', 'POST', `/api/v1/generation-jobs/${jobId}/save`, {
    cookie: u.cookie, headers: { 'Idempotency-Key': key },
  })));
  counters.savePairs++;
  const ok = [a, b].filter((r) => r.status === 201);
  if (ok.length) counters.saves++;
  // 두 응답이 모두 성공이면 같은 결과(재생)여야 한다. 잔액이 다르면 두 번 빠진 것이다
  if (ok.length === 2 && ok[0].json?.coinBalance !== ok[1].json?.coinBalance) counters.saveDoubleCharged++;
  const assetId = ok[0]?.json?.vehicleAssetId ?? ok[0]?.json?.assetId;
  if (assetId && u.worldId) {
    await http('world.chooseVehicle', 'PUT', `/api/v1/me/worlds/${u.worldId}/active-vehicle`, { cookie: u.cookie, body: { vehicleAssetId: assetId } });
  }
}

async function virtualUser(i) {
  let u;
  try { u = await login(i); } catch { return; }
  await enterWorld(u);
  const island = walkOnIsland(u, i);
  // 생성은 사용자마다 시작 시각을 흩어 놓는다 (모두 같은 순간에 누르지 않는다)
  await sleep(Math.random() * 5000);
  while (running()) {
    await makeCar(u);
    if (!running()) break;
    await enterWorld(u); // 차를 만들고 섬으로 돌아오면 목록을 다시 본다
    await sleep(1000 + Math.random() * 2000);
  }
  await island;
}

// ---------- 가짜 worker ----------

const claimedJobIds = new Set();
async function fakeWorker(w) {
  const auth = { 'X-Worker-Id': WORKER_ID, 'X-Worker-Secret': WORKER_SECRET };
  while (running()) {
    const c = await http('worker.claim', 'POST', '/internal/v1/generation-jobs/claim', { headers: auth });
    if (c.status === 204) { await sleep(1000); continue; }
    if (c.status !== 200 || !c.json) { await sleep(1000); continue; }
    counters.claims++;
    const job = c.json;
    if (claimedJobIds.has(`${job.jobId}:${job.attemptCount}`)) counters.duplicateClaims++;
    claimedJobIds.add(`${job.jobId}:${job.attemptCount}`);
    const lease = { ...auth, 'X-Lease-Token': job.leaseToken };
    await http('worker.heartbeat', 'POST', `/internal/v1/generation-jobs/${job.jobId}/heartbeat`, {
      headers: lease, body: { status: 'GENERATING', progressPercent: 50 },
    });
    await sleep(WORKER_DELAY_MS);
    const model = job.upload?.model;
    const thumb = job.upload?.thumbnail;
    if (model) await http('worker.putModel', model.method ?? 'PUT', null, { url: model.url, headers: model.requiredHeaders ?? {}, body: GLB, raw: true });
    if (thumb) await http('worker.putThumb', thumb.method ?? 'PUT', null, { url: thumb.url, headers: thumb.requiredHeaders ?? {}, body: PNG, raw: true });
    const done = await http('worker.complete', 'POST', `/internal/v1/generation-jobs/${job.jobId}/complete`, {
      headers: lease,
      body: {
        modelFileId: model?.fileId, thumbnailFileId: thumb?.fileId, polygonCount: 1000,
        fileSizeBytes: GLB.length, widthM: '1.80', heightM: '1.45', lengthM: '4.30', metadata: { provider: 'perf' },
      },
    });
    if (done.status === 200) counters.completes++;
    else if (done.status === 409) counters.completeConflicts++;
  }
}

// ---------- DB connection 표본 ----------

function sampleDb() {
  return new Promise((resolve) => {
    execFile('docker', ['exec', PG_CONTAINER, 'psql', '-U', 'seoulisland', '-d', 'postgres', '-At', '-c',
      `SELECT count(*) FILTER (WHERE state = 'active'), count(*) FROM pg_stat_activity WHERE datname = '${PG_DB}'`],
    { timeout: 5000 }, (err, out) => {
      if (!err) {
        const [active, total] = out.trim().split('|').map(Number);
        counters.dbSamples.push({ active, total });
      }
      resolve();
    });
  });
}

// ---------- 실행 ----------

async function main() {
  if (!WORKER_SECRET) console.warn('경고: --worker-secret 이 없으면 생성 작업이 끝나지 않습니다');
  console.log(`[${LABEL}] base=${BASE} users=${USERS} duration=${DURATION_S}s workers=${WORKERS} poll=${POLL} glbCache=${GLB_CACHE}`);
  const begin = Date.now();
  stopAt = begin + DURATION_S * 1000;
  let sampling = true;
  const sampler = (async () => { while (sampling) { await sampleDb(); await sleep(1000); } })();

  const vus = Array.from({ length: USERS }, (_, i) => sleep(i * 50).then(() => virtualUser(i)));
  const ws = Array.from({ length: WORKERS }, (_, w) => fakeWorker(w));
  await Promise.all([...vus, ...ws]);
  sampling = false;
  await sampler;
  const elapsed = (Date.now() - begin) / 1000;

  const endpoints = {};
  let total = 0, failed = 0;
  for (const [label, s] of [...stats.entries()].sort()) {
    s.lat.sort((a, b) => a - b);
    const n = s.lat.length;
    total += n;
    // 오류율: 5xx · 네트워크 실패만. 429·409 처럼 의도된 거절은 따로 센다
    failed += s.c5 + s.net;
    endpoints[label] = {
      count: n, rps: +(n / elapsed).toFixed(2),
      p50: +pct(s.lat, 50).toFixed(1), p95: +pct(s.lat, 95).toFixed(1), p99: +pct(s.lat, 99).toFixed(1), max: +(s.lat[n - 1] ?? 0).toFixed(1),
      errors5xxOrNet: s.c5 + s.net, rejected4xx: s.c4, codes: s.codes,
    };
  }
  const db = counters.dbSamples;
  const avg = (a) => (a.length ? +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(1) : 0);
  const summary = {
    label: LABEL, users: USERS, durationS: DURATION_S, elapsedS: +elapsed.toFixed(1), poll: POLL, workers: WORKERS,
    totalRequests: total, throughputRps: +(total / elapsed).toFixed(1), errorRate: total ? +(failed / total * 100).toFixed(3) : 0,
    jobs: {
      created: counters.jobsCreated, done: counters.jobsDone, succeeded: counters.jobsSucceeded,
      pollsPerJobAvg: avg(counters.pollsPerJob), endToEndMsAvg: avg(counters.endToEndMs),
      duplicateCreatePairs: counters.duplicateCreatePairs, duplicateCreateAccepted: counters.duplicateCreateAccepted,
      savePairs: counters.savePairs, saves: counters.saves, saveDoubleCharged: counters.saveDoubleCharged,
    },
    glb: { cache: GLB_CACHE, downloads: counters.glbDownloads, bytes: counters.glbBytes, cacheHits: counters.glbCacheHits },
    worker: { claims: counters.claims, duplicateClaims: counters.duplicateClaims, completes: counters.completes, completeConflicts: counters.completeConflicts },
    websocket: {
      opened: counters.wsOpened, failed: counters.wsFailed, closedByServer: counters.wsClosedByServer,
      sentMessages: counters.wsSentMessages, receivedMessages: counters.wsMessages,
      receivedBytes: counters.wsBytes, receivedKBPerClientPerSec: counters.wsOpened ? +(counters.wsBytes / 1024 / counters.wsOpened / elapsed).toFixed(2) : 0,
    },
    db: { samples: db.length, activeMax: Math.max(0, ...db.map((d) => d.active)), activeAvg: avg(db.map((d) => d.active)), totalMax: Math.max(0, ...db.map((d) => d.total)) },
    endpoints,
  };
  console.log(JSON.stringify(summary, null, 2));
  if (OUT) writeFileSync(OUT, JSON.stringify(summary, null, 2));
}

// --scenario 이 있으면 실시간(섬 · 게임방) 시나리오만, 없으면 예전 생성 흐름 그대로
if (args.scenario) {
  const { runRealtime } = await import('./realtime.mjs');
  runRealtime(args).catch((e) => { console.error(e); process.exit(1); });
} else {
  main().catch((e) => { console.error(e); process.exit(1); });
}

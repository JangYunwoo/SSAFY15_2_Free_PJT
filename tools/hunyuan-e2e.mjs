// ============================================================
//  실제 Hunyuan 자동차 생성 E2E (MVP 3 · 베타 완료선 · 1108 #3 품질 측정)
//    "그림 → AI 3D 차 → 저장 → 섬에서 탐 → 다른 계정에서 보임 → 주행"
//
//  node tools/hunyuan-e2e.mjs --base http://localhost:8080 [--images assets/test/hunyuan-10] [--timeout-min 6] [--out r.json]
//  node tools/hunyuan-e2e.mjs --base ... --manifest set.json --root <이미지 폴더> [--share all|first|none] [--run-id regression-run-1] [--save-glb dir]
//  기준선(1단계): node tools/hunyuan-e2e.mjs --base ... --manifest <baseline dataset-manifest.json> --root <이미지 폴더> --mode GAME_DESIGN
//        [--sample-ids a,b] [--cold-first] [--worker-provider hunyuan] [--save-thumb dir] --share none   (집계: tools/vehicle-ai-eval/baseline.mjs)
//  준비: 백엔드 local 프로필(ai-worker 를 GPU hunyuan 으로 같이 띄움), GENERATION_COST_COINS=0 이면 생성 비용 없음.
//        저장 비용은 템플릿 가격 → --grant 로 테스트 회원에게 개발 DB 에서 냥을 넣는다 (로컬 개발 DB 에서만, PGDATABASE)
//
//  1) 샘플을 차례로: 올리기 → 생성 접수 → 끝날 때까지 기다림 (한 장 --timeout-min 넘으면 취소하고 다음)
//     매니페스트 샘플: { sampleId, set, views: { FRONT: 파일, RIGHT?: 파일 }, expect: pass|reject }
//     장마다 결과 · 시간 · 삼각형 · 실패 코드 · 몸통(model|template) · 품질 검사 · 대칭 · 휠 마스크 · GLB 검사 · buildId/seed · GLB sha256
//  2) 성공 차를 저장 → A 가 섬에서 그 차를 고름 → B 가 {t:vehicle} 로 GLB 를 받음 → A 가 운전(move.car.d) → B 가 움직임을 받음
//     --share first(기본): 첫 성공 하나 · all: 성공 전부 · none: 안 함
//  합격: 첫 시도 성공 --pass-rate(0.8) 이상 + 공유한 차 전부 통과. 아니면 종료 코드 1
//  template fallback 은 서비스 성공이지만 AI 모델 본체 생성(modelBody)에는 세지 않는다.
// ============================================================
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1]?.startsWith('--') || all[i + 1] === undefined ? 'true' : all[i + 1]]);
  return acc;
}, []));
const BASE = args.base ?? 'http://localhost:8080';
const API = BASE + '/api/v1';
const DIR = args.images ?? 'assets/test/hunyuan-10';
const TIMEOUT_MS = Number(args['timeout-min'] ?? 6) * 60_000;
const GRANT = args.grant !== undefined ? Number(args.grant === 'true' ? 100000 : args.grant) : 0;
const PG = args['pg-container'] ?? 'seoulisland-postgres';
const PASS_RATE = Number(args['pass-rate'] ?? 0.8);
const SHARE = args.share ?? 'first';
const SAVE_GLB = args['save-glb'] ?? null; // 결과 GLB 를 이 폴더에 <sampleId>.glb 로 (Git 밖, 유사도 실험용)
const SAVE_THUMB = args['save-thumb'] ?? null; // 워커 썸네일 PNG 를 <sampleId>.png 로 (Git 밖, 사람 평가판용)
const MODE = args.mode ?? null; // 기준선 manifest({ version:1, samples }) 에서 이 mode 만 (GAME_DESIGN | REALISTIC_PHOTO)
const COLD_FIRST = args['cold-first'] === 'true'; // 워커를 막 띄운 뒤의 실행: 첫 작업을 cold start 로 표시
const WORKER_PROVIDER = args['worker-provider'] ?? null; // 실행한 워커의 provider (작업이 실패해 metadata 가 없을 때 쓰는 값)
const MAX_ASYMMETRY = 0.06; // ai-worker vehicle_views.MAX_ASYMMETRY
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
const DONE = new Set(['SUCCEEDED', 'FAILED', 'TIMEOUT', 'CANCELLED']);

class Member {
  constructor(tag) { this.tag = tag; this.cookies = new Map(); this.csrf = null; }
  cookie() { return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '); }
  keep(res) { for (const c of res.headers.getSetCookie?.() ?? []) { const [kv] = c.split(';'); const i = kv.indexOf('='); this.cookies.set(kv.slice(0, i), kv.slice(i + 1)); } }
  async call(method, path, body, key) {
    const headers = { Cookie: this.cookie() };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (key) headers['Idempotency-Key'] = key;
    if (method !== 'GET' && !path.startsWith('/auth/')) {
      this.csrf ??= await this.call('GET', '/auth/csrf');
      headers[this.csrf.headerName] = this.csrf.token;
    }
    const res = await fetch(API + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    this.keep(res);
    const text = await res.text();
    const data = text ? JSON.parse(text) : null;
    if (!res.ok) throw Object.assign(new Error(`${method} ${path} ${res.status} ${data?.code ?? ''} ${data?.message ?? ''}`), { status: res.status, code: data?.code });
    return data;
  }
  async login() {
    this.loginId = `hy${Date.now().toString(36).slice(-5)}${this.tag}`;
    await this.call('POST', '/auth/signup', { loginId: this.loginId, password: 'hunyuan-e2e-1', nickname: this.loginId.slice(0, 8) }).catch(() => { });
    await this.call('POST', '/auth/login', { loginId: this.loginId, password: 'hunyuan-e2e-1' });
    this.me = await this.call('GET', '/me');
    return this;
  }
}

async function upload(m, file) {
  const buf = readFileSync(file);
  const ticket = await m.call('POST', '/uploads/presign', {
    mimeType: MIME[extname(file).toLowerCase()], sizeBytes: buf.length, checksum: createHash('sha256').update(buf).digest('hex'),
  });
  const put = await fetch(ticket.uploadUrl, { method: ticket.method, headers: ticket.requiredHeaders, body: buf });
  if (!put.ok) throw new Error(`업로드 PUT ${put.status}`);
  await m.call('POST', `/uploads/${ticket.fileId}/finalize`);
  return ticket.fileId;
}

/** GLB 바이트에서 JSON 청크의 scene extras(seoulislandVehicle)만 읽는다 */
function glbVehicleExtras(buf) {
  if (buf.length < 20 || buf.subarray(0, 4).toString('latin1') !== 'glTF') return null;
  const len = buf.readUInt32LE(12);
  try {
    const json = JSON.parse(buf.subarray(20, 20 + len).toString('utf8'));
    const scene = json.scenes?.[json.scene ?? 0];
    return scene?.extras?.seoulislandVehicle ?? json.extras?.seoulislandVehicle ?? null;
  } catch { return null; }
}

async function generate(m, sample) {
  const t0 = Date.now();
  const row = { sampleId: sample.sampleId, set: sample.set ?? null, expect: sample.expect ?? 'pass', file: Object.values(sample.views).map((f) => basename(f)).join('+'),
    views: Object.keys(sample.views), status: null, ms: null, errorCode: null };
  if (sample.mode) row.mode = sample.mode;
  if (sample.coldStart != null) row.coldStart = sample.coldStart;
  try {
    // 기준선 manifest 는 입력 sha256 을 갖고 있다: 다른 파일이면 돌리지 않고 그렇게 기록한다 (다른 입력의 결과를 섞지 않음)
    if (sample.sha256) {
      const bad = Object.entries(sample.views).filter(([v, f]) => createHash('sha256').update(readFileSync(f)).digest('hex') !== sample.sha256[v]);
      if (bad.length) {
        Object.assign(row, { status: 'INPUT_SHA_MISMATCH', errorCode: 'INPUT_SHA_MISMATCH', ms: 0, firstTry: false, outcome: 'not-run', expectMatch: false });
        return row;
      }
    }
    const inputs = [];
    for (const [viewRole, file] of Object.entries(sample.views)) inputs.push({ fileId: await upload(m, file), viewRole });
    const tSubmit = Date.now();
    const job = await m.call('POST', '/generation-jobs', { inputs }, crypto.randomUUID());
    row.jobId = job.jobId;
    let d = null, last = '';
    while (Date.now() - t0 < TIMEOUT_MS) {
      d = await m.call('GET', `/generation-jobs/${job.jobId}`);
      if (d.status !== last) { process.stderr.write(`  ${row.sampleId}: ${d.status} ${d.progressPercent ?? ''}% (${((Date.now() - t0) / 1000).toFixed(0)}s)\n`); last = d.status; }
      if (DONE.has(d.status)) break;
      await sleep(2000);
    }
    if (!DONE.has(d?.status)) {
      await m.call('POST', `/generation-jobs/${job.jobId}/cancel`).catch(() => { });
      row.status = 'TIMEOUT_LOCAL';
    } else row.status = d.status;
    row.ms = Date.now() - t0;
    row.jobMs = Date.now() - tSubmit; // 접수 → 끝 (업로드 제외)
    row.attempts = d?.attemptCount;
    row.errorCode = d?.errorCode ?? null;
    row.errorMessage = d?.errorMessage ?? null;
    // 서버 시각: 접수 · 워커 시작 · 끝 (대기 = 시작 - 접수)
    row.submittedAt = new Date(tSubmit).toISOString();
    row.jobCreatedAt = d?.createdAt ?? null;
    row.jobStartedAt = d?.startedAt ?? null;
    row.jobFinishedAt = d?.finishedAt ?? null;
    row.queueMs = d?.createdAt && d?.startedAt ? Date.parse(d.startedAt) - Date.parse(d.createdAt) : null;
    row.requestedModel = d?.modelName ?? null;
    row.requestedModelVersion = d?.modelVersion ?? null;
    if (WORKER_PROVIDER) row.workerProvider = WORKER_PROVIDER;
    const a = d?.artifact;
    if (a) {
      Object.assign(row, { triangles: a.polygonCount, bytes: a.fileSizeBytes, size: [a.lengthM, a.widthM, a.heightM].map(Number), validation: a.validationStatus });
      const gen = a.validationReport?.generation ?? a.validationReport ?? {};
      row.bodySource = gen.bodySource ?? null; // model = Hunyuan 이 만든 몸통 · template = 품질 검사에 떨어져 템플릿 차로 대체
      row.templateFallback = gen.bodySource === 'template';
      row.fallbackReason = gen.fallbackReason ?? null;
      row.qualityGate = gen.qualityGate?.passed ?? null;
      row.qualityFailures = gen.qualityGate?.failures ?? [];
      row.symmetryError = gen.symmetryError ?? null;
      row.buildId = gen.buildId ?? null;
      row.seed = gen.seed ?? null;
      row.viewCheck = gen.viewCheck ? { passed: gen.viewCheck.passed, failures: gen.viewCheck.failures, skipped: gen.viewCheck.skipped ?? null } : null;
      row.glbCheck = gen.glbCheck ?? null;
      row.generateSeconds = gen.generateSeconds ?? null;
      // 워커 metadata: 실제로 돈 provider · 모델 (fake 와 섞지 않기 위해 줄마다 남긴다)
      row.provider = gen.provider ?? null;
      row.modelName = gen.model ?? null;
      row.modelVersion = gen.modelVersion ?? null;
      row.lowVram = gen.lowVram ?? null;
      row.faceCount = gen.faceCount ?? null;
      row.rawFaceCount = gen.rawFaceCount ?? null;
      row.fallbackUsed = gen.fallbackUsed ?? null;
      row.fallbackDesign = gen.fallbackDesign ?? null;
      row.colorMode = gen.colorMode ?? null;
      row.colorCoverage = gen.colorCoverage ?? null;
      row.timings = Object.fromEntries(['downloadSeconds', 'shapeSeconds', 'reduceSeconds', 'colorSeconds', 'generateSeconds', 'qualitySeconds',
        'normalizeSeconds', 'thumbnailSeconds'].map((k) => [k, gen[k] ?? null]));
      if (SAVE_THUMB && a.thumbnailUrl) {
        const t = await fetch(a.thumbnailUrl.startsWith('http') ? a.thumbnailUrl : BASE + a.thumbnailUrl, { headers: { Cookie: m.cookie() } });
        if (t.ok) { mkdirSync(SAVE_THUMB, { recursive: true }); writeFileSync(join(SAVE_THUMB, `${row.sampleId}.png`), Buffer.from(await t.arrayBuffer())); }
      }
      if (a.previewUrl) {
        const g = await fetch(a.previewUrl.startsWith('http') ? a.previewUrl : BASE + a.previewUrl, { headers: { Cookie: m.cookie() } });
        const buf = Buffer.from(await g.arrayBuffer());
        row.glbSha256 = createHash('sha256').update(buf).digest('hex');
        row.glbMagicOk = buf.subarray(0, 4).toString('latin1') === 'glTF';
        if (SAVE_GLB) { mkdirSync(SAVE_GLB, { recursive: true }); writeFileSync(join(SAVE_GLB, `${row.sampleId}.glb`), buf); }
        const extras = glbVehicleExtras(buf);
        row.glbContract = extras?.contract ?? null;
        row.wheels = extras?.wheels ?? null;
        row.wheelMask = extras?.wheelMask ? { ok: extras.wheelMask.ok, reason: extras.wheelMask.reason ?? null, axles: extras.wheelMask.axles?.length ?? 0 } : null;
      }
      // 휠: 템플릿 몸통은 기본 바퀴 4 개를 이미 달고 나옴 · 모델 몸통은 바퀴 자리 마스크(ok) 가 있거나, 없으면 게임이 기본 바퀴를 씌운다(auto)
      // 게임 wheelChoice.wheelInfo().swappable 과 같은 조건: 기본 바퀴로 바꿀 수 있는가
      row.defaultWheelSelectable = row.bodySource === 'model' ? row.wheelMask?.ok === true && row.wheelMask.axles === 2 : null;
      row.wheelOk = row.bodySource === 'template' ? true : row.bodySource === 'model' ? row.wheelMask != null : null;
      row.symmetryOk = row.symmetryError != null && row.symmetryError <= MAX_ASYMMETRY;
      row.glbOk = row.glbCheck === 'passed' && row.glbMagicOk === true;
    }
    // attemptCount = 시스템 재시도 횟수 (GenerationJob.requeue 가 올림, 첫 시도 = 0). 예전 `<= 1` 은 재시도 1회 성공도 첫 시도로 셌다
    row.firstTry = row.status === 'SUCCEEDED' && (row.attempts ?? 0) === 0;
  } catch (e) { row.status = 'ERROR'; row.errorCode = e.code ?? e.message; row.ms = Date.now() - t0; }
  row.outcome = row.status === 'SUCCEEDED' ? 'pass' : 'reject';
  row.expectMatch = row.outcome === row.expect;
  return row;
}

function island(m, onMsg) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(BASE.replace(/^http/, 'ws') + '/ws/island', { headers: { Cookie: m.cookie() } });
    const t = setTimeout(() => reject(new Error('섬 welcome 이 안 옴')), 8000);
    ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', name: m.me?.player?.nickname ?? m.tag, look: {}, x: 40, z: 40 }));
    ws.onmessage = (e) => {
      if (typeof e.data !== 'string') return;
      const d = JSON.parse(e.data);
      if (d.t === 'welcome') { clearTimeout(t); resolve({ ws, you: d.you }); }
      onMsg?.(d);
    };
    ws.onerror = () => { };
  });
}

/** 메시지 어디에든 id 가 같고 운전 중(car.d)인 주민 상태가 있으면 그 car */
function findDriving(node, id) {
  if (!node || typeof node !== 'object') return null;
  if (node.id === id && node.car && node.car.d === true) return node.car;
  for (const v of Object.values(node)) { const f = findDriving(v, id); if (f) return f; }
  return null;
}

async function share(a, b, row) {
  const s = { sampleId: row.sampleId, jobId: row.jobId };
  try {
    const saved = await a.call('POST', `/generation-jobs/${row.jobId}/save`, undefined, crypto.randomUUID());
    s.assetId = saved.assetId;
    s.saved = true;
    // 섬에서 탈 차로 고르기 (브라우저 차고의 chooseVehicle 과 같음) — 섬은 고른 차만 인정한다
    const worlds = await a.call('GET', '/worlds');
    const world = (worlds.items ?? worlds).find((w) => w.code === 'seoul-island');
    await a.call('PUT', `/me/worlds/${world.id}/active-vehicle`, { vehicleAssetId: saved.assetId });
    s.selected = true;
    let seen = null, aId = null, drove = [];
    const bi = await island(b, (d) => {
      if (d.t === 'vehicle' && d.v && (aId == null || d.id === aId)) seen = d;
      if (aId != null) { const car = findDriving(d, aId); if (car) drove.push(car); }
    });
    const ai = await island(a);
    aId = ai.you;
    ai.ws.send(JSON.stringify({ t: 'vehicle', id: saved.assetId }));
    for (let i = 0; i < 30 && !seen; i++) await sleep(200);
    s.bSawVehicle = !!seen && seen.id === ai.you;
    const url = seen?.v?.glb;
    if (url) {
      const g = await fetch(url.startsWith('http') ? url : BASE + url, { headers: { Cookie: b.cookie() } });
      const buf = Buffer.from(await g.arrayBuffer());
      s.bGlbStatus = g.status; s.bGlbBytes = buf.length;
      s.bGlbSameAsGenerated = row.glbSha256 ? createHash('sha256').update(buf).digest('hex') === row.glbSha256 : null;
      s.bGlbMagic = buf.subarray(0, 4).toString('latin1');
    }
    // 주행: A 가 차를 몰고 20 m 앞으로 → B 가 운전 중인 A 의 차가 움직인 것을 받음
    for (let i = 0; i <= 10; i++) {
      const z = 40 + i * 2;
      ai.ws.send(JSON.stringify({ t: 'move', x: 40, y: 0, z, yaw: 0, a: 'idle', q: i + 1, car: { x: 40, z, h: 0, d: true } }));
      await sleep(150);
    }
    for (let i = 0; i < 20 && !(drove.length && drove.at(-1).z > 50); i++) await sleep(150);
    s.bSawDriving = drove.length > 0;
    s.drivenMeters = drove.length ? +(Math.max(...drove.map((c) => c.z)) - Math.min(...drove.map((c) => c.z))).toFixed(1) : 0;
    s.ok = s.bSawVehicle && s.bGlbStatus === 200 && s.bGlbMagic === 'glTF' && s.bSawDriving && s.drivenMeters >= 10;
    ai.ws.close(); bi.ws.close();
    await sleep(300);
  } catch (e) { s.error = e.message; s.ok = false; }
  // 기본 등급 탈것은 계정당 5대(VEHICLE_GRADE_LIMIT): 확인한 차는 지워 다음 차를 저장할 자리를 비운다 (사용자가 안 타는 차를 지우는 것과 같음)
  if (s.assetId) s.cleanedUp = await a.call('DELETE', `/me/assets/${s.assetId}`).then(() => true).catch((e) => e.message);
  return s;
}

const pct = (xs, p) => {
  if (!xs.length) return null;
  const s = [...xs].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
};
const sec = (ms) => (ms == null ? null : +(ms / 1000).toFixed(1));

// ---------- 실행 ----------
let samples;
if (args.manifest) {
  const root = args.root ?? '.';
  const parsed = JSON.parse(readFileSync(args.manifest, 'utf8'));
  // 배열(11-08 실행 manifest) 또는 기준선 manifest { version: 1, samples: [{ sampleId, mode, views, sha256, expected }] }
  const list = Array.isArray(parsed) ? parsed
    : parsed.samples.filter((s) => !MODE || s.mode === MODE)
      .map((s) => ({ sampleId: s.sampleId, set: s.mode, mode: s.mode, views: s.views, sha256: s.sha256, expect: s.expected, usable: s.usable }));
  samples = list.filter((s) => s.usable !== false)
    .map((s) => ({ ...s, views: Object.fromEntries(Object.entries(s.views).map(([k, f]) => [k, join(root, f)])) }));
  if (args['sample-ids']) { const ids = args['sample-ids'].split(','); samples = samples.filter((s) => ids.includes(s.sampleId)); }
} else {
  samples = readdirSync(DIR).filter((f) => MIME[extname(f).toLowerCase()]).sort()
    .map((f) => ({ sampleId: f, set: null, expect: 'pass', views: { FRONT: join(DIR, f) } }));
}
if (!samples.length) throw new Error('샘플이 없어요');
if (COLD_FIRST) samples[0] = { ...samples[0], coldStart: true };
for (const s of samples) s.coldStart ??= COLD_FIRST ? false : null;
const health = await fetch(BASE + '/actuator/health/generation').then((r) => r.json()).catch(() => null);
console.error(`generation health: ${JSON.stringify(health)}`);
const a = await new Member('a').login();
const b = await new Member('b').login();
if (GRANT) {
  execFileSync('docker', ['exec', PG, 'psql', '-q', '-U', 'seoulisland', '-d', process.env.PGDATABASE ?? 'seoulisland', '-c',
    `UPDATE players SET coin_balance = coin_balance + ${GRANT} WHERE id = '${a.me.player.id}'`]);
}

const startedAt = new Date().toISOString();
const rows = [];
for (const s of samples) {
  console.error(`[${rows.length + 1}/${samples.length}] ${s.sampleId}`);
  rows.push(await generate(a, s));
}
const ok = rows.filter((r) => r.firstTry);
const succeeded = rows.filter((r) => r.status === 'SUCCEEDED');
const okMs = succeeded.map((r) => r.jobMs);
const count = (list, key) => Object.fromEntries(Object.entries(list.reduce((m, r) => ((m[key(r)] = (m[key(r)] ?? 0) + 1), m), {})));
const result = {
  runId: args['run-id'] ?? null, base: BASE, startedAt, finishedAt: null, manifest: args.manifest ?? null,
  mode: MODE, workerProvider: WORKER_PROVIDER, coldFirst: COLD_FIRST,
  samples: rows.length, expectedPass: rows.filter((r) => r.expect === 'pass').length,
  firstTrySuccess: ok.length, succeeded: succeeded.length, retried: rows.filter((r) => (r.attempts ?? 0) > 0).length,
  modelBody: rows.filter((r) => r.status === 'SUCCEEDED' && r.bodySource === 'model').length,
  templateFallback: rows.filter((r) => r.status === 'SUCCEEDED' && r.templateFallback).length,
  rate: +(ok.length / rows.length).toFixed(2),
  expectMatch: rows.filter((r) => r.expectMatch).length,
  jobSec: { p50: sec(pct(okMs, 50)), p95: sec(pct(okMs, 95)), max: sec(okMs.length ? Math.max(...okMs) : null),
    avg: okMs.length ? sec(okMs.reduce((s, x) => s + x, 0) / okMs.length) : null },
  checks: { glbOk: succeeded.filter((r) => r.glbOk).length, symmetryOk: succeeded.filter((r) => r.symmetryOk).length,
    wheelOk: succeeded.filter((r) => r.wheelOk).length, wheelMaskOk: succeeded.filter((r) => r.wheelMask?.ok).length,
    defaultWheelSelectable: succeeded.filter((r) => r.defaultWheelSelectable).length, modelBodies: succeeded.filter((r) => r.bodySource === 'model').length, of: succeeded.length },
  errorCodes: count(rows.filter((r) => r.status !== 'SUCCEEDED'), (r) => r.errorCode ?? r.status),
  fallbackReasons: count(succeeded.filter((r) => r.templateFallback), (r) => (r.qualityFailures ?? []).join('+') || r.fallbackReason || '?'),
  rows, share: [],
};

// ---------- 2) 저장 → 섬 → 다른 계정 → 주행 ----------
const toShare = SHARE === 'none' ? [] : SHARE === 'all' ? succeeded : succeeded.slice(0, 1);
for (const r of toShare) {
  console.error(`share ${r.sampleId}`);
  result.share.push(await share(a, b, r));
}
result.shareOk = result.share.filter((s) => s.ok).length;
result.finishedAt = new Date().toISOString();
const expectsSuccess = rows.some((r) => r.expect === 'pass');
result.pass = (!expectsSuccess || result.firstTrySuccess / result.expectedPass >= PASS_RATE) && result.shareOk === result.share.length;
console.log(JSON.stringify({ ...result, rows: undefined, share: undefined }, null, 2));
if (args.out) writeFileSync(args.out, JSON.stringify(result, null, 2));
process.exit(result.pass ? 0 : 1);

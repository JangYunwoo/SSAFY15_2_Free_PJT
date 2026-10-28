// ============================================================
//  실제 Hunyuan 자동차 생성 E2E (MVP 3 · 베타 완료선)
//    "그림 → AI 3D 차 → 저장 → 섬에서 탐 → 다른 계정에서 보임"
//
//  node tools/hunyuan-e2e.mjs --base http://localhost:8080 [--images assets/test/hunyuan-10] [--timeout-min 6] [--out r.json]
//  준비: 백엔드 local 프로필(ai-worker 를 GPU hunyuan 으로 같이 띄움), GENERATION_COST_COINS=0 이면 생성 비용 없음.
//        저장 비용은 템플릿 가격 → --grant 로 테스트 회원에게 개발 DB 에서 냥을 넣는다 (로컬 개발 DB 에서만)
//
//  1) 고정 그림 N장을 차례로: 올리기 → 생성 접수 → 끝날 때까지 기다림 (한 장 --timeout-min 넘으면 취소하고 다음)
//     장마다 결과 · 걸린 시간 · 삼각형 · 크기 · 실패 코드 · 템플릿 대체 여부
//  2) 첫 성공 차를 저장 → A 가 섬에서 그 차를 고름 → B 가 {t:vehicle} 로 A 의 차 모델 주소를 받고 GLB 를 실제로 받음
//  합격: 첫 시도 성공 8/10 이상 + 2) 통과. 아니면 종료 코드 1
// ============================================================
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';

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

async function generate(m, file) {
  const t0 = Date.now();
  const row = { file: file.split(/[\\/]/).pop(), status: null, ms: null, errorCode: null };
  try {
    const fileId = await upload(m, file);
    const job = await m.call('POST', '/generation-jobs', { inputs: [{ fileId, viewRole: 'FRONT' }] }, crypto.randomUUID());
    row.jobId = job.jobId;
    let d = null, last = '';
    while (Date.now() - t0 < TIMEOUT_MS) {
      d = await m.call('GET', `/generation-jobs/${job.jobId}`);
      if (d.status !== last) { process.stderr.write(`  ${row.file}: ${d.status} ${d.progressPercent ?? ''}% (${((Date.now() - t0) / 1000).toFixed(0)}s)\n`); last = d.status; }
      if (DONE.has(d.status)) break;
      await sleep(3000);
    }
    if (!DONE.has(d?.status)) {
      await m.call('POST', `/generation-jobs/${job.jobId}/cancel`).catch(() => { });
      row.status = 'TIMEOUT_LOCAL';
    } else row.status = d.status;
    row.ms = Date.now() - t0;
    row.attempts = d?.attemptCount;
    row.errorCode = d?.errorCode ?? null;
    const a = d?.artifact;
    if (a) {
      Object.assign(row, { triangles: a.polygonCount, bytes: a.fileSizeBytes, size: [a.lengthM, a.widthM, a.heightM].map(Number), validation: a.validationStatus });
      const gen = a.validationReport?.generation ?? {};
      row.bodySource = gen.bodySource ?? null; // model = Hunyuan 이 만든 몸통 · template = 품질 검사에 떨어져 템플릿 차로 대체
      row.templateFallback = gen.bodySource === 'template';
      row.qualityGate = gen.qualityGate?.passed ?? null;
    }
    row.firstTry = row.status === 'SUCCEEDED' && (row.attempts ?? 1) <= 1;
  } catch (e) { row.status = 'ERROR'; row.errorCode = e.code ?? e.message; row.ms = Date.now() - t0; }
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

// ---------- 실행 ----------
const files = readdirSync(DIR).filter((f) => MIME[extname(f).toLowerCase()]).sort().map((f) => join(DIR, f));
if (!files.length) throw new Error(`${DIR} 에 그림이 없어요`);
const health = await fetch(BASE + '/actuator/health/generation').then((r) => r.json()).catch(() => null);
console.error(`generation health: ${JSON.stringify(health)}`);
const a = await new Member('a').login();
const b = await new Member('b').login();
if (GRANT) {
  execFileSync('docker', ['exec', PG, 'psql', '-q', '-U', 'seoulisland', '-d', process.env.PGDATABASE ?? 'seoulisland', '-c',
    `UPDATE players SET coin_balance = coin_balance + ${GRANT} WHERE id = '${a.me.player.id}'`]);
}

const rows = [];
for (const f of files) {
  console.error(`[${rows.length + 1}/${files.length}] ${f}`);
  rows.push(await generate(a, f));
}
const ok = rows.filter((r) => r.firstTry);
const result = {
  base: BASE, images: files.length, firstTrySuccess: ok.length, modelBody: rows.filter((r) => r.bodySource === 'model').length, rate: +(ok.length / files.length).toFixed(2),
  avgSec: ok.length ? +(ok.reduce((s, r) => s + r.ms, 0) / ok.length / 1000).toFixed(1) : null,
  failures: Object.entries(rows.filter((r) => !r.firstTry).reduce((m, r) => ((m[r.errorCode ?? r.status] = (m[r.errorCode ?? r.status] ?? 0) + 1), m), {})),
  rows, share: null,
};

// ---------- 2) 저장 → 섬 → 다른 계정 ----------
const first = rows.find((r) => r.status === 'SUCCEEDED');
if (first) {
  const share = { jobId: first.jobId };
  try {
    const saved = await a.call('POST', `/generation-jobs/${first.jobId}/save`, undefined, crypto.randomUUID());
    share.assetId = saved.assetId;
    // 섬에서 탈 차로 고르기 (브라우저 차고의 chooseVehicle 과 같음) — 섬은 고른 차만 인정한다
    const worlds = await a.call('GET', '/worlds');
    const world = (worlds.items ?? worlds).find((w) => w.code === 'seoul-island');
    await a.call('PUT', `/me/worlds/${world.id}/active-vehicle`, { vehicleAssetId: saved.assetId });
    let seen = null;
    const bi = await island(b, (d) => { if (d.t === 'vehicle' && d.v) seen = d; });
    const ai = await island(a);
    ai.ws.send(JSON.stringify({ t: 'vehicle', id: saved.assetId }));
    for (let i = 0; i < 30 && !seen; i++) await sleep(200);
    share.bSawVehicle = !!seen && seen.id === ai.you;
    const url = seen?.v?.glb;
    share.glbUrlKeys = seen ? Object.keys(seen.v) : [];
    if (url) {
      const g = await fetch(url.startsWith('http') ? url : BASE + url, { headers: { Cookie: b.cookie() } });
      const buf = Buffer.from(await g.arrayBuffer());
      share.bGlbStatus = g.status; share.bGlbBytes = buf.length; share.bGlbMagic = buf.subarray(0, 4).toString('latin1');
    }
    share.ok = share.bSawVehicle && share.bGlbStatus === 200 && share.bGlbMagic === 'glTF';
    ai.ws.close(); bi.ws.close();
  } catch (e) { share.error = e.message; share.ok = false; }
  result.share = share;
}
result.pass = result.rate >= PASS_RATE && !!result.share?.ok;
console.log(JSON.stringify(result, null, 2));
if (args.out) writeFileSync(args.out, JSON.stringify(result, null, 2));
process.exit(result.pass ? 0 : 1);

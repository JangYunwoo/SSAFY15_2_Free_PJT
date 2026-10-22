// ============================================================
//  차량 꾸미기 실서버 스모크 (로컬 검증 절차, docs/mvp3/VEHICLE_CUSTOMIZATION.md)
//
//  SMOKE_API=http://localhost:18080 node scripts/smoke-vehicle-customization.mjs
//
//  브라우저 대신 node 에서 프런트의 실제 코드(customizationApi · vehicleApi · myVehicle · compositor)로
//  떠 있는 백엔드를 부른다. 새 회원 두 명을 만들어 아래를 끝까지 확인한다
//   기준 차 받기 → 기본 preset → 사용자 decal 업로드·정규화 → 색·decal 저장 → cache PNG → 장착 →
//   재접속(새 세션) 복원 → 주행 어댑터 texture 해시 = 편집기 합성 해시 → 남의 차·preset 404 →
//   (SMOKE_PHOTO=1) 사진 분석 접수 → worker 처리 → 후보를 image 로 저장 → 수정하면 mixed
//  실패하면 원인을 찍고 exit 1
// ============================================================
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';

const API = process.env.SMOKE_API || 'http://localhost:18080';
const PHOTO = process.env.SMOKE_PHOTO === '1';
const SHARED = new URL('../../shared/vehicle-customization/', import.meta.url);

// ---------- 브라우저 흉내: 상대 경로는 API 로, file: 은 디스크로, 쿠키는 회원별 jar ----------
const realFetch = globalThis.fetch;
let jar = new Map();
globalThis.fetch = async (input, init = {}) => {
  const url = String(input);
  if (url.startsWith('file:')) return new Response(await readFile(fileURLToPath(url)));
  const absolute = url.startsWith('/') ? API + url : url;
  const headers = new Headers(init.headers || {});
  if (absolute.startsWith(API) && jar.size) headers.set('Cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '));
  const res = await realFetch(absolute, { ...init, headers, redirect: 'manual' });
  for (const c of res.headers.getSetCookie?.() ?? []) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar.set(kv.slice(0, i), kv.slice(i + 1)); }
  return res;
};

const { authApi } = await import('../src/api/authApi.js');
const { invalidateSession } = await import('../src/api/v1.js');
const api = await import('../src/vehicle/customizationApi.js');
const vehicleApi = await import('../src/api/vehicleApi.js');
const { uploadImage } = await import('../src/api/generationApi.js');
const { equipMyVehicle } = await import('../src/game/myVehicle.js');
const { sharedTemplate, loadUploadDecals } = await import('../src/vehicle/template.js');
const { compositeBoth, rawRgbaSha256 } = await import('../src/vehicle/compositor.js');

let step = '';
const ok = (cond, msg) => { if (!cond) throw new Error(`${step}: ${msg}`); };
const expectError = async (p, code, status) => {
  try { await p; } catch (e) { ok(e.code === code && (status == null || e.status === status), `기대 ${status} ${code}, 실제 ${e.status} ${e.code} ${e.message}`); return e; }
  ok(false, `기대 ${code} 인데 성공함`);
};
const log = (s) => console.log(`✔ ${s}`);

async function member(tag) {
  jar = new Map(); invalidateSession();
  const id = `sm${tag}${randomUUID().slice(0, 8)}`.slice(0, 20);
  await authApi.signup({ loginId: id, password: 'smoke-pass-1234', nickname: `${tag}${randomUUID().slice(0, 6)}`.slice(0, 8) });
  await authApi.login({ loginId: id, password: 'smoke-pass-1234' });
  return { id, jar };
}
const use = (m) => { jar = m.jar; invalidateSession(); };

// ---------- 1) 회원 A: 기준 차 받기 ----------
step = 'base vehicle';
const A = await member('A');
const key = randomUUID();
const base = await api.grantBaseVehicle(key);
const again = await api.grantBaseVehicle(key);
ok(base.vehicleAssetId && again.vehicleAssetId === base.vehicleAssetId, '같은 키 재시도는 같은 차');
ok((await api.grantBaseVehicle()).vehicleAssetId === base.vehicleAssetId, '두 번째 받기도 같은 차');
const assetId = base.vehicleAssetId;
const mine = await vehicleApi.myVehicles();
ok(mine.some((v) => v.assetId === assetId && v.customizable === true && v.appearanceKind === 'PROCEDURAL'), '내 차 목록에 꾸밀 수 있는 차');
log(`기준 차 ${assetId.slice(0, 8)} (멱등)`);

// ---------- 2) 기본 preset ----------
step = 'presets';
const list = await api.listAllCustomizations(assetId);
ok(list.length === 1 && list[0].active, '기본 preset 하나가 active');
let preset = list[0];
ok(preset.data.source === 'manual' && preset.data.vehicleAssetId === assetId, '기본 preset 데이터');
log(`기본 preset v${preset.version}`);

// ---------- 3) 사용자 decal 업로드 → 정규화 derivative ----------
step = 'decal upload';
const heart = await readFile(new URL('stock-decals/heart-01.png', SHARED));
const up = await uploadImage(new Blob([heart], { type: 'image/png' }));
const decal = await api.createDecal(up.fileId);
ok(decal.fileId && decal.fileId !== up.fileId && decal.width === 128 && decal.height === 128, 'derivative 는 새 파일');
await expectError(api.patchCustomization(preset.customizationId, { version: preset.version, data: { ...preset.data, decals: [
  { ref: { kind: 'upload', fileId: up.fileId }, side: 'left', x: 0.5, y: 0.6, scale: 0.1, rotation: 0, flipX: false, opacity: 1 }] } }), 'FILE_NOT_OWNED', 404);
log('업로드 decal 정규화 (임시 원본 직접 참조는 거부)');

// ---------- 4) 색·decal 저장, 낙관적 잠금 ----------
step = 'save';
const data = {
  ...preset.data, bodyColor: '#2E6BD8', secondaryColor: '#F5F5F5', finish: 'glossy',
  decals: [
    { ref: { kind: 'stock', stockId: 'stripe-01' }, side: 'left', x: 0.5, y: 0.62, scale: 0.6, rotation: 0, flipX: false, opacity: 1 },
    { ref: { kind: 'upload', fileId: decal.fileId }, side: 'right', x: 0.4, y: 0.55, scale: 0.12, rotation: -20, flipX: true, opacity: 0.9 },
    { ref: { kind: 'stock', stockId: 'star-01' }, side: 'left', x: 0.2, y: 0.5, scale: 0.08, rotation: 30, flipX: false, opacity: 1 },
  ],
};
const saved = await api.patchCustomization(preset.customizationId, { version: preset.version, data });
ok(saved.version === preset.version + 1, 'version +1');
const conflict = await expectError(api.patchCustomization(preset.customizationId, { version: preset.version, data }), 'VERSION_CONFLICT', 409);
ok(conflict.details?.currentVersion === saved.version, 'currentVersion 안내');
await expectError(api.patchCustomization(preset.customizationId, { version: saved.version, data: { ...data, wheelId: 'x' } }), 'INVALID_CUSTOMIZATION', 400);
preset = saved;
log(`저장 v${preset.version} · 늦은 저장 VERSION_CONFLICT · 알 수 없는 필드 거부`);

// ---------- 5) 편집기 합성 → cache PNG ----------
step = 'artifacts';
const template = await sharedTemplate();
const uploads = await loadUploadDecals(preset.data, preset.decalFiles);
const sides = compositeBoth(template, preset.data, { uploads });
const editorHash = { left: await rawRgbaSha256(sides.left), right: await rawRgbaSha256(sides.right) };
const synced = await api.syncArtifacts({ customizationId: preset.customizationId, version: preset.version, sides });
ok(synced.length === 2 && synced.every((r) => r.ok), `cache PNG 연결 ${synced.map((r) => r.ok ? r.side : `${r.side}:${r.error?.code} ${r.error?.message}`)}`);
log('cache PNG 두 면 연결 (서버가 raw RGBA 해시 확인)');

// ---------- 6) clone · 삭제 규칙 · 장착 ----------
step = 'clone/delete/activate';
const copy = await api.cloneCustomization(preset.customizationId, { name: '스모크 복사본' });
ok(copy.version === 1 && !copy.active, 'clone 은 새 preset');
const act = await api.activateCustomization(assetId, { customizationId: copy.customizationId, version: copy.version });
ok(act.customizationId === copy.customizationId, 'active 변경');
// 11단계: 장착 중인 preset 을 지우면 안전한 기본 preset 을 만들어 장착한다 (예전에는 ACTIVE_CUSTOMIZATION 거부)
await api.deleteCustomization(copy.customizationId, copy.version);
const afterDelete = await api.listAllCustomizations(assetId);
const safe = afterDelete.find((p) => p.active);
ok(safe && safe.customizationId !== copy.customizationId && safe.data.decals.length === 0, '장착 preset 삭제 → 스티커 없는 기본 preset 장착');
await api.activateCustomization(assetId, { customizationId: preset.customizationId, version: preset.version });
await api.deleteCustomization(safe.customizationId, safe.version);
await expectError(api.deleteCustomization(preset.customizationId, preset.version), 'LAST_CUSTOMIZATION', 409);
const world = await vehicleApi.findWorld();
await vehicleApi.chooseVehicle(world.id, assetId);
log('clone · active 전환 · 장착 preset 삭제 → 기본 preset · 마지막 하나 삭제 거부 · 차량 장착');

// ---------- 7) 재접속(세션 새로) → 주행 어댑터 ----------
step = 'reconnect + drive';
jar = new Map(); invalidateSession();
await authApi.login({ loginId: A.id, password: 'smoke-pass-1234' });
A.jar = jar;
const car = { wheels: [], setTemplate(t) { this.tpl = t; }, setBody(b) { this.body = b; } };
const equipped = await equipMyVehicle(car);
ok(equipped.applied && equipped.procedural, `주행 적용 ${equipped.reason ?? ''}`);
ok(equipped.detail.activeCustomization?.customizationId === preset.customizationId, '장착 응답에 active preset');
const textures = {};
car.body.traverse((o) => { const t = o.userData?.meshTag; if (t?.startsWith('decal-surface-')) textures[t.slice('decal-surface-'.length)] = o.material.map.image.data; });
const driveHash = { left: await rawRgbaSha256(textures.left), right: await rawRgbaSha256(textures.right) };
ok(driveHash.left === editorHash.left && driveHash.right === editorHash.right, `편집기·주행 해시 다름 ${JSON.stringify({ editorHash, driveHash })}`);
const bodyColors = new Set();
car.body.traverse((o) => { if (o.userData?.meshTag === 'body') bodyColors.add(o.material.color.getHexString().toUpperCase()); });
ok(bodyColors.size === 1 && bodyColors.has('2E6BD8'), `body mesh 색 ${[...bodyColors]}`);
log(`재접속 복원 · 편집기와 주행 texture raw RGBA SHA-256 일치 (left ${editorHash.left.slice(0, 12)}…)`);

// ---------- 8) 회원 B: 남의 차·preset·파일 차단 ----------
step = 'isolation';
const B = await member('B');
await expectError(api.getCustomization(preset.customizationId), 'RESOURCE_NOT_FOUND', 404);
await expectError(api.listCustomizations(assetId), 'RESOURCE_NOT_FOUND', 404);
await expectError(api.getTemplate(assetId), 'RESOURCE_NOT_FOUND', 404);
await expectError(api.activateCustomization(assetId, { customizationId: preset.customizationId, version: preset.version }), 'RESOURCE_NOT_FOUND', 404);
await expectError(api.createDecal(up.fileId), 'FILE_NOT_OWNED', 404);
const bBase = await api.grantBaseVehicle();
const bPreset = (await api.listAllCustomizations(bBase.vehicleAssetId))[0];
await expectError(api.patchCustomization(bPreset.customizationId, { version: bPreset.version, data: { ...bPreset.data, decals: [
  { ref: { kind: 'upload', fileId: decal.fileId }, side: 'left', x: 0.5, y: 0.6, scale: 0.1, rotation: 0, flipX: false, opacity: 1 }] } }), 'FILE_NOT_OWNED', 404);
log('다른 회원: preset·차량·템플릿·파일 404, 남의 decal 참조 차단');

// ---------- 9) 사진 분석 (worker 가 떠 있어야 함) ----------
if (PHOTO) {
  step = 'photo analysis';
  use(A);
  const photo = await readFile(new URL('fixtures/photos/red-car.jpg', SHARED));
  const file = await uploadImage(new Blob([photo], { type: 'image/jpeg' }));
  const akey = randomUUID();
  const accepted = await api.analyzeImage({ fileId: file.fileId, vehicleAssetId: assetId, templateCode: 'seoul-car', templateVersion: 1, rightsConfirmed: true }, akey);
  ok(accepted.status === 'QUEUED' && accepted.attempt === 1, '202 QUEUED');
  const replay = await api.analyzeImage({ fileId: file.fileId, vehicleAssetId: assetId, templateCode: 'seoul-car', templateVersion: 1, rightsConfirmed: true }, akey);
  ok(replay.jobId === accepted.jobId, '같은 키는 같은 작업');
  const seen = new Set();
  const { promise } = api.watchAnalysisJob(accepted.jobId, (j) => seen.add(j.status));
  const job = await Promise.race([promise, new Promise((_, rej) => setTimeout(() => rej(new Error('분석 90초 초과 (worker 가 떠 있나요?)')), 90000))]);
  ok(job.status === 'COMPLETED', `분석 결과 ${job.status} ${JSON.stringify(job.error)}`);
  const cand = job.candidates.find((c) => c.candidateId === 'dominant');
  ok(cand && cand.customization.source === 'image', '대표색 후보');
  const lab = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92));
    const X = (0.4124 * c[0] + 0.3576 * c[1] + 0.1805 * c[2]) / 0.95047, Y = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2], Z = (0.0193 * c[0] + 0.1192 * c[1] + 0.9505 * c[2]) / 1.08883;
    const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116); return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))]; };
  const dE = Math.hypot(...lab(cand.customization.bodyColor).map((v, i) => v - lab('#C61E32')[i]));
  ok(dE <= 12, `대표색 ${cand.customization.bodyColor} ΔE ${dE.toFixed(1)}`);
  const fromPhoto = await api.createCustomization({ vehicleAssetId: assetId, name: '사진에서', data: cand.customization });
  ok(fromPhoto.data.source === 'image', '수정 없이 저장 = image');
  const edited = await api.patchCustomization(fromPhoto.customizationId, { version: fromPhoto.version, data: { ...fromPhoto.data, finish: 'metallic', source: 'mixed' } });
  ok(edited.data.source === 'mixed', '수정 = mixed');
  await expectError(api.patchCustomization(edited.customizationId, { version: edited.version, data: { ...edited.data, source: 'image' } }), 'INVALID_CUSTOMIZATION', 400);
  await expectError(api.retryAnalysis(accepted.jobId), 'JOB_NOT_RETRYABLE', 409);
  log(`사진 분석 ${[...seen].join('→')} · 대표색 ${cand.customization.bodyColor} (ΔE ${dE.toFixed(1)}) · image→mixed · 완료 작업 재시도 거부`);
}

console.log(`\n스모크 통과 (${createHash('sha1').update(A.id).digest('hex').slice(0, 6)})`);

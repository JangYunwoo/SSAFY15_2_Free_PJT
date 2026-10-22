// ============================================================
//  13단계 출시 검증: 두 계정 실서버 여정 (docs/qa/vehicle-release-report.md)
//
//  SMOKE_API=http://localhost:18080 SMOKE_DB_CONTAINER=<QA 전용 postgres 컨테이너> node scripts/smoke-vehicle-release.mjs
//
//  프런트의 실제 API 코드로 떠 있는 백엔드를 부르고, 섬 WebSocket 은 두 계정 세션 쿠키로 붙는다.
//   첫 차 → 차량 상점 비교 · 구매(같은 키 재시도) · 차에 적용 → 디자인 저장 · 판매 → 다른 계정 구매(재시도 · 동시) ·
//   적용 · 재로그인 복원 → 두 계정 섬 접속: 서로의 차 모습(tpl.look · seq) · 장착 바꾸면 다른 계정 화면에 새 모습
//  코인은 QA 전용 DB 에만 넣는다 (SMOKE_DB_CONTAINER 가 없으면 상점 · 구매 단계는 BLOCKED 로 끝냄). 실패하면 exit 1
// ============================================================
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

const API = process.env.SMOKE_API || 'http://localhost:18080';
const DB = process.env.SMOKE_DB_CONTAINER || '';
const ORIGIN = process.env.SMOKE_ORIGIN || 'http://localhost:5173';

const realFetch = globalThis.fetch;
let jar = new Map();
globalThis.fetch = async (input, init = {}) => {
  const url = String(input);
  const absolute = url.startsWith('/') ? API + url : url;
  const headers = new Headers(init.headers || {});
  if (absolute.startsWith(API) && jar.size) headers.set('Cookie', cookie(jar));
  const res = await realFetch(absolute, { ...init, headers, redirect: 'manual' });
  for (const c of res.headers.getSetCookie?.() ?? []) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar.set(kv.slice(0, i), kv.slice(i + 1)); }
  return res;
};
const cookie = (j) => [...j].map(([k, v]) => `${k}=${v}`).join('; ');

const { authApi } = await import('../src/api/authApi.js');
const { invalidateSession } = await import('../src/api/v1.js');
const api = await import('../src/vehicle/customizationApi.js');
const market = await import('../src/vehicle/designMarket.js');
const vehicleApi = await import('../src/api/vehicleApi.js');
const models = await import('../src/api/vehicleModelApi.js');

let step = '';
const results = [];
const ok = (cond, msg) => { if (!cond) throw new Error(`${step}: ${msg}`); };
const expectError = async (p, code) => {
  try { await p; } catch (e) { ok(e.code === code, `기대 ${code}, 실제 ${e.status} ${e.code} ${e.message}`); return e; }
  ok(false, `기대 ${code} 인데 성공함`);
};
const pass = (s) => { results.push(['PASS', step, s]); console.log(`✔ ${step}: ${s}`); };
const blocked = (s) => { results.push(['BLOCKED', step, s]); console.log(`■ ${step}: ${s}`); };
const sql = (q) => execFileSync('docker', ['exec', '-i', DB, 'psql', '-U', 'seoulisland', '-d', 'seoulisland', '-tAc', q], { encoding: 'utf8' }).trim();

async function member(tag) {
  jar = new Map(); invalidateSession();
  const id = `rq${tag}${randomUUID().slice(0, 8)}`.slice(0, 20);
  await authApi.signup({ loginId: id, password: 'release-pass-1234', nickname: `${tag}${randomUUID().slice(0, 5)}`.slice(0, 8) });
  await authApi.login({ loginId: id, password: 'release-pass-1234' });
  const me = await realFetch(`${API}/api/v1/me`, { headers: { Cookie: cookie(jar) } }).then((r) => r.json());
  return { id, jar, playerId: me.player?.id };
}
const use = (m) => { jar = m.jar; invalidateSession(); };
const coins = (m, n) => sql(`UPDATE players SET coin_balance = ${Number(n)} WHERE id = '${m.playerId}'`);
const balance = (m) => Number(sql(`SELECT coin_balance FROM players WHERE id = '${m.playerId}'`));
const stockData = (assetId, color) => ({ version: 1, vehicleAssetId: assetId, templateCode: 'seoul-car', templateVersion: 1, bodyColor: color,
  secondaryColor: '#FFFFFF', finish: 'glossy', source: 'manual',
  decals: [{ ref: { kind: 'stock', stockId: 'star-01' }, side: 'left', x: 0.5, y: 0.66, scale: 0.1, rotation: 0, flipX: false, opacity: 1 }] });

// ---------- 1) 첫 차 받기 (두 계정) ----------
step = '첫 차';
const A = await member('A');
const carA = (await api.grantBaseVehicle()).vehicleAssetId;
const B = await member('B');
const carB = (await api.grantBaseVehicle()).vehicleAssetId;
ok(carA && carB && carA !== carB, '두 계정 각자 기준 차');
pass(`A ${carA.slice(0, 8)} · B ${carB.slice(0, 8)}`);

// ---------- 2) 차량 상점 비교 · 구매 · 적용 ----------
step = '차량 상점';
use(A);
const shop = await models.vehicleModels();
const items = shop?.models ?? [];
ok(Array.isArray(items) && items.length >= 2, `성능 모델 목록 ${items.length}`);
const target = items.filter((m) => !m.owned && Number(m.price ?? m.priceCoins) > 0).sort((a, b) => Number(a.price ?? a.priceCoins) - Number(b.price ?? b.priceCoins))[0];
if (!DB) blocked('QA DB 컨테이너가 없어 코인을 넣지 못함');
else if (!target) blocked('살 수 있는 유료 모델이 없음');
else {
  ok(items.every((m) => m.bodyClass && (m.stats || m.performance || m.grade)), '비교에 필요한 차종 · 등급 · 성능 표시');
  const price = Number(target.price ?? target.priceCoins);
  coins(A, price + 500);
  const k = randomUUID();
  const r1 = await models.purchaseVehicleModel(target.modelCode, k);
  const r2 = await models.purchaseVehicleModel(target.modelCode, k);

  ok(isDeepStrictEqual(r1, r2), '같은 키 재시도 같은 응답 (키 순서는 jsonb 저장이라 다를 수 있음)');
  ok(balance(A) === 500, `한 번만 차감 (남은 코인 ${balance(A)})`);
  await models.applyVehicleModel(carA, target.modelCode);
  const after = (await vehicleApi.myVehicles()).find((v) => v.assetId === carA);
  ok(after?.bodyClass === target.bodyClass, `차에 적용 ${after?.bodyClass}`);
  pass(`${target.modelCode} ${price}벨 구매 · 재시도 1회 차감 · ${target.bodyClass} 적용`);
}

// ---------- 3) 디자인 저장 · 판매 ----------
step = '디자인 판매';
use(A);
const created = await api.createCustomization({ vehicleAssetId: carA, name: '출시 검증 별', data: stockData(carA, '#C61E32'), activate: true });
ok(created.active && created.snapshot?.version === 1, '저장 기록 v1 · 장착');
const listing = await market.sellDesign({ customizationId: created.customizationId, price: 120 });
ok(listing.listingId && listing.compatibleBodyClasses.length >= 1, '맞는 차종 표시');
pass(`120벨 판매 · 맞는 차종 ${listing.compatibleBodyClasses.join(',')}`);

// ---------- 4) 다른 계정 구매 · 적용 · 재로그인 ----------
step = '다른 계정 구매';
use(B);
if (!DB) blocked('QA DB 컨테이너가 없어 코인을 넣지 못함');
else {
  coins(B, 1000);
  const seen = (await market.listDesigns()).find((d) => d.listingId === listing.listingId);
  ok(seen && !seen.mine && !seen.licensed, '사기 전 목록에 보임');
  const results8 = await Promise.allSettled(Array.from({ length: 6 }, () => market.buyDesign(listing.listingId)));
  const won = results8.filter((r) => r.status === 'fulfilled');
  ok(won.length === 1 && results8.filter((r) => r.status === 'rejected').every((r) => r.reason.code === 'DESIGN_ALREADY_LICENSED'), `동시 6건 → 성공 ${won.length}`);
  ok(balance(B) === 880, `한 번만 결제 (남은 코인 ${balance(B)})`);
  const license = (await market.myLicenses()).find((l) => l.listingId === listing.listingId);
  const applied = await market.applyLicense(license.licenseId, { vehicleAssetId: carB, activate: true });
  ok(applied.active && applied.data.vehicleAssetId === carB && applied.data.bodyColor === '#C61E32', '내 차에 장착');
  await expectError(market.sellDesign({ customizationId: applied.customizationId, price: 10 }), 'DESIGN_NOT_SELLABLE');
  // 재로그인 → 장착 그대로
  jar = new Map(); invalidateSession();
  await authApi.login({ loginId: B.id, password: 'release-pass-1234' });
  B.jar = jar;
  const restored = (await api.listAllCustomizations(carB)).find((p) => p.active);
  ok(restored?.customizationId === applied.customizationId, '재로그인 뒤 장착 디자인 그대로');
  pass('동시 구매 1회 결제 · 적용 · 다시 팔기 거부 · 재로그인 복원');
}

// ---------- 5) 두 계정 섬: 서로의 차 모습 ----------
step = '원격 외형';
const wsUrl = API.replace(/^http/, 'ws') + '/ws/island';
function connect(m, car) {
  const msgs = [];
  const ws = new WebSocket(wsUrl, { headers: { Cookie: cookie(m.jar), Origin: ORIGIN } });
  const opened = new Promise((res, rej) => { ws.onopen = res; ws.onerror = (e) => rej(new Error(`ws ${e.message ?? 'error'}`)); });
  ws.onmessage = (e) => { try { msgs.push(JSON.parse(e.data)); } catch { /* 무시 */ } };
  return opened.then(() => { ws.send(JSON.stringify({ t: 'hello', x: 0, y: 0, z: 0, yaw: 0, a: 'idle', vehicle: car })); return { ws, msgs }; });
}
const until = async (f, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = f(); if (v) return v; await new Promise((r) => setTimeout(r, 100)); } return null; };
const carViews = (msgs, asset) => msgs.flatMap(function walk(o) {
  if (!o || typeof o !== 'object') return [];
  if (o.vehicleAssetId === asset && o.tpl) return [o];
  return Object.values(o).flatMap(walk);
});
use(A); const world = await vehicleApi.findWorld(); await vehicleApi.chooseVehicle(world.id, carA);
use(B); await vehicleApi.chooseVehicle(world.id, carB);
const wa = await connect(A, carA);
await until(() => wa.msgs.find((m) => m.t === 'welcome'));
const wb = await connect(B, carB);
const bWelcome = await until(() => wb.msgs.find((m) => m.t === 'welcome'));
ok(bWelcome, 'B 입장');
const aSeenByB = carViews([bWelcome], carA)[0];
ok(aSeenByB?.tpl?.look?.b === '#C61E32' && Number.isFinite(aSeenByB.seq), `늦게 들어온 B 가 A 차 모습을 받음 ${aSeenByB?.tpl?.look?.b}`);
const bSeenByA = await until(() => carViews(wa.msgs, carB)[0]);
ok(DB ? bSeenByA?.tpl?.look?.b === '#C61E32' : !!bSeenByA, `A 가 B 차(산 디자인) 모습을 받음 ${bSeenByA?.tpl?.look?.b}`);
// A 가 장착을 바꾸면 B 화면에 더 큰 seq 로 새 모습
use(A);
const blue = await api.createCustomization({ vehicleAssetId: carA, name: '파랑', data: stockData(carA, '#2266CC'), activate: true });
const changed = await until(() => carViews(wb.msgs, carA).find((v) => v.tpl?.look?.b === '#2266CC'));
ok(changed && changed.seq > aSeenByB.seq, `B 화면에 새 모습 (seq ${aSeenByB.seq} → ${changed?.seq})`);
ok(changed.tpl.look.art?.l?.u && /^[0-9a-f]{64}$/.test(changed.tpl.look.art.l.h) || !changed.tpl.look.art, '스티커 그림은 서명 주소 + 해시로');
wa.ws.close(); wb.ws.close();
pass(`늦은 입장 · 서로의 모습 · 장착 변경 전파 (${blue.customizationId.slice(0, 8)})`);

console.log(JSON.stringify({ summary: true, results }));
process.exit(0);

// 14단계: 카트 레이스 외형 (보조색 · 마감 · 스티커 · 부품 · 휠) — 외형과 경쟁 물리 분리 · 결정론 유지
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRaceBody, disposeRaceBody, makeKart } from '../src/game/minigames/kartVehicle.js';
import { buildProceduralBody, loadProceduralBody } from '../src/vehicle/proceduralVehicle.js';
import { createRace, stepRace, checksum } from '../src/game/minigames/kartRace.js';
import { KART_PHYSICS } from '../src/game/minigames/kartConfig.js';
import { defaultCustomization } from '../src/vehicle/customization.js';
import { template, VEHICLE } from './vehicleTestUtil.js';
import { toonMat } from '../src/game/toon.js';

const neverTimer = { setTimer: () => 0, clearTimer: () => {} };
const model = (bodyClass, grade) => ({ modelCode: `${bodyClass.toLowerCase()}-${grade.toLowerCase()}`, bodyClass, grade: { code: grade } });
const detail = (data, m = model('OPEN', 'RARE'), id = 'c-kart') => ({ vehicleAssetId: VEHICLE, appearanceKind: 'PROCEDURAL', glbUrl: null,
  vehicleTemplate: { code: 'seoul-car', version: 1, model: m },
  activeCustomization: { customizationId: id, vehicleAssetId: VEHICLE, templateCode: 'seoul-car', templateVersion: 1, data, version: 1, active: true, decalFiles: [] } });
const star = { ref: { kind: 'stock', stockId: 'star-01' }, side: 'left', x: 0.5, y: 0.66, scale: 0.1, rotation: 0, flipX: false, opacity: 1 };
const doc = { ...defaultCustomization(VEHICLE), bodyColor: '#2266CC', secondaryColor: '#FFCC00', finish: 'metallic', decals: [star] };
const snapshot = (d) => ({ vehicleId: VEHICLE, bodyColor: d.activeCustomization.data.bodyColor, secondaryColor: d.activeCustomization.data.secondaryColor,
  finish: d.activeCustomization.data.finish, wheelId: 'hub:RARE', parts: [], decals: d.activeCustomization.data.decals, modelUrl: null, procedural: d });
const loadProcedural = (d) => buildProceduralBody(d, { templateLoader: template });
const meshTags = (o) => { const out = new Set(); o.traverse((m) => m.userData?.meshTag && out.add(m.userData.meshTag)); return out; };

test('a customized car races with its secondary colour, finish, stickers, chassis parts and grade wheels', async () => {
  // 기본 카트(OPEN)는 색만: 스티커는 그리지도 적용했다고 하지도 않음
  const kart = await buildRaceBody(snapshot(detail(doc, model('OPEN', 'COMMON'))), { loadProcedural, ...neverTimer });
  assert.ok(kart.applied.includes('secondaryColor') && !kart.applied.includes('decals'));
  assert.ok(![...meshTags(kart.body)].some((t) => t.startsWith('decal-surface-')));
  disposeRaceBody(kart);
  for (const [cls, grade] of [['SPORTS', 'RARE'], ['SUV', 'ELITE'], ['KEI', 'COMMON']]) {
    const r = await buildRaceBody(snapshot(detail(doc, model(cls, grade))), { loadProcedural, ...neverTimer });
    assert.equal(r.source, 'procedural', cls);
    for (const f of ['bodyColor', 'secondaryColor', 'finish', 'decals', 'parts', 'wheelId']) assert.ok(r.applied.includes(f), `${cls} applied ${f}`);
    assert.equal(r.instance.userData.customization.bodyColor, '#2266CC');
    assert.equal(r.instance.userData.customization.secondaryColor, '#FFCC00');
    assert.ok([...meshTags(r.body)].some((t) => t.startsWith('decal-surface-')), `${cls} stickers on the race body`);
    assert.ok(meshTags(r.body).has('protected-wheel'), `${cls} hub wheels`);
    disposeRaceBody(r);
  }
});

test('race body is its own instance: disposing it never touches the island car cache', async () => {
  const d = detail(doc, model('OPEN', 'RARE'), 'c-island');
  const island = await loadProceduralBody(d, { templateLoader: template });
  const r = await buildRaceBody(snapshot(d), { loadProcedural, ...neverTimer });
  assert.notEqual(r.instance, island);
  let disposed = 0;
  island.traverse((o) => o.material?.addEventListener?.('dispose', () => disposed++));
  disposeRaceBody(r);
  assert.equal(disposed, 0, 'island materials untouched');
  assert.equal(await loadProceduralBody(d, { templateLoader: template }), island, 'island cache still serves the same body');
});

test('stickers that do not fit the chassis are not claimed; a slow build falls back and is disposed when it lands', async () => {
  const blocked = { ...doc, decals: [{ ...star, x: 0.2, y: 0.25, scale: 0.3 }] }; // 창문 자리
  const r = await buildRaceBody(snapshot(detail(blocked, model('SPORTS', 'COMMON'))), { loadProcedural, ...neverTimer });
  assert.equal(r.source, 'procedural');
  assert.ok(!r.applied.includes('decals'));
  disposeRaceBody(r);

  let release;
  const slow = new Promise((res) => { release = res; });
  let fire;
  const late = buildRaceBody(snapshot(detail(doc)), { loadProcedural: () => slow, setTimer: (f) => { fire = f; return 1; }, clearTimer: () => {} });
  fire();
  const out = await late;
  assert.equal(out.source, 'fallback'); assert.equal(out.reason, 'timeout');
  const body = await loadProcedural(detail(doc));
  let freed = 0;
  body.traverse((o) => o.material?.addEventListener?.('dispose', () => freed++));
  release(body);
  await new Promise((r2) => setTimeout(r2, 10));
  assert.ok(freed > 0, 'late body is disposed, never swapped in');
});

test('the default kart wears the secondary colour on bumper and wing', async () => {
  const r = await buildRaceBody({ vehicleId: 'v', bodyColor: '#123456', secondaryColor: '#ABCDEF' });
  assert.deepEqual(r.applied, ['bodyColor', 'secondaryColor']);
  const mats = new Set();
  r.body.traverse((o) => o.material && mats.add(o.material));
  assert.ok(mats.has(toonMat('#abcdef')) && mats.has(toonMat('#123456')), 'body + secondary colour materials (toon 캐시)');
  const plain = new Set();
  makeKart().traverse((o) => o.material && plain.add(o.material));
  assert.ok(!plain.has(toonMat('#abcdef')));
});

test('appearance never reaches physics: every kart uses KART_PHYSICS and the 120 Hz checksum is identical whatever the look', async () => {
  const run = () => {
    const race = createRace({ seed: 7, hz: 120 });
    for (let i = 0; i < 900; i++) stepRace(race, { 0: { throttle: 1, brake: 0, steer: Math.sin(i / 40), drift: false, recover: false } });
    return race;
  };
  const plain = run();
  const r = await buildRaceBody(snapshot(detail(doc, model('SPORTS', 'ELITE'))), { loadProcedural, ...neverTimer }); // 화려한 외형을 만들어도
  const fancy = run();
  assert.equal(checksum(plain), checksum(fancy));
  for (const k of fancy.karts) assert.equal(k.cfg, KART_PHYSICS);
  disposeRaceBody(r);
});

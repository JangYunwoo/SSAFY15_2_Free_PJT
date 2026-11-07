import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import { currentLetterGoal, minimapEdgeArrow, LETTER_GOAL_NO_PLACE } from '../src/game/minimapMarkers.js';
import { itemToOpen, questItems } from '../src/game/letterQuest.js';
import { createLicenseTestRun, LICENSE_KIOSK } from '../src/game/licenseTestRun.js';
import { buildGangwonFishCart } from '../src/game/gangwonFishCart.js';
import { FARM_SHOP, FARM_SHOP_DOOR, FARM_SHOP_PIN, FARM_PLAZA } from '../src/game/farmIsland.js';
import { LANDMARKS } from '../src/game/seoulMap.js';
import { mapPlaces, searchMapPlaces } from '../src/game/mapSearch.js';
import { cabPlaces } from '../src/game/cabDestinations.js';

// 강원 생선 카트 배너 글씨 캔버스 흉내 (node 에는 DOM 이 없음 · gangwonFishCart.test.js 와 같은 흉내)
const ctx2d = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {}, width: 1 })), set: (o, k, v) => { o[k] = v; return true; } });
globalThis.document ??= { createElement: () => ({ style: {}, width: 0, height: 0, getContext: () => ctx2d }) };

test('edge arrow: null inside the circle, on the rim pointing at the target outside', () => {
  assert.equal(minimapEdgeArrow(50, 50, 40, 60, 70), null);
  assert.equal(minimapEdgeArrow(50, 50, 40, 90, 50), null, 'on the rim counts as inside');
  const east = minimapEdgeArrow(50, 50, 40, 500, 50);
  assert.deepEqual([east.x, east.y, east.angle], [90, 50, 0]);
  const north = minimapEdgeArrow(50, 50, 40, 50, -300);
  assert.ok(Math.abs(north.x - 50) < 1e-9 && Math.abs(north.y - 10) < 1e-9);
  assert.ok(Math.abs(north.angle + Math.PI / 2) < 1e-9);
  const diag = minimapEdgeArrow(0, 0, 10, 100, 100);
  assert.ok(Math.abs(Math.hypot(diag.x, diag.y) - 10) < 1e-9);
  assert.ok(Math.abs(diag.angle - Math.PI / 4) < 1e-9);
  assert.equal(minimapEdgeArrow(0, 0, 10, NaN, 5), null);
});

test('current letter goal uses the same pick as the ❗ button (unseen first, else the latest open one)', () => {
  const letters = [
    { code: 'a', action: 'namsan', done: false },
    { code: 'b', action: 'fishing_spot', done: false },
    { code: 'c', action: 'farming', done: true },
  ];
  assert.equal(currentLetterGoal(letters, []).code, 'a');
  assert.equal(currentLetterGoal(letters, ['a']).code, 'b');
  assert.equal(currentLetterGoal(letters, ['a', 'b']).code, 'b', 'all seen → latest open');
  assert.equal(currentLetterGoal(letters, ['a']), itemToOpen(questItems(letters), ['a']));
  assert.equal(currentLetterGoal(letters, 'not-an-array').code, 'a');
  assert.equal(currentLetterGoal([], []), null);
  assert.equal(currentLetterGoal([{ code: 'd', done: false }], []), null, 'no action → nothing to mark');
  assert.ok(LETTER_GOAL_NO_PLACE.includes('garage_draw'));
  assert.equal(currentLetterGoal([{ code: 'g', action: 'garage_draw', done: false }], []), null);
});

test('engine draws the letter goal through the existing target resolver and the license kiosk', () => {
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  const fn = engine.slice(engine.indexOf('  function letterMapGoal() {'), engine.indexOf('  async function guideMainStoryJob('));
  assert.match(fn, /currentLetterGoal\(letterQuest\.get\(\)\.letters, prefs\.get\(QUEST_SEEN_KEY\)\)/);
  assert.match(fn, /action === 'license' \? LICENSE_KIOSK : mainStoryJobTarget\(letter\.action\)/);
});

test('license test center is on the map: the 도봉운전면허시험장 landmark pin and the test reception kiosk', () => {
  const landmarks = readFileSync(new URL('../src/game/landmarks.js', import.meta.url), 'utf8');
  assert.ok(LANDMARKS.some((l) => l.id === 'license'));
  assert.match(landmarks, /license: Object\.freeze\(\{ mapLabel: '운전면허시험장', mapPriority: 3 \}\)/);
  assert.match(landmarks, /sign\('운전면허시험장', '도봉운전면허시험장 \(노원구\)'/);
  const world = { scene: new THREE.Scene(), interactables: [], landmarkPins: [], stations: [], piers: [] };
  createLicenseTestRun({ world, car: {}, mainStory: {}, ui: { set() {}, get: () => ({}) }, toast() {}, sfx: {},
    placeCar() {}, navigateTo() {}, playerPos: () => ({ x: 0, z: 0 }), member: () => true });
  const pin = world.landmarkPins.find((p) => p.id === 'license-test');
  assert.deepEqual([pin.name, pin.x, pin.z], ['운전면허 시험 접수', LICENSE_KIOSK.x, LICENSE_KIOSK.z]);
  assert.ok(searchMapPlaces(mapPlaces(world), '면허 시험').some((p) => p.name === '운전면허 시험 접수'));
  assert.ok(cabPlaces(world).some((p) => p.name === '운전면허 시험 접수'));
});

test('farm shop gets its own pin away from the farm island plaza pin, without a duplicate search entry', () => {
  assert.equal(FARM_SHOP_PIN.name, '농장 상점');
  assert.deepEqual([FARM_SHOP_PIN.x, FARM_SHOP_PIN.z], [FARM_SHOP_DOOR.retX, FARM_SHOP_DOOR.z]);
  assert.equal(FARM_SHOP_PIN.a.x, FARM_SHOP.x);
  const plaza = { x: (FARM_PLAZA.x0 + FARM_PLAZA.x1) / 2, z: (FARM_PLAZA.z0 + FARM_PLAZA.z1) / 2 };
  assert.ok(Math.hypot(FARM_SHOP_PIN.x - plaza.x, FARM_SHOP_PIN.z - plaza.z) > 6, 'not the same spot as the 농장섬 pin');
  const scene = readFileSync(new URL('../src/game/farmIslandScene.js', import.meta.url), 'utf8');
  assert.match(scene, /world\.landmarkPins\?\.push\(\{ \.\.\.FARM_SHOP_PIN \}\)/);
  assert.match(scene, /label: '농장 상점 들어가기', kind: 'shop', shop: 'farmshop', mapSearch: false/);
});

test('gangwon fish cart is pinned at its customer spot', () => {
  const world = { scene: new THREE.Scene(), interactables: [], landmarkPins: [], glowSpots: [], addCollider() {} };
  const spot = buildGangwonFishCart(world);
  const pin = world.landmarkPins.find((p) => p.id === 'gangwon-fish-cart');
  assert.deepEqual([pin.name, pin.x, pin.z], ['생선 판매 카트', spot.x, spot.z]);
});

// 작은 미니맵에도 큰 랜드마크(남산 · 경복궁 …)는 보이게: landmarks.js 핀은 major
test('landmark pins are marked major so the small minimap keeps them', () => {
  const src = readFileSync(new URL('../src/game/landmarks.js', import.meta.url), 'utf8');
  assert.match(src, /return \{ id, \.\.\.p, major: true, \.\.\.MAP_PIN_EMPHASIS\[id\]/);
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  assert.match(engine, /if \(!showNames && !l\.mapPriority && !l\.major\) continue;/);
});

// 2026-11-06: 작은 미니맵은 원만 — N 표식 · +/- 단추 · 지금 있는 곳 칩을 다시 붙이지 않게
test('small minimap shows only the circle (no north badge, zoom buttons or place chip)', () => {
  const hud = readFileSync(new URL('../src/components/WorldHud.jsx', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../src/styles/style.css', import.meta.url), 'utf8');
  for (const cls of ['map-north', 'map-zoom', 'map-place-chip']) {
    assert.doesNotMatch(hud, new RegExp(`className="${cls}"`), `${cls} should not render`);
    assert.doesNotMatch(css, new RegExp(`\\.${cls}\\b`), `${cls} style should be gone`);
  }
  assert.match(hud, /<canvas ref=\{mapRef\}/);
});

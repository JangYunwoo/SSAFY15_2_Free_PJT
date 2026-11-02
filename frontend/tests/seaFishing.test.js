import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { GANGWON_ISLAND, HX, HZ, NX, NZ, SeoulMap, T, WK, onGangwonIsland } from '../src/game/seoulMap.js';
import { isSeaFishingShore, isSeaFishingWater, nearestSeaFishingShore, seaFishingSpot } from '../src/game/seaFishingShore.js';
import { READY_TEXT, WorldSeaFishing, fishingTurnInput, fishingKeyEAction, waitAfterServerBite } from '../src/game/worldSeaFishing.js';
import { armBite, createBite } from '../src/game/fishingBite.js';
import { remoteFishingPose } from '../src/game/remoteFishingMotion.js';

const map = new SeoulMap();

test('another player sees the charge, cast and reel as distinct fishing motions', () => {
  const ready = remoteFishingPose('ready', 0, 0);
  const charged = remoteFishingPose('charge', 1, 0);
  const flying = remoteFishingPose('fly', 0.3, 0);
  const waiting = remoteFishingPose('wait', 1, 0);
  const reeling = remoteFishingPose('reel', 1, 0.2);
  assert.ok(charged.arm < ready.arm, 'charging lifts the rod');
  assert.ok(flying.distance > 0 && flying.distance < waiting.distance, 'the bobber travels during the cast');
  assert.notEqual(reeling.arm, waiting.arm, 'reeling moves the arm');
  assert.equal(remoteFishingPose('retrieve', 0.45, 0).distance, 0, 'retrieval brings the bobber back');
});

test('sea fishing is available at outer coasts, not in the river or on the water', () => {
  const { x, z } = GANGWON_ISLAND;
  assert.equal(isSeaFishingShore(map, x + 16, z + 31), true);
  assert.equal(isSeaFishingShore(map, x, z), false);
  assert.equal(isSeaFishingShore(map, x + 16, z + 35), false);

  let otherCoast = null;
  for (let tz = 3; tz < NZ - 3 && !otherCoast; tz++) for (let tx = 3; tx < NX - 3; tx++) {
    const k = map.i(tx, tz), px = tx + 0.5 - HX, pz = tz + 0.5 - HZ;
    if (map.tile[k] === T.SAND && !onGangwonIsland(px, pz) && isSeaFishingShore(map, px, pz)) {
      otherCoast = [px, pz]; break;
    }
  }
  assert.ok(otherCoast, 'sea fishing is not limited to Gangwon Island');
  const river = map.i(...map.t(0, 0));
  assert.notEqual(map.wk[river], WK.OUT);
  assert.equal(isSeaFishingShore(map, 0, 0), false);
});

test('sea fishing points the character toward open water without entering a game scene', () => {
  const { x, z } = GANGWON_ISLAND;
  const shore = seaFishingSpot(map, x + 16, z + 31);
  assert.ok(shore);
  assert.ok(Math.abs(Math.hypot(shore.dx, shore.dz) - 1) < 1e-8);
  const [tx, tz] = map.t(shore.x, shore.z);
  assert.equal(map.wk[map.i(tx, tz)], WK.OUT);
});

// Value: protects=김싸피 낚시 길 안내가 실제 바다 낚시가 되는 해안 칸을 고름; fails_when=고른 자리에서 '바다 낚시하기'가 안 뜸; why_new=길 안내 대상 신규; seam=none; no_claim=걷는 경로
test('nearest sea fishing shore from the city center is a spot where sea fishing actually starts', () => {
  const t0 = performance.now();
  const spot = nearestSeaFishingShore(map, 0, 0);
  assert.ok(spot);
  assert.equal(isSeaFishingShore(map, spot.x, spot.z), true);
  assert.ok(performance.now() - t0 < 500, 'shore search stays fast enough for a button press');
});

test('world fishing charges and casts toward the sea without switching scenes', () => {
  const fishing = Object.create(WorldSeaFishing.prototype);
  fishing.phase = 'ready';
  fishing.message = () => {};
  fishing.meter = () => {};
  fishing.tip = new THREE.Object3D();
  fishing.tmp = new THREE.Vector3();
  fishing.from = new THREE.Vector3();
  fishing.to = new THREE.Vector3();
  fishing.player = new THREE.Group();
  fishing.spot = { dx: 1, dz: 0 };
  fishing.press();
  assert.equal(fishing.phase, 'charge');
  fishing.power = 0.5;
  fishing.release();
  assert.equal(fishing.phase, 'fly');
  assert.ok(Math.abs(fishing.to.x - 12.6) < 1e-8);
});

test('A and D turn the fishing aim in place and the next cast follows it', () => {
  const fishing = Object.create(WorldSeaFishing.prototype);
  fishing.phase = 'ready';
  fishing.spot = { dx: 0, dz: 1 };
  const a = fishingTurnInput(new Set(['KeyA']));
  const d = fishingTurnInput(new Set(['KeyD']));
  assert.equal(a, 1);
  assert.equal(d, -1);
  assert.equal(fishingTurnInput(new Set(['KeyA', 'KeyD'])), 0);
  const cameraYaw = Math.PI - 0.45;
  const cameraAfterD = cameraYaw + fishing.turn(d, 1);
  assert.ok(fishing.spot.dx < -0.99 && fishing.spot.dz < 0.08, 'D turns screen-right from the fishing camera');
  assert.ok(Math.abs(cameraAfterD - (Math.atan2(fishing.spot.dx, fishing.spot.dz) + Math.PI - 0.45)) < 1e-8,
    'camera follows the same turn while retaining its initial offset');
  fishing.turn(a, 1);
  assert.ok(Math.abs(fishing.spot.dx) < 1e-8 && Math.abs(fishing.spot.dz - 1) < 1e-8, 'A turns screen-left');
  fishing.phase = 'wait';
  fishing.turn(d, 1);
  assert.ok(Math.abs(fishing.spot.dx) < 1e-8, 'aim stays fixed while the bobber is in the water');

  fishing.phase = 'charge'; fishing.held = true; fishing.power = 0;
  fishing.turn(d, 1);
  fishing.player = new THREE.Group();
  fishing.tip = new THREE.Object3D(); fishing.tmp = new THREE.Vector3();
  fishing.from = new THREE.Vector3(); fishing.to = new THREE.Vector3();
  fishing.meter = () => {}; fishing.message = () => {};
  fishing.release();
  assert.ok(fishing.to.x < -6.5 && fishing.to.z < 0.5, 'the cast uses the turned direction');
});

test('a cast starts only after the bobber lands in open sea, never on land', async () => {
  const tiles = new Uint8Array(100).fill(T.SAND), waterKinds = new Uint8Array(100);
  const landingMap = {
    tile: tiles, wk: waterKinds,
    t: (x, z) => [Math.floor(x), Math.floor(z)],
    inb: (x, z) => x >= 0 && z >= 0 && x < 10 && z < 10,
    i: (x, z) => z * 10 + x,
  };
  const fishing = Object.create(WorldSeaFishing.prototype);
  fishing.phase = 'charge'; fishing.held = true; fishing.power = 0;
  fishing.map = landingMap; fishing.player = new THREE.Group(); fishing.spot = { dx: 1, dz: 0 };
  fishing.tip = new THREE.Object3D(); fishing.tmp = new THREE.Vector3();
  fishing.from = new THREE.Vector3(); fishing.to = new THREE.Vector3();
  fishing.bobber = { position: new THREE.Vector3() };
  fishing.line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]));
  fishing.avatar = { joints: { armR: { rotation: { x: 0, z: 0 } } } };
  fishing.arm = fishing.armX = 0;
  fishing.message = () => {}; fishing.meter = () => {};
  let casts = 0;
  fishing.onCast = () => { casts++; return { name: '송사리', difficulty: 0 }; };

  fishing.release();
  assert.equal(casts, 0, 'release alone must not create a catch');
  assert.equal(isSeaFishingWater(landingMap, fishing.to.x, fishing.to.z), false);
  fishing.update(0.6, 0);
  assert.equal(fishing.phase, 'retrieve');
  assert.equal(casts, 0, 'a land landing must not call the server');

  tiles[landingMap.i(...landingMap.t(fishing.to.x, fishing.to.z))] = T.WATER;
  waterKinds[landingMap.i(...landingMap.t(fishing.to.x, fishing.to.z))] = WK.OUT;
  fishing.phase = 'charge'; fishing.held = true;
  fishing.release();
  assert.equal(casts, 0);
  fishing.update(0.6, 0);
  assert.equal(fishing.phase, 'wait');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(casts, 1);
});

test('the server-decided bite time replaces the client wait and sends the bobber spot', async () => {
  const fishing = Object.create(WorldSeaFishing.prototype);
  const tiles = new Uint8Array(100).fill(T.WATER), waterKinds = new Uint8Array(100).fill(WK.HAN);
  fishing.map = { tile: tiles, wk: waterKinds, t: (x, z) => [Math.floor(x), Math.floor(z)], inb: (x, z) => x >= 0 && z >= 0 && x < 10 && z < 10, i: (x, z) => z * 10 + x };
  fishing.phase = 'fly'; fishing.flyT = 0;
  fishing.castToken = 1;
  fishing.from = new THREE.Vector3(); fishing.to = new THREE.Vector3(2.5, 0, 3.5);
  fishing.bobber = { position: new THREE.Vector3() }; fishing.tip = new THREE.Object3D(); fishing.tmp = new THREE.Vector3();
  fishing.line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]));
  fishing.avatar = { joints: { armR: { rotation: { x: 0, z: 0 } } } };
  fishing.arm = fishing.armX = 0; fishing.message = () => {}; fishing.meter = () => {};
  let sent = null;
  fishing.onCast = (spot) => { sent = spot; return { castId: 'c1', difficulty: 0.2, biteInMs: 6000 }; };
  fishing.update(0.6, 0);
  assert.equal(fishing.phase, 'wait');
  fishing.update(0.5, 0);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(sent, { x: 2.5, z: 3.5, water: 'han' });
  assert.ok(Math.abs(fishing.run.biteAt - fishing.run.t - 5.5) < 1e-9, `the bite follows the server (${fishing.run.biteAt})`);
  assert.equal(waitAfterServerBite(4000, 10), 0);
});

// 연타 장면을 꾸미는 부분 객체 (DOM 없이)
function hookingFishing({ fish = { castId: 'c1', name: '참돔', grade: 'B', hook: { presses: 3, windowMs: 2000 } }, onCatch } = {}) {
  const fishing = Object.create(WorldSeaFishing.prototype);
  const messages = [];
  fishing.message = (text) => messages.push(text);
  fishing.meter = () => {};
  fishing.phase = 'wait'; fishing.castToken = 1; fishing.caught = 0; fishing.held = false;
  fishing.fish = fish; fishing.onCatch = onCatch;
  fishing.run = armBite(createBite(), 1, { ...fish.hook }, () => 0.5);
  fishing.bobber = { position: new THREE.Vector3() };
  fishing.from = new THREE.Vector3(); fishing.tmp = new THREE.Vector3();
  fishing.tip = new THREE.Object3D();
  fishing.line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]));
  fishing.avatar = { joints: { armR: { rotation: { x: 0, z: 0 } } } };
  fishing.arm = fishing.armX = 0;
  return { fishing, messages };
}

test('waiting for the server bite time never punishes an early press', () => {
  const { fishing, messages } = hookingFishing();
  fishing.run = createBite(); // 서버 응답 전
  fishing.press();
  assert.equal(fishing.phase, 'wait');
  assert.match(messages.at(-1), /확인하는 중/);
});

test('pressing before the real bite scares the fish away', () => {
  const { fishing, messages } = hookingFishing();
  fishing.tap();
  assert.equal(fishing.phase, 'retrieve');
  assert.match(messages.at(-1), /너무 일찍/);
  fishing.update(0.5, 0);
  assert.equal(fishing.phase, 'caught');
  assert.match(messages.at(-1), /달아났어요/);
});

test('E pulls while the bobber is in the water and ends fishing otherwise', () => {
  assert.equal(fishingKeyEAction('wait'), 'tap');
  assert.equal(fishingKeyEAction('bite'), 'tap');
  assert.equal(fishingKeyEAction('ready'), 'end');
  assert.equal(fishingKeyEAction('fly'), 'ignore');
  assert.equal(fishingKeyEAction('claim'), 'ignore');
});

test('missing the mash window lets the fish escape', () => {
  const { fishing, messages } = hookingFishing();
  fishing.update(1.05, 0);
  assert.equal(fishing.phase, 'bite');
  fishing.tap();
  fishing.update(2.1, 0);
  assert.equal(fishing.phase, 'retrieve');
  assert.match(messages.at(-1), /놓쳤어요/);
});

test('species and length stay hidden until the mash lands the fish, and the mash result is sent', async () => {
  let sent = null;
  const { fishing, messages } = hookingFishing({ onCatch: async (fish, hook) => { sent = { fish, hook }; return { name: '참돔', lengthCm: 40, salePrice: 280 }; } });
  fishing.update(1.05, 0);
  assert.equal(fishing.phase, 'bite');
  assert.match(messages.at(-1), /연타! \(3번\)/);
  for (let i = 0; i < 3; i++) { fishing.update(0.1, 0); fishing.tap(); }
  assert.equal(fishing.phase, 'claim');
  assert.ok(messages.every((text) => !/참돔|40cm/.test(text)));
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(sent.hook, { presses: 3, hookMs: Math.ceil(fishing.run.lastPressMs) });
  assert.equal(sent.fish.castId, 'c1');
  assert.equal(fishing.phase, 'retrieve');
  fishing.update(0.5, 0);
  assert.equal(fishing.phase, 'caught');
  assert.match(messages.at(-1), /참돔 40cm 낚았다/);
});

// Value: protects=낚은 물고기 · 카드가 저절로 사라지지 않고 Space · E · 클릭으로만 내려놓임; fails_when=카드가 시간이 지나면 닫히거나 내려놓는 누름으로 바로 던짐; why_new=내려놓기 신규; seam=engine 이 Space/클릭은 press, E 는 fishingKeyEAction 으로 보냄; no_claim=3D 물고기 모양
test('a landed fish and its card stay until Space, E or click puts them down, and that press never casts', async () => {
  const { fishing, messages } = hookingFishing({ onCatch: async () => ({ name: '참돔', lengthCm: 40, color: '#d67768', grade: 'A' }) });
  fishing.scene = new THREE.Scene();
  fishing.cardEl = { hidden: true, innerHTML: '' };
  fishing.bobber.visible = true;
  fishing.update(1.05, 0);
  for (let i = 0; i < 3; i++) { fishing.update(0.1, 0); fishing.tap(); }
  await new Promise((resolve) => setImmediate(resolve));
  fishing.update(0.5, 0);
  assert.equal(fishing.phase, 'caught');
  assert.equal(fishing.holding, true);
  assert.equal(fishing.cardEl.hidden, false);
  assert.match(fishing.cardEl.innerHTML, /Space · E · 클릭으로 내려놓기/);
  assert.ok(fishing.heldFish && fishing.heldFish.parent === fishing.scene, 'the fish hangs in the scene');
  assert.equal(fishing.bobber.visible, false, 'the fish replaces the bobber on the line');

  fishing.press(); // 연타하던 손이 곧바로 누름 → 무시
  assert.equal(fishing.phase, 'caught');
  fishing.release();
  for (let i = 0; i < 100; i++) fishing.update(0.1, i * 0.1); // 10초가 지나도 그대로
  assert.equal(fishing.phase, 'caught');
  assert.equal(fishing.cardEl.hidden, false);
  assert.equal(fishingKeyEAction(fishing.phase, fishing.holding), 'dismiss');

  fishing.press();
  assert.equal(fishing.phase, 'ready', 'Space or click puts the fish down');
  assert.equal(fishing.cardEl.hidden, true);
  assert.equal(fishing.heldFish, null);
  assert.equal(fishing.scene.children.length, 0, 'the fish mesh is removed');
  assert.equal(fishing.bobber.visible, true);
  assert.equal(messages.at(-1), READY_TEXT);
  fishing.update(0.5, 0);
  assert.equal(fishing.phase, 'ready', 'holding the dismiss press does not start charging');
  fishing.release();
  assert.equal(fishing.phase, 'ready', 'releasing the dismiss press does not cast');
  fishing.press();
  assert.equal(fishing.phase, 'charge', 'a fresh press charges the next cast');
});

test('E puts a landed fish down, while failure messages still clear by themselves', () => {
  const { fishing } = hookingFishing();
  fishing.phase = 'caught'; fishing.holding = true; fishing.dismissT = 0;
  assert.equal(fishingKeyEAction('caught', true), 'dismiss');
  assert.equal(fishing.dismiss(), true);
  assert.equal(fishing.phase, 'ready');
  assert.equal(fishing.dismiss(), false, 'nothing to put down any more');
  assert.equal(fishingKeyEAction('caught', false), 'ignore', 'E does not skip a failure message');

  fishing.phase = 'wait'; fishing.run = armBite(createBite(), 1, { presses: 3, windowMs: 2000 }, () => 0.5);
  fishing.tap(); // 너무 일찍 → 실패
  fishing.update(0.5, 0);
  assert.equal(fishing.phase, 'caught');
  assert.equal(fishing.holding, false);
  fishing.update(2, 0);
  assert.equal(fishing.phase, 'ready', 'a failure result returns to ready automatically');
});

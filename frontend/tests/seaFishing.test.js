import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { GANGWON_ISLAND, HX, HZ, NX, NZ, SeoulMap, T, WK, onGangwonIsland } from '../src/game/seoulMap.js';
import { isSeaFishingShore, nearestSeaFishingShore, seaFishingSpot } from '../src/game/seaFishingShore.js';
import { WorldSeaFishing, reelBarAfterPress, reelBarAfterTick, reelFishAfterTick, reelProgressAfterTick } from '../src/game/worldSeaFishing.js';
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

test('waiting for a cast response never punishes an early press', () => {
  const fishing = Object.create(WorldSeaFishing.prototype);
  fishing.phase = 'wait'; fishing.waitT = 0; fishing.fish = null;
  let message = '';
  fishing.message = (text) => { message = text; };
  fishing.press();
  assert.equal(fishing.phase, 'wait');
  assert.match(message, /확인하는 중/);
});

test('reel bar rises a fixed step per press, holds while pressed, and falls when released', () => {
  const fishing = Object.create(WorldSeaFishing.prototype);
  fishing.phase = 'reel';
  fishing.held = false;
  fishing.barPos = 0.2;
  fishing.barEl = { style: {} };
  fishing.press();
  assert.ok(Math.abs(fishing.barPos - 0.28) < 1e-8);
  fishing.press();
  assert.ok(Math.abs(fishing.barPos - 0.28) < 1e-8, 'holding does not auto-repeat');
  fishing.release();
  fishing.press();
  assert.ok(Math.abs(fishing.barPos - 0.36) < 1e-8);

  assert.ok(Math.abs(reelBarAfterPress(0.2) - 0.28) < 1e-8);
  assert.ok(Math.abs(reelBarAfterPress(0.65) - 0.7) < 1e-8);
  assert.equal(reelBarAfterTick(0.35, 0.5, true), 0.35);
  assert.ok(Math.abs(reelBarAfterTick(0.35, 0.5, false) - 0.24) < 1e-8);
  assert.equal(reelBarAfterTick(0.1, 1, false), 0);
});

test('fish movement is capped at a slower rate', () => {
  assert.ok(Math.abs(reelFishAfterTick(0.2, 0.9, 0.5) - 0.31) < 1e-8);
  assert.ok(Math.abs(reelFishAfterTick(0.8, 0.1, 0.5) - 0.69) < 1e-8);
});

test('reel progress takes 1.5 times longer to fill and drain', () => {
  assert.ok(Math.abs(reelProgressAfterTick(0.3, true, 1) - 0.5) < 1e-8);
  assert.ok(Math.abs(reelProgressAfterTick(0.3, false, 1) - (0.3 - 0.22 / 1.5)) < 1e-8);
});

test('species and length stay hidden until the catch is reeled in', async () => {
  const fishing = Object.create(WorldSeaFishing.prototype);
  const messages = [];
  fishing.message = (text) => messages.push(text);
  fishing.meter = () => {};
  fishing.phase = 'wait'; fishing.waitT = 0; fishing.castToken = 1;
  fishing.fish = { name: '참돔', difficulty: 0.78, lengthCm: 40 };
  fishing.onCatch = async () => ({ name: '참돔', lengthCm: 40, salePrice: 280 });
  fishing.caught = 0; fishing.held = true;
  fishing.progress = 0.99; fishing.barPos = 0.2;
  fishing.fishPos = fishing.fishTarget = 0.3; fishing.fishT = 1;
  fishing.barEl = { style: {} }; fishing.fishEl = { style: {} };
  fishing.progressEl = { style: {} }; fishing.reelEl = { hidden: false };
  fishing.bobber = { position: new THREE.Vector3() };
  fishing.from = new THREE.Vector3(); fishing.tmp = new THREE.Vector3();
  fishing.tip = new THREE.Object3D();
  fishing.line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]));
  fishing.avatar = { joints: { armR: { rotation: { x: 0, z: 0 } } } };
  fishing.arm = fishing.armX = 0;

  fishing.update(0.1, 0);
  assert.equal(fishing.phase, 'bite');
  assert.equal(messages.at(-1), '입질! 지금 Space 또는 마우스를 누르세요!');
  fishing.phase = 'reel';
  fishing.update(0.1, 0);
  assert.equal(fishing.phase, 'claim');
  assert.ok(messages.every((text) => !/참돔|40cm/.test(text)));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(fishing.phase, 'retrieve');
  assert.ok(messages.every((text) => !/참돔|40cm/.test(text)));
  fishing.update(0.5, 0);
  assert.equal(fishing.phase, 'caught');
  assert.match(messages.at(-1), /참돔 40cm 낚았다/);
});

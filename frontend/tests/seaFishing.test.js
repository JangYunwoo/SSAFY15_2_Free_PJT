import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import * as THREE from 'three';
import { GANGWON_ISLAND, HX, HZ, NX, NZ, SeoulMap, T, WK, onGangwonIsland } from '../src/game/seoulMap.js';
import { isSeaFishingShore, isSeaFishingWater, nearestSeaFishingShore, seaFishingSpot } from '../src/game/seaFishingShore.js';
import { READY_TEXT, SHOWCASE_SECONDS, WorldSeaFishing, fishingGear, fishingTurnInput, setBobberGlow, showcaseHeading, showcaseOrbit, waitAfterServerBite } from '../src/game/worldSeaFishing.js';
import { armBite, createBite, tickBite } from '../src/game/fishingBite.js';
import { remoteFishingPose } from '../src/game/remoteFishingMotion.js';
import { FishShowcase } from '../src/game/fishShowcase.js';

const map = new SeoulMap();

test('the fishing mash card shows a Space keycap to the left of the progress bars', () => {
  const source = readFileSync(new URL('../src/game/worldSeaFishing.js', import.meta.url), 'utf8');
  assert.match(source, /class="sea-fishing-mash" hidden><kbd class="sea-fishing-mash-key">Space<\/kbd><div class="sea-fishing-mash-bars"/);
  assert.match(source, /클릭으로도 가능/);
});

test('the fishing timer is emphasized during the final second only', () => {
  const fishing = Object.create(WorldSeaFishing.prototype);
  const states = [];
  fishing.mashEl = {};
  fishing.mashFillEl = { style: {} };
  fishing.mashTimeEl = { style: {}, classList: { toggle: (name, on) => states.push([name, on]) } };
  fishing.mashCountEl = {};
  for (const hookMs of [999, 1000, 0]) fishing.mash({ challenge: { windowMs: 2000, presses: 8 }, hookMs, presses: 2 });
  assert.deepEqual(states, [['urgent', false], ['urgent', true], ['urgent', false]]);
});

test('only accepted taps animate the fishing keycap while the mash card is open', () => {
  const fishing = Object.create(WorldSeaFishing.prototype);
  fishing.phase = 'bite';
  fishing.run = { ...createBite(), phase: 'hook', challenge: { presses: 8 }, hookMs: 100 };
  fishing.mash = () => {};
  let animations = 0;
  fishing.mashKeyEl = { animate: () => { animations++; } };
  fishing.tap();
  fishing.tap();
  assert.equal(animations, 1);
  fishing.run.hookMs = 200;
  fishing.tap();
  assert.equal(animations, 2);
});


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
  // Measure work done by this process, not time spent descheduled by a busy CI
  // runner while another test file is consuming the available CPU.
  const cpu0 = process.cpuUsage();
  const spot = nearestSeaFishingShore(map, 0, 0);
  assert.ok(spot);
  assert.equal(isSeaFishingShore(map, spot.x, spot.z), true);
  const cpu = process.cpuUsage(cpu0);
  assert.ok((cpu.user + cpu.system) / 1000 < 500, 'shore search stays fast enough for a button press');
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
  assert.equal(messages.at(-1), '입질이다! 빠르게 연타!');
  for (let i = 0; i < 3; i++) { fishing.update(0.1, 0); fishing.tap(); }
  assert.equal(fishing.phase, 'claim');
  assert.ok(messages.every((text) => !/참돔|40cm/.test(text)));
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(sent.hook, { presses: 3, hookMs: Math.ceil(fishing.run.lastPressMs) });
  assert.equal(sent.fish.castId, 'c1');
  assert.equal(fishing.phase, 'retrieve');
  fishing.update(0.5, 0);
  assert.equal(fishing.phase, 'caught');
  // 2026-11-07: 결과는 칸별(등급·어종·크기 / 누적·판매가·도감)로 그린다 (catchParts)
  assert.deepEqual(messages.at(-1).headline, ['참돔', '40cm']);
  assert.deepEqual(messages.at(-1).stats, ['지금까지 1마리', '판매가 280냥']);
});

// Value: protects=낚은 물고기 · 카드가 저절로 사라지지 않고 Space · 클릭으로만 내려놓임; fails_when=카드가 시간이 지나면 닫히거나 내려놓는 누름으로 바로 던짐; why_new=내려놓기 신규; seam=engine 이 Space/클릭은 press, E 는 언제나 낚시 그만하기; no_claim=3D 물고기 모양
test('a landed fish and its card stay until Space or click puts them down, and that press never casts', async () => {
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
  assert.match(fishing.cardEl.innerHTML, /Space · 클릭으로 내려놓기 · E 낚시 그만하기/);
  assert.ok(fishing.heldFish && fishing.heldFish.parent === fishing.scene, 'the fish hangs in the scene');
  assert.equal(fishing.bobber.visible, false, 'the fish replaces the bobber on the line');

  fishing.press(); // 연타하던 손이 곧바로 누름 → 무시
  assert.equal(fishing.phase, 'caught');
  fishing.release();
  for (let i = 0; i < 100; i++) fishing.update(0.1, i * 0.1); // 10초가 지나도 그대로
  assert.equal(fishing.phase, 'caught');
  assert.equal(fishing.cardEl.hidden, false);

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

test('dismiss puts a landed fish down, while failure messages still clear by themselves', () => {
  const { fishing } = hookingFishing();
  fishing.phase = 'caught'; fishing.holding = true; fishing.dismissT = 0;
  assert.equal(fishing.dismiss(), true);
  assert.equal(fishing.phase, 'ready');
  assert.equal(fishing.dismiss(), false, 'nothing to put down any more');

  fishing.phase = 'wait'; fishing.run = armBite(createBite(), 1, { presses: 3, windowMs: 2000 }, () => 0.5);
  fishing.tap(); // 너무 일찍 → 실패
  fishing.update(0.5, 0);
  assert.equal(fishing.phase, 'caught');
  assert.equal(fishing.holding, false);
  fishing.update(2, 0);
  assert.equal(fishing.phase, 'ready', 'a failure result returns to ready automatically');
});

// Value: protects=낚은 직후 물고기를 얼굴 앞에 띄우고 카메라가 오른쪽 → 정면 → 왼쪽으로 반 바퀴, Space 로 건너뛰면 카드가 뜸; fails_when=카메라가 뒤에서 시작하거나 정면을 지나지 않거나 왼쪽에서 끝나지 않거나 Space 가 바로 내려놓기가 됨; why_new=보여 주기 카메라 방향 변경; seam=engine 이 showcaseView 로 카메라를 덮어씀; no_claim=실제 화면 구도
test('a landed fish gets a right-front-left showcase camera that Space skips before the card appears', async () => {
  const dir = { dx: 0, dz: 1 }, c = { x: 0, y: 2, z: 0 };
  const start = showcaseOrbit(c, dir.dx, dir.dz, 0.6, 0), mid = showcaseOrbit(c, dir.dx, dir.dz, 0.6, 0.5), end = showcaseOrbit(c, dir.dx, dir.dz, 0.6, 1);
  assert.ok(start.pos.x < 0 && Math.abs(start.pos.z) < 1e-9, 'starts on the right side');
  assert.ok(mid.pos.z > 0 && Math.abs(mid.pos.x) < 1e-9, 'passes through the front');
  assert.ok(end.pos.x > 0 && Math.abs(end.pos.z) < 1e-9, 'ends on the left side');
  const head = new THREE.Vector3(1, 0, 0).applyEuler(new THREE.Euler(0, showcaseHeading(dir.dx, dir.dz), 0));
  const startToCam = new THREE.Vector3(start.pos.x - c.x, 0, start.pos.z - c.z).normalize();
  assert.ok(head.dot(startToCam) > 0.99, 'the fish still faces the camera at the start');

  const { fishing } = hookingFishing({ onCatch: async () => ({ name: '참돔', lengthCm: 40, color: '#d67768', grade: 'A', shape: 'deep' }) });
  fishing.scene = new THREE.Scene();
  fishing.cardEl = { hidden: true, innerHTML: '' };
  const head3 = new THREE.Object3D(); head3.position.set(0, 1.6, 0);
  const root = new THREE.Group(), armL = new THREE.Group(), armR = new THREE.Group();
  const handL = new THREE.Object3D(), handR = new THREE.Object3D();
  armL.position.set(-.3, 1.2, 0); armR.position.set(.3, 1.2, 0);
  handL.position.y = handR.position.y = -.4;
  armL.add(handL); armR.add(handR); root.add(armL, armR, head3);
  fishing.avatar = { root, joints: { head: head3, armL, armR, handL, handR } };
  fishing.rod = new THREE.Group();
  fishing.spot = { dx: 0, dz: 1 };
  fishing.update(1.05, 0);
  for (let i = 0; i < 3; i++) { fishing.update(0.1, 0); fishing.tap(); }
  await new Promise((resolve) => setImmediate(resolve));
  fishing.update(0.5, 0);
  assert.equal(fishing.phase, 'caught');
  assert.ok(fishing.showcase, 'the showcase starts');
  assert.equal(fishing.rod.visible, false, 'the rod is hidden while both hands hold the fish');
  assert.equal(fishing.line.visible, false, 'the fishing line does not cross the held fish');
  assert.equal(fishing.cardEl.hidden, true, 'the card waits for the showcase');
  fishing.update(0.1, 0.1);
  const v1 = fishing.showcaseView();
  assert.equal(armL.rotation.x, -1.25, 'the actual avatar pose holds the fish');
  fishing.update(0.5, 0.6);
  const v2 = fishing.showcaseView();
  assert.ok(v1 && v2 && Math.hypot(v1.pos.x - v2.pos.x, v1.pos.z - v2.pos.z) > 0.05, 'the camera moves around the fish');
  fishing.press();
  assert.equal(fishing.showcase, null, 'Space skips');
  assert.equal(fishing.showcaseView(), null);
  assert.equal(fishing.phase, 'caught', 'skipping does not put the fish down');
  assert.equal(fishing.cardEl.hidden, false, 'the card appears after the showcase');
  assert.equal(fishing.rod.visible, true, 'the rod returns after the showcase');
  assert.equal(fishing.line.visible, true, 'the line returns when the fish hangs from the rod');
  assert.ok(SHOWCASE_SECONDS >= 2.5 && SHOWCASE_SECONDS <= 4);
});

// Value: protects=밤에는 찌 케미가 형광으로 빛남; fails_when=밤에도 낮 색이거나 낮에 빛무리가 남음; why_new=밤 형광 찌 신규; seam=engine 이 dayNight night 를 setNight 로; no_claim=실제 밝기
test('the bobber chem light glows fluorescent at night only', () => {
  const { bobber } = fishingGear();
  setBobberGlow(bobber, 0);
  const day = bobber.getObjectByName('chem').material.color.getHexString();
  setBobberGlow(bobber, 1);
  const night = bobber.getObjectByName('chem').material.color.getHexString();
  assert.equal(day, 'e8413a');
  assert.equal(night, 'b6ff3c');
});

test('a landed owned fish is shared when the pose starts, but a stale cast or changed account never shares it', async () => {
  const engine=readFileSync(new URL('../src/game/engine.js',import.meta.url),'utf8');
  const setup=engine.slice(engine.indexOf('  const seaFishing = new WorldSeaFishing'),engine.indexOf('  let seaFishingView'));
  const save={playerId:'owner',member:true,authenticated:true,persist(){}}, calls=[], S={};
  const caught={id:'owned-fish',name:'붕어',lengthCm:12};
  const fishingApi={claim:async()=>caught,showcase:async id=>calls.push(id)};
  const fishing=runInNewContext(setup+';seaFishing',{
    FishShowcase,save,S,fishingApi,world:{},floaters:{},
    FishingRodCare: class { caught() {} },
    WorldSeaFishing:class{constructor(_scene,_hud,onCatch){this.onCatch=onCatch;this.castToken=1;}}
  });
  await fishing.onCatch({castId:'cast'},{});
  assert.deepEqual(calls,[], 'claiming alone does not show a floating fish to others');
  fishing.onShowcase(caught);
  assert.deepEqual(calls,['owned-fish']);assert.equal(S.dex['붕어'],12);
  calls.length=0;
  let finish;
  fishingApi.claim=()=>new Promise(resolve=>{finish=resolve;});
  let pending=fishing.onCatch({castId:'stale'},{});fishing.castToken++;finish(caught);await pending;
  fishing.onShowcase(caught);
  assert.deepEqual(calls,[]);
  pending=fishing.onCatch({castId:'old-owner'},{});save.playerId='another-owner';finish(caught);await pending;
  fishing.onShowcase(caught);
  assert.deepEqual(calls,[]);
  save.member=false;await fishing.onCatch(caught,{});fishing.onShowcase(caught);assert.deepEqual(calls,[]);
});

test('the held catch look is shared only while the angler is holding the fish', () => {
  const fishing = Object.create(WorldSeaFishing.prototype);
  fishing.phase = 'caught';
  fishing.holding = true;
  fishing.heldCatch = { name: '고등어', speciesCode: 'MACKEREL', shape: 'tuna', color: '#3366aa', grade: 'A', lengthCm: 31, price: 900 };
  assert.deepEqual(fishing.heldFishLook(), { speciesCode: 'MACKEREL', shape: 'tuna', color: '#3366aa', grade: 'A', lengthCm: 31 });
  fishing.holding = false;
  assert.equal(fishing.heldFishLook(), null);
  fishing.holding = true;
  fishing.phase = 'ready';
  assert.equal(fishing.heldFishLook(), null);
});

test('other residents see the caught fish hanging from the rod', () => {
  const others = readFileSync(new URL('../src/game/others.js', import.meta.url), 'utf8');
  assert.match(others, /buildCaughtFish\(r\.catchLook/);
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  assert.match(engine, /fish: caughtLook/);
  const net = readFileSync(new URL('../src/game/net.js', import.meta.url), 'utf8');
  assert.match(net, /this\.on\.fishing\?\.\(m\.id, m\.phase, m\.fish\)/);
});

// 실시간 입질: 서버 신호(내 castId 만)로 입질 · 처음 당기기를 서버에 한 번 기록 · 일찍 당겨도 서버에 알림
function liveFishing() {
  const fishing = Object.create(WorldSeaFishing.prototype);
  fishing.phase = 'wait'; fishing.castToken = 7; fishing.message = () => {}; fishing.mash = () => {}; fishing.showMark = () => {}; fishing.meter = () => {};
  fishing.run = createBite();
  fishing.fish = { castId: 'c1', liveBite: true, hook: { presses: 2, windowMs: 1000 } };
  fishing.armFromFish(fishing.fish);
  return fishing;
}

test('live bite: only my cast signal triggers the bite, and the first pull is recorded once on the server', async () => {
  const fishing = liveFishing();
  assert.equal(fishing.run.live, true);
  assert.equal(fishing.run.biteAt, null, 'no bite time from the cast response');
  fishing.liveSignal({ t: 'fish-bite', castId: 'other', kind: 'bite' });
  assert.equal(fishing.run.biteAt, null, "someone else's signal is ignored");
  fishing.liveSignal({ t: 'fish-bite', castId: 'c1', kind: 'nibble' });
  assert.equal(fishing.run.lastNibbleAt, fishing.run.t);
  fishing.liveSignal({ t: 'fish-bite', castId: 'c1', kind: 'bite' });
  assert.equal(tickBite(fishing.run, 0.016), 'bite');
  fishing.phase = 'bite';
  const hooks = [];
  fishing.onHook = (fish) => { hooks.push(fish.castId); return { hooked: true }; };
  fishing.tap();
  fishing.run.hookMs += 200;
  let landed = 0;
  fishing.land = () => { landed++; };
  fishing.tap();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(hooks, ['c1'], 'one hook request per cast');
  assert.equal(landed, 1);
});

test('live bite: pulling during the wait is early and still tells the server', async () => {
  const fishing = liveFishing();
  const hooks = [];
  fishing.onHook = (fish) => { hooks.push(fish.castId); return Promise.reject(new Error('너무 일찍')); };
  let retrieved = 0;
  fishing.retrieve = () => { retrieved++; };
  fishing.tap();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(hooks, ['c1']);
  assert.equal(retrieved, 1);
  assert.match(fishing.pendingResult.text, /너무 일찍/);
});

test('live bite: when the realtime signal is missed, polling finds the bite', async () => {
  const fishing = liveFishing();
  let polls = 0;
  fishing.onPoll = () => { polls++; return { bite: polls >= 2, nibbles: 1 }; };
  fishing.pollSignal(2.1);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(fishing.run.biteAt, null);
  assert.equal(fishing.run.lastNibbleAt, fishing.run.t, 'missed nibble is shown');
  fishing.pollSignal(1.6);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(polls, 2);
  assert.notEqual(fishing.run.biteAt, null);
});

test('engine wires the live bite signal, hook and poll to the fishing api', () => {
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  const net = readFileSync(new URL('../src/game/net.js', import.meta.url), 'utf8');
  assert.match(net, /case 'fish-bite': this\.on\.fishBite\?\.\(m\)/);
  assert.match(engine, /fishBite: message => seaFishing\.liveSignal\(message\)/);
  assert.match(engine, /fishingApi\.hook\(fish\.castId\)/);
  assert.match(engine, /fishingApi\.signal\(fish\.castId\)/);
});


test('chat cancels charging without casting and leaves an existing bite running', () => {
  const fishing = Object.create(WorldSeaFishing.prototype);
  const meters = [], messages = [];
  fishing.meter = (value) => meters.push(value); fishing.message = (value) => messages.push(value);
  Object.assign(fishing, { phase: 'charge', held: true, chargeT: 2, power: 0.8 });
  fishing.cancelInput();
  assert.equal(fishing.phase, 'ready'); assert.equal(fishing.held, false);
  assert.equal(fishing.chargeT, 0); assert.equal(fishing.power, 0);
  fishing.release(); assert.equal(fishing.phase, 'ready');
  assert.deepEqual(meters, [null]); assert.deepEqual(messages, [READY_TEXT]);
  const run = { hookMs: 300, presses: 2 };
  Object.assign(fishing, { phase: 'bite', held: true, run });
  fishing.cancelInput();
  assert.equal(fishing.phase, 'bite'); assert.equal(fishing.held, false);
  assert.equal(fishing.run, run); assert.equal(run.hookMs, 300); assert.equal(run.presses, 2);
});

function blurFishing(fishing, mode = 'world') {
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  const blur = engine.slice(engine.indexOf('  const onBlur ='), engine.indexOf('  const onFocus ='));
  const actions = [];
  const context = { worldFocused: true, keys: new Set(['Space', 'KeyW']), stick: {}, mode, freeCam: null,
    seaFishing: fishing, cancelCanvasDrag: () => actions.push('drag'), coop: { release: () => actions.push('coop') },
    pointerLook: { release: () => actions.push('pointerLook') },
    mini: { cancelInput: () => actions.push('mini') },
    endSeaFishing: () => { fishing.phase = 'off'; actions.push('end'); } };
  runInNewContext(`${blur}\nonBlur();`, context);
  return { context, actions };
}

test('Alt+Tab preserves an active cast, bite, pending catch and showcase while clearing held controls', () => {
  for (const phase of ['ready', 'fly', 'wait', 'bite', 'claim', 'retrieve', 'caught']) {
    const fishing = Object.create(WorldSeaFishing.prototype);
    const fish = { castId: 'cast-before-alt-tab' }, run = { hookMs: 300, presses: 2 };
    const result = { caught: true }, showcase = { elapsed: 1 };
    Object.assign(fishing, { phase, held: true, castToken: 7, fish, run, pendingResult: result, showcase });
    const { context, actions } = blurFishing(fishing);
    assert.equal(fishing.active, true, phase);
    assert.equal(fishing.phase, phase);
    assert.equal(fishing.held, false);
    assert.equal(fishing.castToken, 7);
    assert.equal(fishing.fish, fish); assert.equal(fishing.run, run);
    assert.equal(fishing.pendingResult, result); assert.equal(fishing.showcase, showcase);
    assert.equal(run.hookMs, 300); assert.equal(run.presses, 2);
    assert.equal(context.worldFocused, false);
    assert.equal(context.keys.size, 0); assert.equal(context.stick, null);
    assert.deepEqual(actions, ['pointerLook', 'drag', 'coop']);
  }
});

test('Alt+Tab cancels only the charging input without casting or exiting fishing', () => {
  const fishing = Object.create(WorldSeaFishing.prototype), messages = [];
  Object.assign(fishing, { phase: 'charge', held: true, chargeT: 1.5, power: 0.8,
    meter: value => assert.equal(value, null), message: text => messages.push(text) });
  const { actions } = blurFishing(fishing);
  assert.equal(fishing.active, true); assert.equal(fishing.phase, 'ready');
  assert.equal(fishing.held, false); assert.equal(fishing.chargeT, 0); assert.equal(fishing.power, 0);
  fishing.release(); assert.equal(fishing.phase, 'ready');
  assert.deepEqual(messages, [READY_TEXT]); assert.ok(!actions.includes('end'));
});

test('focus loss outside fishing still clears movement and other minigame inputs', () => {
  const { context, actions } = blurFishing({ active: false }, 'mini');
  assert.equal(context.keys.size, 0); assert.equal(context.stick, null);
  assert.deepEqual(actions, ['pointerLook', 'drag', 'coop', 'mini']);
});

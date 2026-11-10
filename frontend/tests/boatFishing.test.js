import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { BOAT_ANCHOR_SPEED, boatFishingSpot } from '../src/game/boatFishing.js';
import { HX, HZ, NX, NZ, SeoulMap, T, WK } from '../src/game/seoulMap.js';
import { boatWater } from '../src/game/gangwonNav.js';
import { fishingWaterAt } from '../src/game/seaFishingShore.js';
import { WorldSeaFishing } from '../src/game/worldSeaFishing.js';

// 출항권은 없앴다: 배를 타고 멈추면 누구나 한강 · 바다에서 낚시한다
test('boat fishing starts without a ticket, on water, away from piers and when the boat is stopped', () => {
  assert.equal(boatFishingSpot({ riding: false, v: 0, heading: 0, water: 'sea' }), null);
  assert.equal(boatFishingSpot({ riding: true, v: 0, heading: 0, water: 'sea', nearPier: true }), null);
  assert.deepEqual(boatFishingSpot({ riding: true, v: BOAT_ANCHOR_SPEED + 0.5, heading: 0, water: 'sea' }), { blocked: 'moving' });
  const spot = boatFishingSpot({ riding: true, v: 0.1, heading: Math.PI / 2, water: 'sea' });
  assert.ok(Math.abs(spot.dx - 1) < 1e-9 && Math.abs(spot.dz) < 1e-9);
  assert.equal(spot.water, 'sea');
  assert.equal(boatFishingSpot({ riding: true, v: 0, heading: 0, water: 'han' }).water, 'han');
  assert.deepEqual(boatFishingSpot({ riding: true, v: 0, heading: 0, water: null }), { blocked: 'noWater' }, 'streams · under bridges');
  assert.equal(boatFishingSpot({ riding: true, v: 3, heading: 0, water: null }), null, 'quiet while sailing past');
});

// 2026-11-06: 낚시할 수 있을 때만 E — 선착장 근처 · 배가 움직이는 중 · 하천 · 다리 밑에선 '낚시 금지' 같은 버튼을 띄우지 않음
test('the E prompt appears only where fishing is allowed (no blocked-fishing prompts)', () => {
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  assert.doesNotMatch(engine, /fishingBlocked|label: '낚시 금지/);
  assert.match(engine, /if \(fishingSpot && !fishingSpot\.blocked\) \{/);
  assert.match(engine, /if \(boatSpot && !boatSpot\.blocked\) nearest = /);
});

test('the sea named in the hint is reachable by water taxi from the Han, west and east', () => {
  const map = new SeoulMap();
  let start = -1;
  for (let k = 0; k < NX * NZ && start < 0; k++) if (map.tile[k] === T.WATER && map.wk[k] === WK.HAN) start = k;
  const seen = new Uint8Array(NX * NZ), q = [start];
  seen[start] = 1;
  let west = false, east = false;
  for (let h = 0; h < q.length && !(west && east); h++) {
    const k = q[h], tx = k % NX, tz = (k / NX) | 0, x = tx + 0.5 - HX, z = tz + 0.5 - HZ;
    if (fishingWaterAt(map, x, z) === 'sea') { if (x < 0) west = true; else east = true; }
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = tx + dx, nz = tz + dz;
      if (!map.inb(nx, nz) || seen[map.i(nx, nz)] || !boatWater(map, nx + 0.5 - HX, nz + 0.5 - HZ)) continue;
      seen[map.i(nx, nz)] = 1; q.push(map.i(nx, nz));
    }
  }
  assert.ok(west && east, 'sea fishing water is reachable west (Gangseo) and east (Gangdong) of the Han');
});

test('a cast the server rejects keeps its reason on screen after the bobber comes back', async () => {
  const tiles = new Uint8Array(100).fill(T.WATER), kinds = new Uint8Array(100).fill(WK.OUT);
  const fishing = Object.create(WorldSeaFishing.prototype);
  fishing.map = { tile: tiles, wk: kinds, t: (x, z) => [Math.floor(x), Math.floor(z)], inb: (x, z) => x >= 0 && z >= 0 && x < 10 && z < 10, i: (x, z) => z * 10 + x };
  fishing.player = new THREE.Group(); fishing.spot = { dx: 1, dz: 0 };
  fishing.tip = new THREE.Object3D(); fishing.tmp = new THREE.Vector3();
  fishing.from = new THREE.Vector3(); fishing.to = new THREE.Vector3();
  fishing.bobber = { position: new THREE.Vector3() };
  fishing.line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]));
  fishing.avatar = { joints: { armR: { rotation: { x: 0, z: 0 } } } };
  fishing.arm = fishing.armX = 0; fishing.reelEl = { hidden: true };
  let shown = '';
  fishing.message = (text) => { shown = text; }; fishing.meter = () => {};
  fishing.piers = () => [];
  const reason = '배를 멈춘 뒤 낚시해 주세요.';
  fishing.onCast = () => Promise.reject(new Error(reason));
  fishing.phase = 'charge'; fishing.held = true; fishing.power = 0;
  fishing.release();
  fishing.update(0.6, 0);
  assert.equal(fishing.phase, 'wait');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(fishing.phase, 'retrieve');
  fishing.update(0.5, 0);
  assert.equal(fishing.phase, 'caught', 'the rejection is shown like a missed cast');
  assert.equal(shown, reason, 'not replaced by the ready text');
});

// Value: protects=배낚시 중에는 선실 안에 앉지 않고 앞갑판에 서서 보임; fails_when=낚시 중에도 선실(지붕 아래)에 숨거나 앉은 자세; why_new=배 위 서기 신규; seam=engine 이 taxi.update 결과로 boatFishingDeck 을 부름; no_claim=실제 화면 구도
test('boat fishing stands on the open front deck, not inside the cabin', async () => {
  const { boatFishingDeck } = await import('../src/game/boatFishing.js');
  const b = { x: 10, z: 5, y: -0.72, heading: 0 };
  const deck = boatFishingDeck(b);
  assert.ok(deck.z - b.z > 0.3 && deck.z - b.z < 1.15, 'in front of the cabin (cabin spans z -0.75..0.25)');
  assert.ok(deck.y > b.y + 0.4, 'standing on the deck, above the seated cabin height');
  const turned = boatFishingDeck({ ...b, heading: Math.PI / 2 });
  assert.ok(turned.x - b.x > 0.3 && Math.abs(turned.z - b.z) < 1e-9, 'follows the boat heading');
  const { readFileSync } = await import('node:fs');
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  assert.match(engine, /const a = seaFishing\.active \? 'fish' : taxi\.riding/, 'fishing pose wins over the seated boat pose');
});

test('remote boat: boat sits on the water and in front of a sitting rider, not floating from the 0.25m-rounded y', async () => {
  const { remoteBoatPose, boatFishingDeck, BOAT_WATER_Y } = await import('../src/game/boatFishing.js');
  // 내 화면: 배 y -0.12 · 몸 y -0.42 → 서버에서 0.25 단위로 -0.5
  const sit = remoteBoatPose({ x: 10, y: -0.5, z: 0, yaw: 0 }, false);
  assert.equal(sit.y, BOAT_WATER_Y);
  assert.ok(Math.abs(sit.z - 0.55) < 1e-9 && sit.x === 10);
  assert.ok(Math.abs(sit.riderY - (BOAT_WATER_Y - 0.3)) < 1e-9);
  // 배낚시: 몸은 앞갑판 (배 + 0.24 → 0.25 단위로 0) — 배를 0.54 띄우지 않고 갑판 뒤 배 가운데로
  const b = { x: 10, z: 0, y: BOAT_WATER_Y - 0.3, heading: 0 };
  const deck = boatFishingDeck(b);
  const fish = remoteBoatPose({ x: deck.x, y: 0, z: deck.z, yaw: 1.2 }, true, { x: 10, z: 0, heading: 0 });
  assert.deepEqual([fish.x, fish.z, fish.heading, fish.y], [10, 0, 0, BOAT_WATER_Y], 'anchored boat stays where it stopped even when the rod turns');
  assert.ok(Math.abs(fish.riderY - deck.y) < 1e-9, 'rider stands on the deck');
  // 낚시 중에 들어와 직전 배 자리를 모르면 바라보는 쪽으로 되짚음
  const joined = remoteBoatPose({ x: deck.x, y: 0, z: deck.z, yaw: 0 }, true);
  assert.ok(Math.abs(joined.z) < 1e-9 && joined.y === BOAT_WATER_Y);
  // 다리 밑에서 확 잠길 때는 받은 높이 따라감
  assert.ok(remoteBoatPose({ x: 0, y: -1.75, z: 0, yaw: 0 }, false).y < -1);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CASINO_DESIGNS, CASINO_DESIGN_RUGS, casinoDesign } from '../src/game/casinoDesign.js';
import { CasinoInterior, CASINO_STAFF, casinoSpotDistance } from '../src/game/casinoInterior.js';

function sceneAsset(url) {
  const scene = new THREE.Group();
  scene.name = url;
  scene.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial()));
  return { scene };
}

function setup(t, load = async (url) => sceneAsset(url)) {
  const prior = globalThis.document;
  globalThis.document = {
    createElement(tag) {
      assert.equal(tag, 'canvas');
      const canvas = { width: 1, height: 1 };
      const context = new Proxy({
        canvas,
        measureText: (value) => ({ width: String(value).length * 10 }),
        createLinearGradient: () => ({ addColorStop() {} }),
        createRadialGradient: () => ({ addColorStop() {} }),
        getImageData: () => ({ data: new Uint8ClampedArray(canvas.width * canvas.height * 4) }),
      }, { get: (target, key) => key in target ? target[key] : () => {} });
      canvas.getContext = () => context;
      return canvas;
    },
  };
  t.after(() => {
    if (prior === undefined) delete globalThis.document;
    else globalThis.document = prior;
  });
  return t.mock.method(GLTFLoader.prototype, 'loadAsync', load);
}

function gameModels(room) {
  return room.scene.children.filter((child) => child.name.endsWith('.glb')).map((child) => ({
    asset: child.name,
    position: child.position.toArray(),
    rotation: child.rotation.toArray(),
    scale: child.scale.toArray(),
  })).sort((a, b) => a.asset.localeCompare(b.asset));
}

function reachableSpots(room) {
  const step = 0.5;
  const queue = [[0, 13.5]], seen = new Set(['0,13.5']), reached = new Set();
  for (let head = 0; head < queue.length; head++) {
    const [x, z] = queue[head];
    room.spots.forEach((spot, i) => {
      if (casinoSpotDistance(spot, x, z) < spot.r) reached.add(i);
    });
    for (const [dx, dz] of [[step, 0], [-step, 0], [0, step], [0, -step]]) {
      const nx = x + dx, nz = z + dz, key = `${nx},${nz}`;
      if (seen.has(key) || !room.canWalk(nx, nz)) continue;
      seen.add(key); queue.push([nx, nz]);
    }
  }
  return reached;
}

test('only named casino designs opt into a candidate room', () => {
  for (const id of ['palace', 'salon', 'deco']) assert.equal(casinoDesign(id)?.id, id);
  for (const raw of [undefined, null, '', 'original', 'PALACE', '__proto__', {}, 1]) {
    assert.equal(casinoDesign(raw), null);
  }
  assert.equal(new Set(CASINO_DESIGNS.map(({ id }) => id)).size, 3);
});

test('casino rugs occupy separate floor regions without coplanar overlap', () => {
  for (const [design, rugs] of Object.entries(CASINO_DESIGN_RUGS)) {
    const bounds = rugs.map(({ width, depth, x, z, turn }) => {
      const halfX = (width * Math.abs(Math.cos(turn)) + depth * Math.abs(Math.sin(turn))) / 2;
      const halfZ = (width * Math.abs(Math.sin(turn)) + depth * Math.abs(Math.cos(turn))) / 2;
      return { x0: x - halfX, x1: x + halfX, z0: z - halfZ, z1: z + halfZ };
    });
    for (let i = 0; i < bounds.length; i++) {
      const a = bounds[i];
      assert.ok(a.x0 > -22 && a.x1 < 22 && a.z0 > -16 && a.z1 < 16, `${design} rug stays inside the room`);
      for (const b of bounds.slice(i + 1)) {
        assert.ok(a.x1 <= b.x0 || b.x1 <= a.x0 || a.z1 <= b.z0 || b.z1 <= a.z0,
          `${design} rugs have disjoint floor footprints`);
      }
    }
  }
});

test('selected deco has one continuous runner aligned with entrance and cashier', () => {
  const rugs = CASINO_DESIGN_RUGS.deco;
  const runner = rugs.find((rug) => rug.runner);
  assert.equal(rugs.length, 2);
  assert.deepEqual(rugs.filter((rug) => !rug.runner).map(({ x, z }) => [x, z]), [[-10, 8.3]],
    'only the sofa rug remains beside the central runner');
  const lounge = rugs.find((rug) => !rug.runner);
  assert.ok(Math.abs(lounge.x + lounge.width / 2 + 4.7) < 1e-9, 'right rug edge stays fixed');
  assert.ok(Math.abs(lounge.x - lounge.width / 2 + 15.3) < 1e-9, 'left rug edge extends by 1.2');
  assert.equal(runner.x, 0);
  assert.ok(Math.abs(runner.z + runner.depth / 2 - 14.8) < 1e-9);
  assert.ok(Math.abs(runner.z - runner.depth / 2 + 13.4) < 1e-9);
});

test('candidate rooms keep all game models and prompts while opening the partition and blocking new furniture', async (t) => {
  setup(t);
  const baseline = new CasinoInterior({});
  await baseline.ready;
  assert.equal(baseline.design, null);
  assert.equal(baseline.canWalk(-6.5, 0), false);
  assert.ok(baseline.cameraWalls().some(({ id }) => id === 'zone'));
  const originalModels = gameModels(baseline);
  assert.deepEqual(originalModels.map(({ asset }) => asset), [
    '/models/crimson_blackjack_table.glb', '/models/crimson_holdem_table.glb',
    '/models/crimson_roulette.glb', '/models/triple_slot_machine.glb',
  ]);
  for (const design of ['palace', 'salon', 'deco']) {
    const room = new CasinoInterior({ design });
    await room.ready;
    assert.deepEqual(room.assetErrors, [], design);
    const crowns = room.scene.children.filter((child) => child.name === 'casino-chandelier-crown');
    assert.equal(room.scene.children.filter((child) => child.name === 'casino-aisle-stripe').length, design === 'deco' ? 0 : 2);
    assert.equal(room.scene.children.filter((child) => child.name === 'casino-velvet-sofa').length, design === 'deco' ? 2 : 0);
    assert.equal(room.scene.children.filter((child) => child.name === 'casino-generated-lounge-table').length, design === 'deco' ? 1 : 0);
    if (design === 'deco') {
      const lounge = room.scene.children.filter((child) => ['casino-velvet-sofa', 'casino-generated-lounge-table'].includes(child.name));
      assert.ok(lounge.every((child) => Math.abs(child.position.x + 10) < 1e-9), 'sofas and table align with the preview roulette center');
      assert.equal(room.canWalk(-16.1, 10.25), true, 'old sofa location is clear after moving its collision bounds');
    }
    const panels = room.scene.children.filter((child) => child.name === 'casino-generated-wall-panel');
    for (const [name, count] of [['casino-generated-desk-panel', 3], ['casino-generated-cashier-sign', 1], ['casino-generated-chip-face', 12]]) {
      const details = room.scene.children.filter((child) => child.name === name);
      assert.equal(details.length, design === 'deco' ? count : 0);
      assert.ok(details.every((detail) => detail.material.map?.isTexture));
    }
    assert.equal(panels.length, design === 'deco' ? 16 : 0);
    if (design === 'deco') {
      assert.ok(panels.every((panel) => panel.material.map?.isTexture));
      assert.ok(panels.every((panel) => ['left', 'right', 'back'].includes(panel.userData.casinoWall)));
    }
    assert.equal(crowns.length, design === 'deco' ? 2 : 4);
    if (design === 'deco') assert.ok(crowns.every((crown) => crown.position.x === 0));
    assert.deepEqual(gameModels(room), originalModels, `${design} preserves source assets and transforms`);
    assert.deepEqual(room.spots.filter(spot => spot.kind !== 'casino-sofa'), baseline.spots, `${design} preserves all game prompts`);
    assert.equal(room.spots.filter(spot => spot.kind === 'casino-sofa').length, 6, `${design} exposes both three-cushion sofas`);
    assert.equal(room.canWalk(-6.5, 0), true, `${design} opens the old partition`);
    assert.equal(room.cameraWalls().some(({ id }) => id === 'zone'), false);
    assert.equal(room.canWalk(design === 'deco' ? -10 : -16.1, 10.25), false, `${design} sofa blocks walking`);
    assert.equal(room.canWalk(design === 'deco' ? -10 : -16.1, 5.55), false, `${design} second sofa blocks walking`);
    assert.equal(room.canWalk(design === 'deco' ? -10 : -16.1, 7.8), false, `${design} coffee table blocks walking`);
    assert.equal(room.canWalk(0, -13.9), false, `${design} counter blocks walking`);
    assert.equal(room.canWalk(20.5, -1), false, `${design} column blocks walking`);
    assert.equal(room.canWalk(-12, 7.8), true, `${design} lounge bypass remains open`);
    assert.equal(room.canWalk(-3.7, 0), true, `${design} central aisle remains open`);
    for (const cashier of CASINO_STAFF.filter(({ role }) => role === 'cashier')) {
      assert.equal(room.canWalk(cashier.useX, cashier.useZ), true, `${design} cashier approach`);
    }
    const reachable = reachableSpots(room);
    room.spots.forEach((spot, index) => assert.ok(reachable.has(index), `${design} has a path from entry to ${spot.kind}`));
  }
  const fallback = new CasinoInterior({ design: 'unknown' });
  await fallback.ready;
  assert.equal(fallback.design, null);
  assert.equal(fallback.canWalk(-6.5, 0), false);
});

test('room readiness waits until all four game assets have finished', async (t) => {
  const pending = [];
  setup(t, (url) => new Promise((resolve) => pending.push({ url, resolve })));
  const room = new CasinoInterior({ design: 'palace' });
  let ready = false, warmed = false;
  room.ready.then(() => { ready = true; });
  const entering = room.prepareEntry(async (scene, camera) => {
    assert.equal(scene, room.scene);
    assert.equal(camera, room.camera);
    assert.equal(gameModels(room).length, 4, 'all models are present before shader preparation');
    warmed = true;
  });
  assert.equal(pending.length, 4);
  for (const item of pending.slice(0, 3)) item.resolve(sceneAsset(item.url));
  await Promise.resolve(); await Promise.resolve();
  assert.equal(ready, false, 'a partial scene cannot be reported ready');
  assert.equal(warmed, false, 'entry preparation waits for all assets');
  pending[3].resolve(sceneAsset(pending[3].url));
  const result = await room.ready;
  await entering;
  assert.equal(ready, true);
  assert.equal(warmed, true);
  assert.deepEqual(result.failed, []);
  assert.equal(gameModels(room).length, 4);
});

test('casino sofas use the existing seated pose, block walking and safely restore the approach', async (t) => {
  setup(t);
  const room = new CasinoInterior({ design: 'deco' });
  await room.ready;
  const spot = room.sofaSpots[0];
  room.player.position.set(spot.x, 0, spot.z);
  assert.equal(room.canWalk(spot.x, spot.z), true);
  assert.equal(room.update(.016, 0, new Set(), false).kind, 'casino-sofa');
  assert.equal(room.sitSofa(spot), true);
  assert.equal(room.sofaSeat.id, spot.id);
  assert.equal(room.sitSofa(spot), false);
  const prompt = room.update(.2, .2, new Set(['KeyW']), false);
  assert.equal(prompt.kind, 'leaveCasinoSofa');
  assert.equal(room.player.position.x, spot.seat.x);
  assert.equal(room.player.position.z, spot.seat.z);
  assert.ok(room.avatar.seatW > 0);
  assert.equal(room.player.position.y, (spot.seat.seatTop - room.sofaDrop) * room.avatar.seatW);
  assert.equal(room.update(.016, .3, new Set(), true), null);
  assert.equal(room.standSofa(), true);
  assert.equal(room.sofaSeat, null);
  assert.deepEqual(room.player.position.toArray(), [spot.x, 0, spot.z]);
  assert.equal(room.canWalk(room.player.position.x, room.player.position.z), true);
  assert.equal(room.standSofa(), false);
});

test('casino sofas reject invalid or occupied cushions and remain seated when all exits are blocked', async (t) => {
  setup(t);
  const room = new CasinoInterior({ design: 'deco' });
  await room.ready;
  const spot = room.sofaSpots[1];
  room.player.position.set(spot.x, 0, spot.z);
  assert.equal(room.sitSofa({ id: 'missing' }), false);
  assert.equal(room.sitSofa(spot, [[spot.seat.x, spot.seat.z]]), false);
  room.rouletteSeat = { id: 1 };
  assert.equal(room.sitSofa(spot), false);
  room.rouletteSeat = null;
  assert.equal(room.sitSofa(spot), true);
  t.mock.method(room, 'canWalk', () => false);
  assert.equal(room.standSofa(), false);
  assert.equal(room.sofaSeat.id, spot.id);
  room.sitRoulette(500);
  assert.equal(room.sofaSeat.id, spot.id);
  room.sitRoulette(1);
  assert.equal(room.sofaSeat, null);
  assert.equal(room.rouletteSeat.id, 1);
});

test('asset failures are exposed to capture callers without dropping successful models', async (t) => {
  const failure = new Error('roulette unavailable');
  setup(t, async (url) => {
    if (url.endsWith('crimson_roulette.glb')) throw failure;
    return sceneAsset(url);
  });
  const log = t.mock.method(console, 'error', () => {});
  const room = new CasinoInterior({ design: 'deco' });
  const result = await room.ready;
  assert.equal(result.failed, room.assetErrors);
  assert.equal(result.failed.length, 1);
  assert.equal(result.failed[0].asset, 'models/crimson_roulette.glb');
  assert.equal(result.failed[0].error, failure);
  assert.equal(gameModels(room).length, 3);
  assert.equal(log.mock.callCount(), 1);
});

test('live casino floor makes all nine chairs reachable and restores movement after standing', async (t) => {
  setup(t, async (url) => {
    const result = sceneAsset(url);
    if (url.includes('crimson_roulette')) { const wheel = new THREE.Group(); wheel.name = 'RouletteWheel'; result.scene.add(wheel); }
    return result;
  });
  t.mock.method(THREE.TextureLoader.prototype, 'loadAsync', async () => new THREE.Texture());
  const room = new CasinoInterior({ rouletteFloor: true, design: 'unknown' });
  await room.ready;
  assert.deepEqual(room.assetErrors, []);
  assert.equal(room.design.id, 'deco');
  const seats = room.spots.filter((spot) => spot.kind === 'roulette-seat');
  assert.equal(seats.length, 9);
  assert.ok(room.rouletteWheel);
  const reachable = reachableSpots(room);
  for (const seat of seats) assert.ok(reachable.has(room.spots.indexOf(seat)), `chair ${seat.seatNo} is reachable`);
  const saved = room.player.position.clone();
  room.setRouletteState({ mySeatNo: 3, members: [{ seatNo: 3 }] });
  assert.equal(room.rouletteSeat.id, 3);
  assert.equal(room.spots.find((spot) => spot.seatNo === 3).label, '룰렛 3번 · 사용 중');
  assert.ok(Number.isFinite(room.rouletteSeatDrop));
  room.standRoulette();
  assert.equal(room.rouletteSeat, null);
  assert.deepEqual(room.player.position.toArray(), saved.toArray());
  assert.equal(room.canWalk(room.player.position.x, room.player.position.z), true);
  room.sitRoulette(500);
  assert.equal(room.rouletteSeat, null);
});

test('live floor keeps the entry clear until loading succeeds or fails', async (t) => {
  for (const fail of [false, true]) {
    await t.test(fail ? 'failed load' : 'successful load', async (t) => {
      let release;
      const gate = new Promise((resolve) => { release = resolve; });
      setup(t, async (url) => { await gate; if (fail) throw new Error('load failed'); return sceneAsset(url); });
      t.mock.method(THREE.TextureLoader.prototype, 'loadAsync', async () => new THREE.Texture());
      t.mock.method(console, 'error', () => {});
      const room = new CasinoInterior({ rouletteFloor: true });
      room.view.overview = true;
      const entry = room.player.position.clone();
      for (let i = 0; i < 62; i++) room.update(.016, i * .016, new Set(['KeyD', 'KeyW']), false);
      for (let i = 0; i < 4; i++) room.update(.016, i * .016, new Set(['KeyW']), false);
      for (let i = 0; i < 10; i++) room.update(.016, i * .016, new Set(), false, null, { x: 1, y: 1 });
      const during = room.player.position.clone();
      release();
      await room.ready;
      const walkable = room.canWalk(during.x, during.z);
      let moved = false;
      for (const key of ['KeyW', 'KeyS', 'KeyA', 'KeyD']) {
        const before = room.player.position.clone();
        for (let i = 0; i < 10; i++) room.update(.016, i * .016, new Set([key]), false);
        moved ||= !room.player.position.equals(before);
      }
      const after = room.player.position.clone();
      assert.deepEqual(during.toArray(), entry.toArray(), `movement during loading: entry ${entry.toArray()}, reached ${during.toArray()}, walkable after load ${walkable}, after input ${after.toArray()}`);
      assert.equal(walkable, true, 'entry remains walkable after loading settles');
      assert.equal(moved, true, 'movement resumes after loading settles');
    });
  }
});

test('movement waits for the second floor loading stage even when it fails', async (t) => {
  setup(t);
  let release, started;
  const gate = new Promise((resolve) => { release = resolve; });
  const stageStarted = new Promise((resolve) => { started = resolve; });
  t.mock.method(THREE.TextureLoader.prototype, 'loadAsync', async (url) => {
    if (url.includes('roulette-walnut')) { started(); await gate; throw new Error('floor load failed'); }
    return new THREE.Texture();
  });
  t.mock.method(console, 'error', () => {});
  const room = new CasinoInterior({ rouletteFloor: true });
  room.view.overview = true;
  await stageStarted;
  const entry = room.player.position.clone();
  room.update(.2, 0, new Set(['KeyW']), false);
  assert.deepEqual(room.player.position.toArray(), entry.toArray());
  release();
  const result = await room.ready;
  assert.equal(result.failed.length, 1);
  room.update(.2, .2, new Set(['KeyW']), false);
  assert.notDeepEqual(room.player.position.toArray(), entry.toArray());
});

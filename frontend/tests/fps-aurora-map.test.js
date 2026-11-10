import test from 'node:test';
import assert from 'node:assert/strict';
import { AURORA_ARENA, AURORA_SMALL_ARENA } from '../src/game/fps/aurora-map.js';
import { getFpsMap, mapChoices } from '../src/game/fps/maps.js';
import { createFpsWorld } from '../src/game/fps/core.js';
import { createFpsDuel } from '../src/game/fps/duel.js';
import { FpsDuelClient } from '../src/game/fps/duel-client.js';
import { destructionLayout, DESTRUCTION_RULES } from '../src/game/fps/destruction.js';
import { solidSurfaceHeight } from '../src/game/fps/solid-surface.js';

async function worldFor(t, arena = AURORA_ARENA) {
  const world = await createFpsWorld({ ...arena, targets: [] });
  t.after(() => world.dispose());
  world.addPlayer('a');
  return world;
}
function step(world, count, input = {}) {
  for (let index = 0; index < count; index++) world.step({ a: input });
  return world.player('a').player;
}

test('Aurora registers full and A+B modes without replacing the existing arenas', () => {
  assert.equal(getFpsMap().id, 'alley');
  assert.equal(getFpsMap('garden').id, 'garden');
  assert.equal(getFpsMap('aurora'), AURORA_ARENA);
  assert.equal(getFpsMap('aurora-small'), AURORA_SMALL_ARENA);
  assert.match(mapChoices('aurora'), /value="aurora" selected/);
  assert.equal(AURORA_ARENA.size, 311);
  assert.equal(AURORA_ARENA.spawns.length, 8);
  assert.deepEqual(AURORA_ARENA.zones.map(zone => zone.id), ['A', 'B', 'C', 'D', 'E']);
  assert.equal(new Set(AURORA_ARENA.solids.map(item => item.id)).size, AURORA_ARENA.solids.length);
  assert.equal(AURORA_ARENA.solids.filter(destructionLayout).length, 18);
  const smallBreakables = AURORA_SMALL_ARENA.solids.filter(destructionLayout);
  assert.ok(smallBreakables.length > 0);
  assert.ok(smallBreakables.every(item => item.id.startsWith('aurora-cover-')));
});

test('all full and small spawns land safely and offer two walking exits', async t => {
  for (const arena of [AURORA_ARENA, AURORA_SMALL_ARENA]) {
    const world = await worldFor(t, arena);
    for (const spawn of [...arena.spawns, arena.spawn]) {
      world.resetPlayer('a', spawn);
      const landed = step(world, 60);
      assert.ok(Math.abs(landed.y) < .07, `${arena.id} ${spawn.id} landed at ${landed.y}`);
      let exits = 0;
      for (const [moveX, moveZ] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        world.resetPlayer('a', spawn);
        const after = step(world, 192, { moveX, moveZ, yaw: 0 });
        if (Math.hypot(after.x - spawn.x, after.z - spawn.z) > 6) exits++;
      }
      assert.ok(exits >= 2, `${arena.id} ${spawn.id} has ${exits} exits`);
    }
  }
});

test('both approaches reach the 3m ring without jumping and the ring has no invisible center floor', async t => {
  const world = await worldFor(t);
  for (const x of [-13, 29]) {
    world.resetPlayer('a', { x, y: 0, z: 48, yaw: 0 });
    const player = step(world, 1008, { moveZ: 1, yaw: 0 });
    assert.ok(Math.abs(player.x - x) < .15, `ramp drifted to x=${player.x}`);
    assert.ok(Math.abs(player.z - 6) < 1, `ramp stopped at z=${player.z}`);
    assert.ok(Math.abs(player.y - 3) < .1, `ring elevation is ${player.y}`);
    assert.ok(player.grounded);
  }
  const { core, ring } = AURORA_ARENA.scenery;
  assert.equal(solidSurfaceHeight(ring, 8, 6), null);
  assert.equal(solidSurfaceHeight(core, 23.9, 21.9), null);
  assert.equal(solidSurfaceHeight(core, 8, 6), 14);
});

test('all greenhouse aisles can be entered and crossed beneath their curved shells', async t => {
  const world = await worldFor(t);
  for (const house of AURORA_ARENA.scenery.greenhouses) {
    const start = house.z + house.depth / 2 + 2;
    world.resetPlayer('a', { x: house.x, y: 0, z: start, yaw: 0 });
    const player = step(world, Math.ceil((house.depth + 4) / 5 * 120), { moveZ: 1, yaw: 0 });
    assert.ok(player.z < house.z - house.depth / 2 - 1, `${house.id} blocked at ${player.z}`);
    assert.ok(Math.abs(player.y) < .1);
  }
});

test('corner research pavilions admit players through doors and stop them at outer walls', async t => {
  const world = await worldFor(t);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const yaw = -sx * Math.PI / 2;
    world.resetPlayer('a', { x: sx * 112, y: 0, z: sz * 128, yaw });
    const inside = step(world, 480, { moveZ: 1, yaw });
    assert.ok(Math.abs(inside.x) > 130 && Math.abs(inside.x) < 134);
    assert.ok(Math.abs(inside.y) < .1);
    const blocked = step(world, 480, { moveZ: 1, yaw });
    assert.ok(Math.abs(blocked.x) < 137, 'opaque outer wall must block movement');
  }
});

test('both bridges cross the pools at 1m without a jump or water descent', async t => {
  const world = await worldFor(t);
  for (const x of [-28, 32]) {
    world.resetPlayer('a', { x, y: 0, z: 77, yaw: Math.PI });
    let plateau = false;
    for (let index = 0; index < 1200; index++) {
      const player = step(world, 1, { moveZ: 1, yaw: Math.PI });
      assert.ok(player.y > -.08, `bridge at ${x} fell at z=${player.z}, y=${player.y}`);
      if (player.z > 90 && player.z < 115) {
        assert.ok(Math.abs(player.y - 1) < .08);
        plateau = true;
      }
    }
    assert.ok(plateau);
    assert.ok(world.player('a').player.z > 126);
  }
});

test('the lab west entrance, interior and 50m maintenance lane remain walkable', async t => {
  const world = await worldFor(t);
  world.resetPlayer('a', { x: 64, y: 0, z: 9, yaw: -Math.PI / 2 });
  const interior = step(world, 960, { moveZ: 1, yaw: -Math.PI / 2 });
  assert.ok(interior.x > 103 && interior.x < 106, `lab entrance blocked at x=${interior.x}`);
  assert.ok(Math.abs(interior.y) < .1);
  world.resetPlayer('a', { x: 120, y: 0, z: 22, yaw: 0 });
  const lane = step(world, 1296, { moveZ: 1, yaw: 0 });
  assert.ok(lane.z < -29.5, `maintenance lane blocked at ${lane.z}`);
});

test('the north cargo yard retains a clear 60m line of sight', async t => {
  const world = await worldFor(t);
  world.resetPlayer('a', { x: -22, y: 0, z: -76, yaw: -Math.PI / 2 });
  world.addPlayer('b', { x: 38, y: 0, z: -76, yaw: Math.PI / 2 });
  step(world, 30);
  const state = world.step({ a: { fireHeld: true, aimHeld: true, yaw: -Math.PI / 2 } });
  const shot = state.events.find(event => event.type === 'shot');
  assert.ok(shot.distance > 59 && shot.distance < 61);
  assert.equal(world.player('a').stats.hits, 1);
});

test('A+B mode stops travel at its visible edge while full mode crosses it', async t => {
  for (const arena of [AURORA_ARENA, AURORA_SMALL_ARENA]) {
    const world = await worldFor(t, arena);
    world.resetPlayer('a', { x: 8, y: 0, z: 60, yaw: Math.PI });
    const player = step(world, 240, { moveZ: 1, yaw: Math.PI });
    assert.ok(arena.id === 'aurora-small' ? player.z < 66 : player.z > 69, `${arena.id} z=${player.z}`);
  }
});

test('the three east panels open holes and reset restores all of them', async t => {
  const world = await worldFor(t);
  for (const panel of AURORA_ARENA.scenery.panels) {
    world.resetPlayer('a', { x: 117, y: 0, z: panel.z, yaw: Math.PI / 2 }, 'laser_lmg');
    step(world, 30);
    step(world, 190, { fireHeld: true, aimHeld: true, yaw: Math.PI / 2 });
    const damage = world.snapshot().destruction.solids.find(item => item.solidId === panel.id);
    assert.ok(damage?.cells.some(([, hp]) => hp >= DESTRUCTION_RULES.cellHp), `${panel.id} opens`);
  }
  assert.equal(world.snapshot().destruction.solids.length, 3);
  world.resetPlayer('a', { x: 117, y: 0, z: -5, yaw: Math.PI / 2 }, 'laser_lmg');
  step(world, 190, { fireHeld: true, aimHeld: true, yaw: Math.PI / 2 });
  assert.equal(world.snapshot().destruction.solids.length, 3);
  world.reset();
  assert.equal(world.snapshot().destruction.solids.length, 0);
});

test('Aurora wall holes replicate, survive reconnect and disappear on rematch', async t => {
  const spawns = [{ x: 117, y: 0, z: 9, yaw: Math.PI / 2 }, { x: 105, y: 0, z: 9, yaw: -Math.PI / 2 }];
  const duel = await createFpsDuel({ arena: { ...AURORA_ARENA, duelSpawns: spawns }, winKills: 1 });
  t.after(() => duel.dispose());
  duel.join('a', 'one'); duel.join('b', 'two');
  const clients = [];
  for (const [index, id] of ['a', 'b'].entries()) {
    const client = new FpsDuelClient();
    client.session = { playerId: id, mapId: 'aurora' };
    client.world = await createFpsWorld({ ...AURORA_ARENA, targets: [] });
    client.world.addPlayer(id, spawns[index]);
    clients.push(client); t.after(() => client.close());
  }
  let seq = 0, state = duel.snapshot();
  const frame = extra => ({ epoch: state.epoch, lifeId: state.players[0].lifeId, seq: seq++, ...extra });
  for (let index = 0; index < 600; index++) {
    duel.submitInput('a', frame({ weaponId: 'laser_lmg', fireHeld: true, aimHeld: true, yaw: Math.PI / 2 }));
    state = duel.step();
    if (state.destruction.solids.some(item => item.cells.some(([, hp]) => hp >= DESTRUCTION_RULES.cellHp))) break;
  }
  assert.equal(state.mapId, 'aurora');
  assert.equal(state.phase, 'playing');
  assert.ok(state.destruction.solids.length > 0);
  for (const client of clients) {
    client.accept(JSON.parse(JSON.stringify(state)));
    assert.deepEqual(client.world.snapshot().destruction, state.destruction);
  }
  const retained = structuredClone(state.destruction);
  duel.setConnected('b', false);
  for (let index = 0; index < 30; index++) state = duel.step();
  assert.ok(state.pausedForReconnect);
  assert.deepEqual(state.destruction, retained);
  duel.setConnected('b', true);
  for (let index = 0; index < 600 && state.phase !== 'finished'; index++) {
    duel.submitInput('a', frame({ weaponId: 'laser_lmg', fireHeld: true, aimHeld: true, yaw: Math.PI / 2 }));
    state = duel.step();
  }
  assert.equal(state.phase, 'finished');
  duel.voteRematch('a', state.epoch); duel.voteRematch('b', state.epoch);
  state = duel.snapshot();
  assert.equal(state.epoch, 2);
  assert.equal(state.phase, 'playing');
  assert.equal(state.destruction.solids.length, 0);
  for (const client of clients) {
    client.accept(JSON.parse(JSON.stringify(state)));
    assert.equal(client.world.snapshot().destruction.solids.length, 0);
  }
});


test('each new cover reacts to LMG fire according to its material and resets', async t => {
  for (const cover of AURORA_ARENA.scenery.cover) {
    const arena = { ...AURORA_ARENA, solids: [...AURORA_ARENA.solids.filter(item => item.kind === 'ground'), cover], targets: [] };
    const world = await worldFor(t, arena);
    world.resetPlayer('a', { x: cover.x, y: 0, z: cover.z + 4, yaw: 0 }, 'lmg');
    step(world, 30);
    const events = [];
    for (let i = 0; i < 190; i++) events.push(...world.step({ a: { fireHeld: true, aimHeld: true, yaw: 0, pitch: cover.height < 2 ? -.2 : 0 } }).events);
    const damage = world.snapshot().destruction.solids.find(item => item.solidId === cover.id);
    if (cover.destructible) {
      assert.ok(damage?.cells.some(([, hp]) => hp >= DESTRUCTION_RULES.cellHp), `${cover.id} opens`);
    } else {
      assert.equal(damage, undefined, `${cover.id} remains intact`);
      assert.ok(events.some(event => event.type === 'shot' && event.distance < 5), `${cover.id} blocks shots`);
    }
    world.reset();
    assert.equal(world.snapshot().destruction.solids.length, 0);
  }
});



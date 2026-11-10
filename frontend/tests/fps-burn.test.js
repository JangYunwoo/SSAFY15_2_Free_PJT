import test from 'node:test';
import assert from 'node:assert/strict';
import { createFpsWorld, FIXED_DT } from '../src/game/fps/core.js';
import { createFpsDuel } from '../src/game/fps/duel.js';

const floor = { id: 'floor', x: 0, y: -.3, z: 0, width: 40, height: .6, depth: 40 };
const target = { id: 'dummy', x: 0, y: 1.1, z: -3, width: 1, height: 2, depth: 1, maxHp: 500 };
const arena = (targets = [target], solids = []) => ({ spawn: { x: 0, y: 0, z: 0, yaw: 0 }, solids: [floor, ...solids], targets });
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);
function advance(world, ticks, input = {}) {
  const events = [];
  for (let i = 0; i < ticks; i++) events.push(...world.step({ a: input }).events);
  return events;
}
async function ready(t, map = arena()) {
  const world = await createFpsWorld(map);
  t.after(() => world.dispose());
  world.addPlayer('a');
  world.resetPlayer('a', undefined, 'flamethrower');
  advance(world, 24);
  return world;
}

test('one flame hit deals 6 direct and six authoritative burn ticks after release', async t => {
  const world = await ready(t);
  const hit = world.step({ a: { fireHeld: true, aimHeld: true } });
  near(hit.targets[0].hp, 494);
  assert.deepEqual(hit.targets[0].burn, { remainingSeconds: 3 });
  assert.equal(advance(world, 59).filter(event => event.damageKind === 'burn').length, 0);
  const first = world.step().events.filter(event => event.damageKind === 'burn');
  assert.equal(first.length, 1);
  assert.equal(first[0].damage, 4);
  assert.equal(first[0].actorId, 'a');
  assert.equal(first[0].attackId, 1);
  const rest = advance(world, 300).filter(event => event.damageKind === 'burn');
  assert.equal(rest.length, 5);
  near(world.snapshot().targets[0].hp, 470);
  assert.equal(world.snapshot().targets[0].burn, null);
  assert.deepEqual(world.player('a').stats, { shots: 1, hits: 1, kills: 0 });
  assert.equal(advance(world, 360).some(event => event.type === 'hit'), false);
});

test('repeated ignition refreshes duration without delaying or multiplying the burn clock', async t => {
  const world = await ready(t);
  world.step({ a: { fireHeld: true } });
  advance(world, 29);
  world.step({ a: { fireHeld: true } });
  assert.deepEqual(world.snapshot().targets[0].burn, { remainingSeconds: 3 });
  assert.equal(advance(world, 29).filter(event => event.damageKind === 'burn').length, 0);
  assert.equal(world.step().events.filter(event => event.damageKind === 'burn').length, 1);
  assert.equal(advance(world, 329).filter(event => event.damageKind === 'burn').length, 5);
  assert.ok(world.snapshot().targets[0].burn);
  assert.equal(advance(world, 1).some(event => event.damageKind === 'burn'), false);
  assert.equal(world.snapshot().targets[0].burn, null);
  near(world.snapshot().targets[0].hp, 500 - 12 - 24);
  assert.deepEqual(world.player('a').stats, { shots: 2, hits: 2, kills: 0 });
});

test('burn kills training targets once and clears on target respawn and world reset', async t => {
  const world = await ready(t, arena([{ ...target, maxHp: 20 }]));
  world.step({ a: { fireHeld: true } });
  const generation = world.snapshot().targets[0].generation;
  const events = advance(world, 240);
  assert.equal(events.filter(event => event.damageKind === 'burn' && event.killed).length, 1);
  assert.equal(world.snapshot().targets[0].hp, 0);
  assert.equal(world.snapshot().targets[0].burn, null);
  assert.equal(world.player('a').stats.kills, 1);
  advance(world, 361);
  const reborn = world.snapshot().targets[0];
  assert.equal(reborn.hp, 20);
  assert.ok(reborn.generation > generation);
  assert.equal(reborn.burn, null);
  assert.equal(advance(world, 120).some(event => event.type === 'hit'), false);
  world.step({ a: { fireHeld: true } });
  assert.ok(world.snapshot().targets[0].burn);
  world.reset();
  assert.equal(world.snapshot().targets[0].burn, null);
  assert.equal(world.snapshot().targets[0].hp, 20);
});

test('cover, misses, and nonflame attacks do not ignite a target', async t => {
  const cover = { id: 'cover', x: 0, y: 1, z: -1.5, width: 3, height: 3, depth: .3 };
  for (const map of [arena([target], [cover]), arena([{ ...target, x: 9 }])]) {
    const world = await ready(t, map);
    world.step({ a: { fireHeld: true } });
    assert.equal(world.snapshot().targets[0].burn, null);
    assert.equal(advance(world, 360).some(event => event.type === 'hit'), false);
  }
  const world = await ready(t);
  world.resetPlayer('a', undefined, 'rifle');
  world.step({ a: { fireHeld: true } });
  assert.equal(world.snapshot().targets[0].burn, null);
});

test('burn snapshots are isolated, movement prediction does not tick, and player lifecycle clears status', async t => {
  for (const lifecycle of ['victim-death', 'victim-respawn', 'owner-death', 'owner-respawn', 'owner-remove']) {
    const world = await ready(t, arena([]));
    world.addPlayer('b', { x: 0, y: 0, z: -3, yaw: Math.PI });
    world.step({ a: { fireHeld: true } });
    assert.deepEqual(world.player('b').burn, { remainingSeconds: 3 });
    const checkpoint = world.checkpoint('b');
    world.restore('b', checkpoint);
    checkpoint.burn.remainingTicks = 1;
    const before = world.checkpoint('b').burn;
    for (let i = 0; i < 240; i++) assert.equal(world.step({ b: { moveX: .1 } }, { weapons: false }).events.some(event => event.type === 'hit'), false);
    assert.deepEqual(world.checkpoint('b').burn, before);
    if (lifecycle === 'victim-death') world.setAlive('b', false);
    if (lifecycle === 'victim-respawn') world.resetPlayer('b');
    if (lifecycle === 'owner-death') world.setAlive('a', false);
    if (lifecycle === 'owner-respawn') world.resetPlayer('a');
    if (lifecycle === 'owner-remove') world.removePlayer('a');
    assert.equal(world.player('b').burn, null, lifecycle);
    assert.equal(advance(world, 360).some(event => event.type === 'hit'), false, lifecycle);
  }
});

async function match(t, options = {}) {
  const duel = await createFpsDuel({ arena: arena([]), ...options });
  t.after(() => duel.dispose());
  duel.join('a', 'Alpha'); duel.join('b', 'Bravo');
  let seq = 0;
  const participant = id => duel.snapshot().players.find(player => player.id === id);
  const input = (id, fields) => duel.submitInput(id, { epoch: duel.snapshot().epoch, lifeId: participant(id).lifeId, seq: ++seq, ...fields });
  for (let i = 0; i < 240; i++) { input('a', { moveZ: 1 }); input('b', { moveZ: 1 }); duel.step(); }
  input('a', { weaponId: 'flamethrower' }); duel.step();
  for (let i = 0; i < 60; i++) duel.step();
  return { duel, participant, input };
}

test('online authority attributes a burn kill, respawns cleanly, and never counts burn as a fired shot', async t => {
  const { duel, input, participant } = await match(t, { respawnSeconds: .1 });
  for (let i = 0; i < 133; i++) { input('a', { fireHeld: true }); duel.step(); }
  near(participant('b').hp, 20);
  input('a', { fireHeld: false }); duel.step();
  for (let i = 0; i < 300 && participant('b').hp > 0; i++) duel.step();
  assert.equal(participant('b').hp, 0);
  assert.equal(participant('b').actor.burn, null);
  assert.equal(participant('a').kills, 1);
  assert.deepEqual(participant('a').actor.stats, { shots: 12, hits: 12, kills: 0 });
  const lethal = duel.snapshot().events.filter(event => event.damageKind === 'burn' && event.killed);
  assert.equal(lethal.length, 1);
  assert.equal(lethal[0].actorId, 'a');
  for (let i = 0; i < Math.ceil(.1 / FIXED_DT) + 120; i++) duel.step();
  assert.equal(participant('b').hp, 100);
  assert.equal(participant('b').actor.burn, null);
  assert.equal(participant('a').kills, 1);
});

test('online disconnect clears burn before pause and reconnection cannot resume stale damage', async t => {
  const { duel, input, participant } = await match(t);
  input('a', { fireHeld: true }); duel.step();
  assert.ok(participant('b').actor.burn);
  duel.setConnected('a', false);
  assert.equal(participant('b').actor.burn, null);
  for (let i = 0; i < 120; i++) duel.step();
  near(participant('b').hp, 94);
  duel.setConnected('a', true);
  for (let i = 0; i < 360; i++) duel.step();
  near(participant('b').hp, 94);
});

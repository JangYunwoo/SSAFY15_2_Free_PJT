import test from 'node:test';
import assert from 'node:assert/strict';
import { createFpsWorld } from '../src/game/fps/core.js';
import { createFpsDuel } from '../src/game/fps/duel.js';
import { FPS_ARENA } from '../src/game/fps/arena.js';
import { WEAPONS } from '../src/game/fps/weapons.js';

const floor = { id: 'floor', kind: 'ground', x: 0, y: -.3, z: 0, width: 240, height: .6, depth: 240 };
const wall = { id: 'panel', kind: 'wall', x: 0, y: 2, z: -3, width: 20, height: 4, depth: 1 };
const target = { id: 'target', x: 0, y: 1.5, z: -7, width: 1.2, height: 3, depth: .5, maxHp: 200 };
const arena = (solids = [wall], targets = [target]) => ({ spawn: { x: 0, y: 0, z: 0, yaw: 0 }, solids: [floor, ...solids], targets });
const close = (actual, expected, tolerance = 1e-4) => assert.ok(Math.abs(actual - expected) < tolerance, `${actual} != ${expected}`);

async function fire(t, weaponId, map = arena(), input = {}) {
  const world = await createFpsWorld(map);
  t.after(() => world.dispose());
  world.addPlayer('a');
  world.resetPlayer('a', undefined, weaponId);
  for (let i = 0; i < 20; i++) world.step();
  const state = world.step({ a: { fireHeld: true, aimHeld: true, ...input } });
  return { world, state, shot: state.events.find(event => event.type === 'shot'), hit: state.events.find(event => event.type === 'hit') };
}

test('both machine guns cross one thin wall and reduce damage at the authoritative target', async t => {
  for (const id of ['lmg', 'laser_lmg']) {
    const { state, shot, hit } = await fire(t, id);
    assert.equal(shot.contact.kind, 'victim');
    assert.equal(shot.penetrations.length, 1);
    const passage = shot.penetrations[0];
    assert.equal(passage.solidId, 'panel');
    assert.equal(passage.solidKind, 'wall');
    close(passage.entry.z, -2.5);
    close(passage.exit.z, -3.5);
    assert.deepEqual([passage.entry.nx, passage.entry.ny, passage.entry.nz], [0, 0, 1]);
    assert.deepEqual([passage.exit.nx, passage.exit.ny, passage.exit.nz], [0, 0, -1]);
    close(passage.thickness, 1, .0001);
    assert.equal(hit.penetrated, true);
    assert.equal(hit.damageScale, .65);
    close(hit.damage, WEAPONS[id].damage * .65);
    close(state.targets[0].hp, 200 - hit.damage);
    assert.equal(state.players[0].rifle.magazine, WEAPONS[id].magazineSize - 1);
    assert.deepEqual(state.players[0].stats, { shots: 1, hits: 1, kills: 0 });
  }
});

test('other firearms still stop at the same first wall', async t => {
  for (const id of ['rifle', 'smg', 'pistol', 'sniper', 'shotgun', 'laser_rifle', 'laser_smg', 'laser_lance']) {
    const { shot, hit, state } = await fire(t, id);
    assert.equal(shot.contact.solidId, 'panel', id);
    assert.equal(shot.penetrations, undefined, id);
    assert.equal(hit, undefined, id);
    assert.equal(state.targets[0].hp, 200, id);
  }
});

test('direct machine gun hits keep their damage and stop at the first victim', async t => {
  for (const id of ['lmg', 'laser_lmg']) {
    const { shot, hit, state } = await fire(t, id, arena([wall], [{ ...target, z: -1.5 }, { ...target, id: 'behind' }]));
    assert.equal(shot.penetrations, undefined);
    assert.equal(hit.damage, WEAPONS[id].damage);
    assert.equal(hit.penetrated, undefined);
    assert.equal(state.targets[1].hp, 200);
  }
});

test('thick walls, ground and explicit outer boundaries cannot be crossed', async t => {
  for (const solid of [{ ...wall, depth: 1.3 }, { ...wall, kind: 'ground', depth: .2 }, { ...wall, boundary: true, depth: .2 }]) {
    const { shot, hit } = await fire(t, 'laser_lmg', arena([solid]));
    assert.equal(shot.penetrations, undefined);
    assert.equal(shot.contact.solidId, 'panel');
    assert.equal(hit, undefined);
  }
  const { shot } = await fire(t, 'laser_lmg', { ...FPS_ARENA, spawn: { x: 0, y: 0, z: -17, yaw: 0 }, targets: [] });
  assert.equal(shot.contact.solidId, 'north');
  assert.equal(shot.penetrations, undefined);
  assert.ok(FPS_ARENA.solids.filter(solid => ['north', 'south', 'west', 'east'].includes(solid.id)).every(solid => solid.boundary));
});

test('second walls stop the shot after its first exit', async t => {
  const { shot, hit, state } = await fire(t, 'laser_lmg', arena([wall, { ...wall, id: 'second', z: -5, depth: .2 }]));
  assert.equal(shot.penetrations.length, 1);
  assert.equal(shot.penetrations[0].solidId, 'panel');
  assert.equal(shot.contact.solidId, 'second');
  close(shot.distance, 4.9);
  assert.equal(hit, undefined);
  assert.equal(state.targets[0].hp, 200);
});

test('overlapping solids and embedded victims cannot be skipped by penetration', async t => {
  for (const map of [
    arena([wall, { ...wall, id: 'overlap', z: -3.3 }]),
    arena([wall], [{ ...target, z: -3.1 }]),
  ]) {
    const { shot, hit, state } = await fire(t, 'laser_lmg', map);
    assert.equal(shot.penetrations, undefined);
    assert.equal(shot.contact.solidId, 'panel');
    assert.equal(hit, undefined);
    assert.equal(state.targets[0].hp, 200);
  }
  const { shot, hit } = await fire(t, 'laser_lmg', arena([wall], [{ ...target, z: -3.7501 }]));
  assert.equal(shot.penetrations.length, 1);
  assert.equal(hit.targetId, 'target');
  close(hit.distance, 3.5001);
});

test('thickness follows the actual diagonal path and side exit normal', async t => {
  const glancing = await fire(t, 'laser_lmg', arena(), { yaw: .7 });
  assert.equal(glancing.shot.penetrations, undefined);
  const diagonal = await fire(t, 'laser_lmg', arena(), { yaw: .5 });
  close(diagonal.shot.penetrations[0].thickness, 1 / Math.cos(.5));
  const side = await fire(t, 'laser_lmg', arena([{ ...wall, x: -3, z: 0, width: .2, depth: 10 }], []), { yaw: Math.PI / 2 });
  const passage = side.shot.penetrations[0];
  close(passage.entry.x, -2.9);
  close(passage.exit.x, -3.1);
  assert.deepEqual([passage.exit.nx, passage.exit.ny, passage.exit.nz], [-1, 0, 0]);
});

test('penetration never extends range or accepts a wall exit beyond range', async t => {
  const unreachableExit = await fire(t, 'laser_lmg', arena([{ ...wall, z: -95, depth: .2 }], []));
  assert.equal(unreachableExit.shot.penetrations, undefined);
  close(unreachableExit.shot.distance, 94.9);
  const beyondRange = await fire(t, 'laser_lmg', arena([{ ...wall, z: -90 }], [{ ...target, z: -99 }]));
  assert.equal(beyondRange.shot.penetrations.length, 1);
  assert.equal(beyondRange.shot.contact.kind, 'miss');
  assert.equal(beyondRange.shot.distance, 95);
  assert.equal(beyondRange.hit, undefined);
});

test('near muzzle obstruction and an origin inside a solid never bypass the wall', async t => {
  for (const solid of [{ ...wall, z: -.3, depth: .2 }, { ...wall, z: 0, depth: 1 }]) {
    const { shot, hit } = await fire(t, 'laser_lmg', arena([solid]));
    assert.equal(shot.blockedByMuzzle, true);
    assert.equal(shot.penetrations, undefined);
    assert.equal(hit, undefined);
  }
});

test('continuous beam preview and query-only opponents share penetration without applying preview damage', async t => {
  const { world, shot, state } = await fire(t, 'laser_lmg');
  const before = state.targets[0].hp;
  const preview = world.previewBeam('a', { fireHeld: true });
  assert.deepEqual(preview.penetrations, shot.penetrations);
  assert.equal(preview.distance, shot.distance);
  assert.equal(world.snapshot().targets[0].hp, before);
  assert.equal(world.previewBeam('a', { fireHeld: false }), null);
  world.setQueryPlayers([{ id: 'remote', player: { x: 0, y: 0, z: -5, stance: 'standing', alive: true } }]);
  const remote = world.previewBeam('a', { fireHeld: true });
  assert.equal(remote.contact.targetId, 'remote');
  assert.equal(remote.penetrations.length, 1);
  world.stopBeams();
  assert.equal(world.player('a').beam, null);
});

test('online snapshots preserve authoritative penetration and attenuated player damage', async t => {
  for (const id of ['lmg', 'laser_lmg']) {
    const duel = await createFpsDuel({ arena: arena([{ ...wall, z: 0 }], []) });
    t.after(() => duel.dispose());
    duel.join('a', 'Alpha');
    duel.join('b', 'Bravo');
    let seq = 0;
    const input = fields => duel.submitInput('a', { epoch: 1, lifeId: 1, seq: seq++, ...fields });
    input({ weaponId: id });
    for (let i = 0; i < 70; i++) duel.step();
    input({ fireHeld: true, aimHeld: true, yaw: 0 });
    const state = duel.step();
    const shot = state.events.find(event => event.type === 'shot' && event.weaponId === id);
    const hit = state.events.find(event => event.type === 'hit' && event.weaponId === id);
    assert.equal(shot.penetrations.length, 1);
    assert.equal(shot.epoch, 1);
    assert.ok(shot.eventId > 0);
    assert.equal(hit.targetId, 'b');
    close(state.players.find(player => player.id === 'b').hp, 100 - WEAPONS[id].damage * .65);
    const serialized = JSON.parse(JSON.stringify(state));
    assert.deepEqual(serialized.events.find(event => event.eventId === shot.eventId).penetrations, shot.penetrations);
    if (id === 'laser_lmg') assert.deepEqual(serialized.players.find(player => player.id === 'a').actor.beam.penetrations, shot.penetrations);
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ArenaDestruction, DESTRUCTION_RULES, destructionCell, destructionHoles, destructionLayout, destructionPieces } from '../src/game/fps/destruction.js';
import { DestructionView } from '../src/game/fps/destruction-view.js';
import { PenetrationEffects } from '../src/game/fps/penetration-effects.js';
import { createFpsWorld } from '../src/game/fps/core.js';
import { createFpsDuel } from '../src/game/fps/duel.js';
import { FpsDuelClient } from '../src/game/fps/duel-client.js';
import { FPS_ARENA } from '../src/game/fps/arena.js';
import { WEAPONS } from '../src/game/fps/weapons.js';

const floor = { id: 'floor', kind: 'ground', x: 0, y: -.3, z: 0, width: 80, height: .6, depth: 80 };
const wall = { id: 'panel', kind: 'wall', x: 0, y: 1.65, z: -3, width: 4.4, height: 3.3, depth: .5 };
const target = { id: 'target', x: 0, y: 1.5, z: -7, width: 2, height: 3, depth: .5, maxHp: 2000 };
const map = (solids = [wall], targets = [target]) => ({ spawn: { x: 0, y: 0, z: 0, yaw: 0 }, solids: [floor, ...solids], targets });
const point = { x: 0, y: 1.62, z: -2.75 };
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-4, `${actual} != ${expected}`);
async function worldFor(t, weaponId = 'laser_lmg', arena = map()) {
  const world = await createFpsWorld(arena); t.after(() => world.dispose());
  world.addPlayer('a'); world.resetPlayer('a', undefined, weaponId);
  for (let i = 0; i < 24; i++) world.step();
  return world;
}
function fireShots(world, count, input = {}) {
  const shots = [];
  for (let i = 0; i < 2000 && shots.length < count; i++) {
    const state = world.step({ a: { fireHeld: true, aimHeld: true, ...input } });
    shots.push(...state.events.filter(event => event.type === 'shot'));
  }
  assert.equal(shots.length, count);
  return shots;
}

test('four accepted machine-gun hits open a real passage and the next rifle shot deals direct damage', async t => {
  for (const weaponId of ['lmg', 'laser_lmg']) {
    const world = await worldFor(t, weaponId);
    const shots = fireShots(world, 3);
    assert.ok(shots.every(shot => shot.penetrations?.length === 1));
    assert.deepEqual(world.snapshot().destruction.solids[0].cells.map(([, damage]) => damage), [84]);
    fireShots(world, 1);
    const state = world.snapshot();
    assert.equal(state.destruction.solids[0].cells[0][1], 112);
    world.resetPlayer('a', undefined, 'rifle');
    for (let i = 0; i < 24; i++) world.step();
    const before = world.snapshot().targets[0].hp;
    const [rifle] = fireShots(world, 1);
    assert.equal(rifle.contact.targetId, 'target'); assert.equal(rifle.penetrations, undefined);
    close(before - world.snapshot().targets[0].hp, WEAPONS.rifle.damage);
    world.resetPlayer('a', undefined, 'rifle');
    const [beside] = fireShots(world, 1, { yaw: .25 });
    assert.equal(beside.contact.solidId, 'panel');
  }
});

test('wall durability consumes explicit damage, rejects invalid amounts and caps an opening at 112', () => {
  const state = new ArenaDestruction([wall]);
  for (const amount of [undefined, null, 0, -28, NaN, Infinity, '28']) assert.equal(state.hit(wall.id, point, amount), false);
  assert.deepEqual(state.snapshot(), { version: 2, revision: 0, solids: [] });
  assert.equal(DESTRUCTION_RULES.cellHp, 112);
  assert.equal(state.hit(wall.id, point, 28), false);
  assert.equal(state.cells(wall.id)[0][1], 28);
  assert.equal(state.hit(wall.id, point, 14), false);
  assert.equal(state.cells(wall.id)[0][1], 42);
  assert.equal(state.hit(wall.id, point, 69.5), false);
  assert.equal(destructionHoles(wall, state.cells(wall.id)).length, 0);
  assert.equal(state.hit(wall.id, point, 28), true);
  assert.equal(state.cells(wall.id)[0][1], 112);
  const opened = state.snapshot();
  assert.equal(state.hit(wall.id, point, 28), false);
  assert.deepEqual(state.snapshot(), opened);
});

test('eligible first walls take 28 damage even when overlap, a victim, angle or range prevents penetration', async t => {
  for (const weaponId of ['lmg', 'laser_lmg']) for (const [arena, input] of [
    [map([wall, { ...wall, id: 'overlap', z: -3.3 }]), {}],
    [map([wall], [{ ...target, z: -3.1 }]), {}],
    [map([{ ...wall, width: 20, depth: 1 }]), { yaw: .7 }],
    [map([{ ...wall, z: -WEAPONS[weaponId].range, depth: .2 }], []), {}],
  ]) {
    const world = await worldFor(t, weaponId, arena);
    const [shot] = fireShots(world, 1, input);
    assert.equal(shot.penetrations, undefined);
    assert.equal(shot.contact.solidId, 'panel');
    assert.equal(world.snapshot().destruction.solids.length, 1);
    assert.deepEqual(world.snapshot().destruction.solids[0].cells.map(([, damage]) => damage), [28]);
    assert.ok(world.snapshot().targets.every(victim => victim.hp === victim.maxHp));
  }
});

test('muzzle impacts damage eligible wall material while boundaries and ground remain intact', async t => {
  for (const kind of ['wall', 'boundary', 'ground']) {
    const solid = { ...wall, z: -.3, depth: .2, ...(kind === 'boundary' ? { boundary: true } : { kind }) };
    const world = await worldFor(t, 'lmg', map([solid]));
    const [shot] = fireShots(world, 1);
    assert.equal(shot.blockedByMuzzle, true);
    assert.equal(shot.contact.solidId, 'panel');
    assert.equal(world.snapshot().targets[0].hp, target.maxHp);
    const cells = world.snapshot().destruction.solids.flatMap(entry => entry.cells);
    assert.deepEqual(cells.map(([, damage]) => damage), kind === 'wall' ? [28] : []);
  }
});

test('authoritative LMG shots retain 11.2 player damage while one wall consumes 28 structural damage', async t => {
  for (const covered of [false, true]) {
    const duel = await createFpsDuel({ arena: map(covered ? [{ ...wall, z: 0 }] : [], []) });
    t.after(() => duel.dispose());
    duel.join('a', 'Alpha'); duel.join('b', 'Bravo');
    assert.equal(duel.submitInput('a', { epoch: 1, lifeId: 1, seq: 0, weaponId: 'lmg' }), true);
    for (let i = 0; i < 70; i++) duel.step();
    assert.equal(duel.submitInput('a', { epoch: 1, lifeId: 1, seq: 1, fireHeld: true, aimHeld: true, yaw: 0 }), true);
    const state = JSON.parse(JSON.stringify(duel.step()));
    const hit = state.events.find(event => event.type === 'hit' && event.weaponId === 'lmg');
    close(hit.damage, covered ? 11.2 * .65 : 11.2);
    close(state.players.find(player => player.id === 'b').hp, 100 - hit.damage);
    assert.deepEqual(state.destruction.solids.flatMap(entry => entry.cells.map(([, damage]) => damage)), covered ? [28] : []);
  }
});

test('beam previews, repeated snapshots, idle frames and prediction never accumulate destruction', async t => {
  const world = await worldFor(t);
  fireShots(world, 1);
  const before = world.snapshot().destruction;
  for (let i = 0; i < 300; i++) {
    world.previewBeam('a', { fireHeld: true }); world.snapshot();
    world.step({ a: { fireHeld: true } }, { weapons: false });
  }
  assert.deepEqual(world.snapshot().destruction, before);
  fireShots(world, 3);
  assert.equal(world.previewBeam('a', { fireHeld: true }).penetrations, undefined);
});

test('other weapons, outer boundaries, ground and thick solids keep intact geometry', async t => {
  for (const [weapon, solid] of [['rifle', wall], ['laser_lmg', { ...wall, boundary: true }], ['laser_lmg', { ...wall, kind: 'ground' }], ['laser_lmg', { ...wall, depth: 1.5 }]]) {
    const world = await worldFor(t, weapon, map([solid]));
    fireShots(world, 6);
    assert.deepEqual(world.snapshot().destruction, { version: 2, revision: 0, solids: [] });
    assert.equal(world.snapshot().targets[0].hp, target.maxHp);
  }
});

test('neighboring cells progress separately and respawn preserves holes while round reset repairs them', async t => {
  const world = await worldFor(t);
  fireShots(world, 3); fireShots(world, 2, { yaw: .25 });
  assert.deepEqual(world.snapshot().destruction.solids[0].cells.map(([, damage]) => damage).sort((a, b) => a - b), [56, 84]);
  fireShots(world, 1, { yaw: 0 });
  const broken = world.snapshot().destruction;
  world.resetPlayer('a'); assert.deepEqual(world.snapshot().destruction, broken);
  world.reset(); assert.deepEqual(world.snapshot().destruction, { version: 2, revision: 0, solids: [] });
  assert.equal(fireShots(world, 1)[0].contact.solidId, 'panel');
});

test('remaining fragments retain the original one-wall penetration and a second wall blocks direct fire through a hole', async t => {
  const world = await worldFor(t, 'laser_lmg', map([wall, { ...wall, id: 'second', z: -5 }]));
  fireShots(world, 4);
  const [neighbor] = fireShots(world, 1, { yaw: .25 });
  assert.equal(neighbor.penetrations[0].solidId, 'panel');
  assert.equal(neighbor.contact.solidId, 'second');
  world.resetPlayer('a', undefined, 'rifle');
  const [through] = fireShots(world, 1);
  assert.equal(through.contact.solidId, 'second');
});

test('cover fronts, side walls and roof surfaces choose a full through-thickness hole', () => {
  for (const [id, axis] of [['cover-left', 'z'], ['cover-right', 'z'], ['tunnel-left', 'x'], ['tunnel-roof', 'y']]) {
    const solid = FPS_ARENA.solids.find(value => value.id === id), grid = destructionLayout(solid);
    assert.equal(grid.axis, axis);
    const state = new ArenaDestruction([solid]);
    const contact = { x: solid.x, y: solid.y, z: solid.z };
    for (let i = 0; i < 4; i++) state.hit(solid.id, contact, 28);
    const hole = destructionHoles(solid, state.cells(solid.id))[0], extent = { x: 'width', y: 'height', z: 'depth' }[axis];
    assert.equal(hole[extent], solid[extent]);
    assert.equal(destructionCell(solid, { ...contact, [grid.u]: solid[grid.u] + solid[{ x: 'width', y: 'height', z: 'depth' }[grid.u]] / 2 + 1e-8 }) === null, false);
  }
});

test('damage storage and geometry remain bounded while existing cells can still finish opening', () => {
  const solids = Array.from({ length: 6 }, (_, i) => ({ ...wall, id: `panel-${i}`, width: 8, height: 8, y: 4 }));
  const state = new ArenaDestruction(solids);
  for (const solid of solids) for (let index = 0; index < 100; index++) state.hit(solid.id, { x: -3.8 + index % 20 * .4, y: .2 + Math.floor(index / 20) * .4, z: solid.z }, 28);
  const before = state.snapshot();
  assert.equal(before.solids.reduce((sum, solid) => sum + solid.cells.length, 0), 128);
  assert.ok(before.solids.every(solid => solid.cells.length <= 32));
  for (let i = 0; i < 3; i++) state.hit(solids[0].id, { x: -3.8, y: .2, z: -3 }, 28);
  assert.equal(state.cells(solids[0].id)[0][1], 112);
  assert.ok(destructionPieces(solids[0], state.cells(solids[0].id)).length <= 5);
  assert.equal(destructionLayout({ ...wall, width: 10000 }), null);
});

test('render geometry and decorative straps expose the hole on both faces and restore on epoch reset', () => {
  const scene = new THREE.Scene(), view = new DestructionView([wall]), state = new ArenaDestruction([wall]);
  const mat = new THREE.MeshStandardMaterial(), base = new THREE.Mesh(new THREE.BoxGeometry(wall.width, wall.height, wall.depth), mat);
  base.position.set(wall.x, wall.y, wall.z); scene.add(base);
  const strap = new THREE.Mesh(new THREE.BoxGeometry(.1, wall.height, .6), mat); strap.position.copy(base.position); scene.add(strap);
  const untouched = strap.clone(); untouched.position.x = 1; scene.add(untouched);
  view.register(wall, [base, strap, untouched]);
  for (let i = 0; i < 4; i++) state.hit(wall.id, point, 28);
  view.sync(state.snapshot(), 1); scene.updateMatrixWorld(true);
  assert.equal(strap.visible, false); assert.equal(untouched.visible, true);
  const ray = (origin, direction) => new THREE.Raycaster(new THREE.Vector3(...origin), new THREE.Vector3(...direction), 0, 10).intersectObjects(scene.children.filter(mesh => mesh.visible));
  assert.equal(ray([0, 1.62, 0], [0, 0, -1]).length, 0);
  assert.equal(ray([0, 1.62, -6], [0, 0, 1]).length, 0);
  assert.ok(ray([.5, 1.62, 0], [0, 0, -1]).length > 0);
  const stable = view.inspect(); view.sync(state.snapshot(), 1); assert.deepEqual(view.inspect(), stable);
  view.sync(undefined, 2); assert.equal(base.visible, true); assert.equal(strap.visible, true); assert.equal(view.inspect().holes.length, 0);
  view.sync(state.snapshot(), 1); assert.equal(view.inspect().holes.length, 0);
  view.dispose(); base.geometry.dispose(); strap.geometry.dispose(); mat.dispose();
});

test('persistent cavity marks are removed at opened holes without suppressing transient debris', () => {
  const view = new DestructionView([wall]), state = new ArenaDestruction([wall]);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(wall.width, wall.height, wall.depth), new THREE.MeshStandardMaterial());
  mesh.position.set(wall.x, wall.y, wall.z); const scene = new THREE.Scene(); scene.add(mesh); view.register(wall, [mesh]);
  const effects = new PenetrationEffects(scene);
  effects.consume([{ type: 'shot', weaponId: 'lmg', attackId: 1, penetrations: [{ solidId: wall.id, thickness: .5, entry: { ...point, nx: 0, ny: 0, nz: 1 }, exit: { ...point, z: -3.25, nx: 0, ny: 0, nz: -1 } }] }]);
  assert.equal(effects.inspect().counts.marks, 2);
  for (let i = 0; i < 4; i++) state.hit(wall.id, point, 28);
  view.sync(state.snapshot()); effects.removeOpenMarks(view); effects.update(0);
  assert.equal(effects.inspect().counts.marks, 0); assert.ok(effects.inspect().counts.chips > 0);
  effects.dispose(); view.dispose(); mesh.geometry.dispose(); mesh.material.dispose();
});

test('late clients get complete holes, stale snapshots cannot heal them, and newer epochs reset collision', async t => {
  const authority = await worldFor(t); fireShots(authority, 4);
  const client = new FpsDuelClient(); client.session = { playerId: 'a' }; client.world = await createFpsWorld(map()); client.world.addPlayer('a');
  t.after(() => client.close());
  const state = { epoch: 1, tick: 200, phase: 'playing', destruction: authority.snapshot().destruction, players: [{ id: 'a', lifeId: 1, hp: 100, connected: true, checkpoint: authority.checkpoint('a') }] };
  assert.equal(client.accept(JSON.parse(JSON.stringify(state))), true);
  assert.deepEqual(client.world.snapshot().destruction, state.destruction);
  assert.equal(client.world.previewBeam('a', { fireHeld: true }).penetrations, undefined);
  assert.equal(client.accept({ ...state, tick: 199, destruction: undefined }), false);
  assert.deepEqual(client.world.snapshot().destruction, state.destruction);
  assert.equal(client.accept({ ...state, epoch: 2, tick: 1, destruction: { version: 2, revision: 0, solids: [] } }), true);
  assert.equal(client.world.previewBeam('a', { fireHeld: true }).penetrations.length, 1);
});

test('geometry synchronization refreshes queries without advancing the logical tick or moving players', async t => {
  const world = await worldFor(t), damage = new ArenaDestruction([wall]);
  for (let i = 0; i < 4; i++) damage.hit(wall.id, point, 28);
  const before = world.snapshot();
  world.syncDestruction(damage.snapshot());
  assert.equal(world.snapshot().tick, before.tick);
  assert.deepEqual(world.player('a').player, before.players[0].player);
  assert.equal(world.previewBeam('a', { fireHeld: true }).penetrations, undefined);
  world.syncDestruction();
  assert.equal(world.snapshot().tick, before.tick);
  assert.deepEqual(world.player('a').player, before.players[0].player);
  assert.equal(world.previewBeam('a', { fireHeld: true }).penetrations.length, 1);
});

test('diagonal rays still strike remaining fragments when crossing an open cell', async t => {
  const world = await worldFor(t, 'laser_lmg', map([wall], [])), damage = new ArenaDestruction([wall]);
  for (let i = 0; i < 4; i++) damage.hit(wall.id, point, 28);
  world.syncDestruction(damage.snapshot());
  const across = { x: -4.8, y: 0, z: 0, yaw: -Math.atan(1.6) };
  world.resetPlayer('a', across, 'laser_lmg');
  const [twoFragments] = fireShots(world, 1);
  assert.equal(twoFragments.penetrations[0].solidId, 'panel');
  close(twoFragments.penetrations[0].thickness, Math.hypot(.5, .8));
  world.resetPlayer('a', across, 'rifle');
  assert.equal(fireShots(world, 1)[0].contact.solidId, 'panel');
  world.resetPlayer('a', { x: .5, y: 0, z: 0, yaw: Math.atan(.25) }, 'laser_lmg');
  const [throughThenEdge] = fireShots(world, 1);
  assert.equal(throughThenEdge.penetrations[0].solidId, 'panel');
  assert.ok(throughThenEdge.penetrations[0].entry.x < -.1 && throughThenEdge.penetrations[0].entry.x > -.35);
  assert.ok(throughThenEdge.penetrations[0].entry.z < -2.75);
  world.resetPlayer('a', { x: .5, y: 0, z: 0, yaw: Math.atan(.25) }, 'rifle');
  assert.equal(fireShots(world, 1)[0].contact.solidId, 'panel');
});

test('four shots on either internal cut face damage the remaining cell without losing boundary hits', async t => {
  for (const weaponId of ['lmg', 'laser_lmg']) for (const side of [-1, 1]) {
    const world = await worldFor(t, weaponId, map([wall], [])), damage = new ArenaDestruction([wall]);
    for (let i = 0; i < 4; i++) damage.hit(wall.id, point, 28);
    world.syncDestruction(damage.snapshot());
    world.resetPlayer('a', { x: side * .5, y: 0, z: 0, yaw: side * Math.atan(.25) }, weaponId);
    for (let i = 0; i < 24; i++) world.step();
    const materialCell = side === 1 ? 48 : 50;
    for (let hit = 1; hit <= 4; hit++) {
      const [shot] = fireShots(world, 1);
      assert.equal(shot.penetrations[0].solidId, 'panel');
      assert.ok(shot.penetrations[0].entry.x * -side > .1 && shot.penetrations[0].entry.x * -side < .35);
      const cells = new Map(world.snapshot().destruction.solids[0].cells);
      assert.equal(cells.get(49), 112);
      assert.equal(cells.get(materialCell), hit * 28);
    }
    world.resetPlayer('a', { x: side * .5, y: 0, z: 0, yaw: side * Math.atan(.25) }, 'rifle');
    assert.equal(fireShots(world, 1)[0].contact.kind, 'miss');
  }
});

test('player capsules cannot fit one bullet hole but pass through an opened group of cells', async t => {
  const world = await worldFor(t, 'rifle', map([wall], [])), damage = new ArenaDestruction([wall]);
  for (let i = 0; i < 4; i++) damage.hit(wall.id, point, 28);
  world.syncDestruction(damage.snapshot());
  for (let i = 0; i < 200; i++) world.step({ a: { moveZ: 1, crouchHeld: true } });
  assert.ok(world.player('a').player.z > -2.5);
  for (const x of [-.4, 0, .4]) for (const y of [.18, .55, .92, 1.28]) for (let hit = 0; hit < 4; hit++) damage.hit(wall.id, { x, y, z: wall.z }, 28);
  world.syncDestruction(damage.snapshot()); world.resetPlayer('a', { x: 0, y: 0, z: 0, yaw: 0 }, 'rifle');
  for (let i = 0; i < 200; i++) world.step({ a: { moveZ: 1, crouchHeld: true } });
  assert.ok(world.player('a').player.z < -3.5);
});

test('arrows collide with an intact panel and hit the target through the removed geometry', async t => {
  for (const opened of [false, true]) {
    const world = await worldFor(t, 'bow'), damage = new ArenaDestruction([wall]);
    if (opened) {
      for (let i = 0; i < 4; i++) damage.hit(wall.id, point, 28);
      world.syncDestruction(damage.snapshot());
    }
    for (let i = 0; i < 108; i++) world.step({ a: { fireHeld: true } });
    world.step({ a: { fireHeld: false } });
    for (let i = 0; i < 60; i++) world.step();
    assert.equal(world.snapshot().targets[0].hp, opened ? target.maxHp - 100 : target.maxHp);
  }
});

test('snapshot boundary rejects malformed, unknown, duplicate and out-of-range cells', () => {
  const state = new ArenaDestruction([wall]);
  state.replace({ revision: 9, solids: [null, { solidId: 'missing', cells: [[0, 4]] }, { solidId: wall.id, cells: [null, 3, [0, 5], [-1, 4], [999999, 4], [1.5, 4], [0, 0], [0, 4], [0, 1], [1, 2]] }, { solidId: wall.id, cells: [[2, 4]] }] });
  assert.deepEqual(state.snapshot(), { version: 2, revision: 9, solids: [{ solidId: 'panel', cells: [[0, 112], [1, 56]] }] });
  state.replace(null); assert.deepEqual(state.snapshot(), { version: 2, revision: 0, solids: [] });
  state.replace({ revision: NaN, solids: 'invalid' }); assert.deepEqual(state.snapshot(), { version: 2, revision: 0, solids: [] });
});

test('legacy snapshots upgrade hit counts and damage snapshots preserve partial and complete openings', () => {
  const state = new ArenaDestruction([wall]), cell = destructionCell(wall, point);
  assert.deepEqual(state.replace({ revision: 3, solids: [{ solidId: wall.id, cells: [[cell, 3]] }] }), []);
  assert.equal(state.cells(wall.id)[0][1], 84);
  assert.equal(state.hit(wall.id, point, 28), true);
  const current = state.snapshot(), recovered = new ArenaDestruction([wall]);
  assert.deepEqual(recovered.replace(JSON.parse(JSON.stringify(current))), [wall.id]);
  assert.deepEqual(recovered.snapshot(), current);
  assert.deepEqual(recovered.replace({ version: 999, revision: 9, solids: [] }), []);
  assert.deepEqual(recovered.snapshot(), current);
  recovered.replace({ version: 2, revision: 5, solids: [{ solidId: wall.id, cells: [[0, 28], [1, 111.5], [2, 112], [3, 113], [4, -1], [5, '28'], [6, NaN], [7, Infinity], [8, 0]] }] });
  assert.deepEqual(recovered.cells(wall.id), [[0, 28], [1, 111.5], [2, 112]]);
  assert.deepEqual(destructionHoles(wall, recovered.cells(wall.id)).map(hole => hole.cell), [2]);
});

test('authoritative duel snapshots preserve destruction for reconnect and clear it on rematch', async t => {
  const duel = await createFpsDuel({ arena: map([{ ...wall, z: 0 }], []), winKills: 1 }); t.after(() => duel.dispose());
  duel.join('a', 'Alpha'); duel.join('b', 'Bravo'); let seq = 0;
  const input = fields => duel.submitInput('a', { epoch: duel.snapshot().epoch, lifeId: 1, seq: seq++, ...fields });
  input({ weaponId: 'laser_lmg' }); for (let i = 0; i < 70; i++) duel.step();
  for (let i = 0; i < 300 && !duel.snapshot().destruction.solids.some(entry => entry.cells.some(([, damage]) => damage === 112)); i++) { input({ fireHeld: true, aimHeld: true, yaw: 0 }); duel.step(); }
  const broken = duel.snapshot().destruction; assert.ok(broken.solids.some(entry => entry.cells.some(([, damage]) => damage === 112)));
  duel.setConnected('b', false); assert.deepEqual(duel.snapshot().destruction, broken);
  duel.setConnected('b', true); assert.deepEqual(JSON.parse(JSON.stringify(duel.snapshot())).destruction, broken);
  for (let i = 0; i < 1000 && duel.snapshot().phase !== 'finished'; i++) { input({ fireHeld: true, aimHeld: true, yaw: 0 }); duel.step(); }
  assert.equal(duel.snapshot().phase, 'finished');
  assert.equal(duel.voteRematch('a', 1), true); assert.equal(duel.voteRematch('b', 1), true);
  assert.equal(duel.snapshot().epoch, 2); assert.deepEqual(duel.snapshot().destruction, { version: 2, revision: 0, solids: [] });
});

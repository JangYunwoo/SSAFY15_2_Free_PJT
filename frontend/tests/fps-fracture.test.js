import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ArenaDestruction, destructionGeometry, destructionHoles, destructionLayout, pointInPolygon, triangulatePolygon } from '../src/game/fps/destruction.js';
import { DestructionView } from '../src/game/fps/destruction-view.js';
import { DestructionDebris } from '../src/game/fps/destruction-debris.js';
import { createFpsWorld, PLAYER_RULES } from '../src/game/fps/core.js';

const wall = { id: 'panel', kind: 'wall', x: 0, y: 1.65, z: -3, width: 4.4, height: 3.3, depth: .5 };
const floor = { id: 'floor', kind: 'ground', x: 0, y: -.3, z: 0, width: 80, height: .6, depth: 80 };
const contact = { x: 0, y: 1.62, z: -2.75 };
const open = (state, point = contact, id = wall.id) => { for (let i = 0; i < 4; i++) state.hit(id, point, 28); };

function renderFixture(t, solid = wall, options) {
  const scene = new THREE.Scene(), material = new THREE.MeshBasicMaterial(), original = new THREE.Mesh(new THREE.BoxGeometry(solid.width, solid.height, solid.depth), material);
  original.position.set(solid.x, solid.y, solid.z); scene.add(original);
  const view = new DestructionView([solid], options); view.register(solid, [original]);
  t.after(() => { view.dispose(); original.geometry.dispose(); material.dispose(); });
  return { scene, view, original, material };
}

function cast(scene, origin, direction) {
  scene.updateMatrixWorld(true);
  return new THREE.Raycaster(new THREE.Vector3(...origin), new THREE.Vector3(...direction), 0, 20).intersectObjects(scene.children.filter(mesh => mesh.visible));
}

test('debris falls through opened roofs and lands on intact roof areas', t => {
  const roof = { id: 'roof', kind: 'cover', x: 0, y: 1, z: 0, width: 4, height: .2, depth: 4 };
  const scene = new THREE.Scene(), material = new THREE.MeshBasicMaterial();
  const original = new THREE.Mesh(new THREE.BoxGeometry(4, .2, 4), material);
  scene.add(original);
  const view = new DestructionView([floor, roof]); view.register(roof, [original]);
  t.after(() => { view.dispose(); original.geometry.dispose(); material.dispose(); });
  const state = new ArenaDestruction([roof]); open(state, { x: 0, y: 1.1, z: 0 }, roof.id);
  view.sync(state.snapshot(), 1);
  const hole = view.inspect().holes[0], center = hole.polygon.reduce((p, v) => [p[0] + v[0] / hole.polygon.length, p[1] + v[1] / hole.polygon.length], [0, 0]);
  const source = { solid: { ...wall, id: 'source' }, originals: [original] };
  view.debris.emit(source, [{ cell: 1, polygon: [[-.05, 2], [.05, 2], [0, 2.1]] }, { cell: 2, polygon: [[-.05, 2], [.05, 2], [0, 2.1]] }], 1);
  for (const fragment of view.debris.fragments) {
    fragment.mesh.position.set(center[0] + (fragment.cell === 2 ? 1 : 0), 2, center[1]);
    fragment.velocity.set(0, 0, 0); fragment.spin.set(0, 0, 0);
  }
  view.update(.8);
  const chunks = view.inspect().debris.chunks;
  assert.equal(chunks.find(chunk => chunk.cell === 1).supportTop, 0);
  assert.equal(chunks.find(chunk => chunk.cell === 2).supportTop, 1.1);
});

test('jagged visible edges and authoritative collision agree from both faces', async t => {
  const { scene, view } = renderFixture(t), state = new ArenaDestruction([wall]); open(state); view.sync(state.snapshot(), 1);
  const world = await createFpsWorld({ spawn: { x: 0, y: 0, z: 0, yaw: 0 }, solids: [floor, wall], targets: [] }); t.after(() => world.dispose());
  world.addPlayer('a'); world.syncDestruction(state.snapshot());
  const polygon = view.inspect().holes[0].polygon;
  assert.equal(polygon.length, 12);
  assert.ok(polygon.filter((a, i) => { const b = polygon[(i + 1) % polygon.length]; return Math.abs(a[0] - b[0]) > .001 && Math.abs(a[1] - b[1]) > .001; }).length >= 8);
  for (let edge = 0; edge < polygon.length; edge++) {
    const a = polygon[edge], b = polygon[(edge + 1) % polygon.length], length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (const side of [-1, 1]) {
      const x = (a[0] + b[0]) / 2 - side * (b[1] - a[1]) / length * .008;
      const y = (a[1] + b[1]) / 2 + side * (b[0] - a[0]) / length * .008;
      const blocked = side === -1;
      assert.equal(cast(scene, [x, y, 0], [0, 0, -1]).length > 0, blocked, `front ${edge}/${side}`);
      assert.equal(cast(scene, [x, y, -6], [0, 0, 1]).length > 0, blocked, `back ${edge}/${side}`);
      world.resetPlayer('a', { x, y: y - PLAYER_RULES.standingEye - PLAYER_RULES.skin, z: 0, yaw: 0 }, 'laser_lmg');
      assert.equal(!!world.previewBeam('a', { fireHeld: true, aimHeld: true }).penetrations?.length, blocked, `collision ${edge}/${side}`);
    }
  }
});

test('adjacent holes merge across their former boundary without changing the existing opening', t => {
  const { scene, view, original, material } = renderFixture(t), state = new ArenaDestruction([wall]);
  const strap = new THREE.Mesh(new THREE.BoxGeometry(.08, wall.height, wall.depth + .04), material);
  strap.position.set(.2, wall.y, wall.z); scene.add(strap); view.register(wall, [original, strap]); t.after(() => strap.geometry.dispose());
  open(state); const before = destructionHoles(wall, state.cells(wall.id))[0];
  view.sync(state.snapshot(), 1);
  open(state, { ...contact, x: .4 });
  view.sync(state.snapshot(), 1, { animate: false });
  const holes = view.inspect().holes;
  assert.equal(holes.length, 2);
  assert.deepEqual(holes.find(hole => hole.cell === before.cell).polygon, before.polygon);
  for (let edge = 3; edge < 6; edge++) {
    const a = before.polygon[edge], b = before.polygon[edge + 1];
    for (const offset of [-.015, 0, .015]) {
      const x = (a[0] + b[0]) / 2 + offset, y = (a[1] + b[1]) / 2;
      assert.equal(cast(scene, [x, y, 0], [0, 0, -1]).length, 0);
      assert.equal(cast(scene, [x, y, -6], [0, 0, 1]).length, 0);
    }
  }
  const inside = cast(scene, [0, 1.62, wall.z], [1, 0, 0]);
  assert.ok(inside.length && inside[0].distance > .4);
  const replay = new ArenaDestruction([wall]); replay.replace(JSON.parse(JSON.stringify(state.snapshot())));
  const geometry = destructionGeometry(wall, state.cells(wall.id)), recovered = destructionGeometry(wall, replay.cells(wall.id));
  assert.deepEqual(geometry.vertices, recovered.vertices); assert.deepEqual(geometry.indices, recovered.indices);
});

test('walls, side panels and roofs show correctly oriented exposed faces and debris', t => {
  const solids = [wall, { ...wall, id: 'side', width: .5, depth: 4.4 }, { ...wall, id: 'roof', kind: 'cover', width: 4.4, height: .5, depth: 3.3 }];
  for (const solid of solids) {
    const { scene, view, original } = renderFixture(t, solid), state = new ArenaDestruction([solid]), grid = destructionLayout(solid);
    open(state, solid, solid.id); view.sync(state.snapshot(), 1);
    const origin = [solid.x, solid.y, solid.z], axis = ['x', 'y', 'z'].indexOf(grid.axis), u = ['x', 'y', 'z'].indexOf(grid.u);
    origin[axis] += 3; const direction = [0, 0, 0]; direction[axis] = -1;
    assert.equal(cast(scene, origin, direction).length, 0);
    origin[u] += .75;
    const hits = cast(scene, origin, direction); assert.ok(hits.length);
    assert.ok(hits[0].face.normal.getComponent(axis) > .9);
    const debris = new DestructionDebris(); t.after(() => debris.dispose());
    debris.emit({ solid, originals: [original] }, destructionHoles(solid, state.cells(solid.id)), 1);
    const chunks = scene.children.filter(mesh => mesh !== original && !mesh.name.startsWith('fps-destruction-'));
    assert.ok(chunks.length > 0);
    for (const mesh of chunks) {
      mesh.updateMatrixWorld(true);
      const start = mesh.position.clone(); start.setComponent(axis, solid[grid.axis] + 3);
      const intersections = new THREE.Raycaster(start, new THREE.Vector3(...direction), 0, 6).intersectObject(mesh);
      assert.ok(intersections.length, grid.axis);
      assert.ok(intersections[0].face.normal.getComponent(axis) > .9, grid.axis);
    }
  }
});

test('concave fracture surfaces triangulate once without inverted or overlapping faces', () => {
  const solid = { id: 'panel157', kind: 'wall', x: 0, y: 2, z: 0, width: 4, height: 4, depth: .4 };
  const cells = [0, 2, 4, 6, 8, 18, 19, 23, 32, 33, 39, 40, 45, 54, 55, 59, 63, 68, 70, 72, 76, 83, 89, 90, 99].map(index => [index, 112]);
  const geometry = destructionGeometry(solid, cells);
  for (const { polygon } of geometry.surfaces) {
    const area = polygon.reduce((sum, a, i) => { const b = polygon[(i + 1) % polygon.length]; return sum + a[0] * b[1] - a[1] * b[0]; }, 0);
    let triangleArea = 0;
    for (const face of triangulatePolygon(polygon)) {
      const [a, b, c] = face.map(index => polygon[index]), cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      assert.ok(cross > 1e-12); triangleArea += cross;
      assert.equal(pointInPolygon([(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3], polygon), true);
    }
    assert.ok(Math.abs(area - triangleArea) < 1e-9);
  }
});

test('debris only follows new live openings and clears across replay, reconnect, reset and reduced motion', t => {
  const { view } = renderFixture(t), state = new ArenaDestruction([wall]);
  view.sync(state.snapshot(), 1); open(state); view.sync(state.snapshot(), 1);
  const first = view.inspect().debris; assert.ok(first.count > 0);
  view.sync(state.snapshot(), 1); assert.deepEqual(view.inspect().debris, first);
  view.sync({ revision: 0, solids: [] }, 1); assert.deepEqual(view.inspect().debris, first);
  view.update(.7);
  for (const chunk of view.inspect().debris.chunks) assert.ok(chunk.position[1] < chunk.origin[1]);
  view.sync(state.snapshot(), 1, { animate: false }); assert.equal(view.inspect().debris.count, 0);
  open(state, { ...contact, x: .4 }); view.sync(state.snapshot(), 1);
  assert.equal(view.inspect().debris.count, 0);
  open(state, { ...contact, x: .8 }); view.sync(state.snapshot(), 1);
  assert.ok(view.inspect().debris.count > 0);
  view.sync(state.snapshot(), 2); assert.equal(view.inspect().debris.count, 0);
  const late = renderFixture(t).view; late.sync(state.snapshot(), 2); assert.equal(late.inspect().debris.count, 0);
  view.reset(); assert.equal(view.inspect().debris.count, 0); assert.equal(view.inspect().holes.length, 0);
  const reduced = renderFixture(t, wall, { reducedMotion: true }).view;
  reduced.sync({ revision: 0, solids: [] }, 1); reduced.sync(state.snapshot(), 1); assert.equal(reduced.inspect().debris.count, 0);
});

test('fully removed panels leave no collider and reset restores the wall', async t => {
  const solid = { ...wall, width: .4, height: .4, depth: .2 }, state = new ArenaDestruction([solid]); open(state);
  const world = await createFpsWorld({ spawn: { x: 0, y: 0, z: 0, yaw: 0 }, solids: [floor, solid], targets: [] }); t.after(() => world.dispose());
  world.addPlayer('a'); world.resetPlayer('a', undefined, 'laser_lmg');
  assert.equal(world.previewBeam('a', { fireHeld: true }).penetrations.length, 1);
  world.syncDestruction(state.snapshot()); assert.equal(world.previewBeam('a', { fireHeld: true }).penetrations, undefined);
  world.syncDestruction(); assert.equal(world.previewBeam('a', { fireHeld: true }).penetrations.length, 1);
});

test('maximum-size panels keep geometry bounded by damaged neighborhoods', () => {
  const solid = { ...wall, width: 25.6, height: 25.6, y: 12.8 };
  const cells = Array.from({ length: 32 }, (_, i) => [(Math.floor(i / 8) * 16 + 4) * 64 + (i % 8) * 8 + 3, 112]);
  const geometry = destructionGeometry(solid, cells);
  assert.ok(geometry.indices.length / 3 < 10000);
  assert.ok(geometry.surfaces.length < 400);
  assert.ok([...geometry.vertices].every(Number.isFinite));
});

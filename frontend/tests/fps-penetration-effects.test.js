import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PenetrationEffects } from '../src/game/fps/penetration-effects.js';
import { FpsPresentation } from '../src/game/fps/presentation.js';

const crossing = () => ({ solidId: 'cover', solidKind: 'wall', thickness: .2,
  entry: { x: 0, y: 1, z: -2, nx: 0, ny: 0, nz: 1 },
  exit: { x: 0, y: 1, z: -2.2, nx: 0, ny: 0, nz: -1 } });
const shot = (extra = {}) => ({ type: 'shot', weaponId: 'lmg', actorId: 'self', attackId: 1, penetrations: [crossing()], ...extra });
const close = (a, b) => assert.ok(new THREE.Vector3(...a).distanceTo(new THREE.Vector3(...b)) < 1e-6, `${a} != ${b}`);

test('accepted crossings leave an entry and larger exit cavity fixed to their wall faces', () => {
  const scene = new THREE.Scene(), fx = new PenetrationEffects(scene);
  fx.consume([shot()]);
  const first = fx.inspect();
  assert.deepEqual(first.counts, { marks: 2, chips: 8, dust: 4 });
  close(first.marks[0].position, [0, 1, -1.993]);
  close(first.marks[1].position, [0, 1, -2.207]);
  assert.ok(first.marks[1].size > first.marks[0].size);
  for (const mark of first.marks) {
    assert.equal(mark.solidId, 'cover');
    close(new THREE.Vector3(0, 0, 1).applyQuaternion(new THREE.Quaternion(...mark.quaternion)).toArray(), mark.normal);
  }
  fx.update(10000);
  const old = fx.inspect();
  assert.deepEqual(old.counts, { marks: 2, chips: 0, dust: 0 });
  assert.deepEqual(old.marks.map(mark => mark.position), first.marks.map(mark => mark.position));
  const mesh = scene.getObjectByName('fps-penetration-marks');
  assert.equal(mesh.count, 2); assert.equal(mesh.material.depthTest, true); assert.equal(mesh.material.depthWrite, false);
  fx.dispose();
});

test('debris and dust animate into the open side while the laser rim cools', () => {
  const fx = new PenetrationEffects(new THREE.Scene());
  fx.consume([shot({ weaponId: 'laser_lmg' })]);
  const first = fx.inspect();
  assert.equal(first.marks[0].heat, 1);
  fx.update(.12);
  const active = fx.inspect();
  assert.ok(active.marks[0].heat < first.marks[0].heat && active.marks[0].heat > 0);
  for (const kind of ['chips', 'dust']) {
    assert.notDeepEqual(active[kind][0].position, first[kind][0].position);
    for (const particle of active[kind]) {
      const offset = new THREE.Vector3(...particle.position).sub(new THREE.Vector3(...particle.origin));
      assert.ok(offset.dot(new THREE.Vector3(...particle.normal)) > 0);
    }
  }
  fx.update(.7); const cooled = fx.inspect();
  assert.equal(cooled.marks[0].heat, 0); assert.equal(cooled.counts.chips, 0); assert.equal(cooled.counts.dust, 0);
  fx.dispose();
});

test('horizontal and nonunit normals keep face anchors and ejected fragments outside solids', () => {
  for (const normal of [[4, 0, 0], [0, -3, 0], [0, 2, 0], [1e200, 0, 0]]) {
    const fx = new PenetrationEffects(new THREE.Scene());
    const passage = crossing();
    Object.assign(passage.entry, { nx: normal[0], ny: normal[1], nz: normal[2] });
    fx.consume([shot({ penetrations: [passage] })]); fx.update(.3);
    const state = fx.inspect(), mark = state.marks[0];
    close(mark.normal, normal.map(value => value / Math.hypot(...normal)));
    close(new THREE.Vector3(0, 0, 1).applyQuaternion(new THREE.Quaternion(...mark.quaternion)).toArray(), mark.normal);
    for (const chip of state.chips.filter(value => value.side === 'entry')) {
      assert.ok(new THREE.Vector3(...chip.position).sub(new THREE.Vector3(...chip.origin)).dot(new THREE.Vector3(...chip.normal)) >= 0);
    }
    fx.dispose();
  }
});

test('only actual LMG shot crossings allocate effects and malformed faces are rejected together', () => {
  const scene = new THREE.Scene(), fx = new PenetrationEffects(scene);
  const malformed = [null, { ...crossing(), thickness: NaN }, { ...crossing(), thickness: 0 },
    { ...crossing(), entry: { ...crossing().entry, nx: NaN } }, { ...crossing(), exit: { ...crossing().exit, nz: 0 } },
    { ...crossing(), exit: { ...crossing().exit, z: Infinity } }];
  fx.consume([null, shot({ type: 'beam' }), shot({ weaponId: 'rifle' }), shot({ blockedByMuzzle: true }), shot({ penetrations: [] }),
    shot({ penetrations: [crossing(), crossing()] }), ...malformed.map(value => shot({ penetrations: [value] }))]);
  assert.equal(scene.children.length, 0); assert.equal(fx.inspect().seenEvents, 0);
  assert.deepEqual(fx.inspect().counts, { marks: 0, chips: 0, dust: 0 });
  fx.consume([shot()]); assert.equal(fx.inspect().counts.marks, 2);
  fx.dispose();
});

test('authoritative event and offline attack dedupe prevent repeated permanent marks', () => {
  const fx = new PenetrationEffects(new THREE.Scene());
  const event = shot({ eventId: 5, epoch: 1 });
  fx.consume([event, event], { epoch: 1 }); fx.consume([event]);
  assert.equal(fx.inspect().counts.marks, 2);
  fx.consume([shot({ eventId: 6, epoch: 1, actorId: 'other' })], { epoch: 1, source: 'remote' });
  assert.equal(fx.inspect().counts.marks, 4); assert.equal(fx.inspect().marks[2].source, 'remote');
  fx.clear(); fx.consume([shot(), shot()]);
  assert.equal(fx.inspect().counts.marks, 2);
  fx.consume([shot({ actorId: 'other' })]); assert.equal(fx.inspect().counts.marks, 4);
  fx.dispose();
});

test('new epochs and reset clear cavities and allow fresh shot identifiers without replaying stale rounds', () => {
  const fx = new PenetrationEffects(new THREE.Scene());
  fx.consume([shot({ eventId: 1, epoch: 1 })]);
  fx.update(0, { epoch: 2 }); assert.equal(fx.inspect().counts.marks, 0);
  fx.consume([shot({ eventId: 1, epoch: 1 })], { epoch: 1 }); assert.equal(fx.inspect().counts.marks, 0);
  fx.consume([shot({ eventId: 1, epoch: 2 })]); assert.equal(fx.inspect().counts.marks, 2);
  fx.consume([shot({ eventId: 2, epoch: 1 })]); assert.equal(fx.inspect().counts.marks, 2);
  fx.clear(); fx.consume([shot({ eventId: 1, epoch: 1 })]); assert.equal(fx.inspect().counts.marks, 2);
  fx.dispose();
});

test('persistent marks and transient work remain bounded with oldest marks replaced in pairs', () => {
  const fx = new PenetrationEffects(new THREE.Scene());
  for (let attackId = 1; attackId <= 600; attackId++) fx.consume([shot({ attackId })]);
  const state = fx.inspect();
  assert.deepEqual(state.counts, { marks: 96, chips: 192, dust: 96 });
  assert.equal(state.seenEvents, 512);
  assert.equal(state.marks[0].attackId, 553); assert.equal(state.marks.at(-1).attackId, 600);
  assert.equal(state.marks[0].side, 'entry'); assert.equal(state.marks[1].side, 'exit');
  fx.dispose();
});

test('paused time freezes all animation and reduced motion retains stationary unheated cavities', () => {
  const fx = new PenetrationEffects(new THREE.Scene());
  fx.consume([shot({ weaponId: 'laser_lmg' })]); fx.update(.1); const before = fx.inspect();
  for (const dt of [0, -1, NaN, Infinity]) fx.update(dt);
  assert.deepEqual(fx.inspect(), before); fx.dispose();
  const reduced = new PenetrationEffects(new THREE.Scene(), { reducedMotion: true });
  reduced.consume([shot({ weaponId: 'laser_lmg' })]);
  assert.deepEqual(reduced.inspect().counts, { marks: 2, chips: 0, dust: 0 });
  assert.equal(reduced.inspect().marks[0].heat, 0);
  const anchors = reduced.inspect().marks.map(mark => mark.position);
  reduced.update(20); assert.deepEqual(reduced.inspect().marks.map(mark => mark.position), anchors);
  reduced.dispose();
});

test('clear reuses allocations and disposal releases owned geometry, materials and instances once', () => {
  const scene = new THREE.Scene(), unrelated = new THREE.Group(); scene.add(unrelated);
  const fx = new PenetrationEffects(scene); fx.consume([shot()]);
  const meshes = scene.children.filter(node => node !== unrelated);
  let disposed = 0;
  for (const mesh of meshes) for (const resource of [mesh, mesh.geometry, mesh.material]) resource.addEventListener('dispose', () => disposed++);
  fx.clear(); fx.clear(); assert.equal(fx.inspect().counts.marks, 0); assert.equal(fx.inspect().seenEvents, 0);
  fx.consume([shot()]); assert.deepEqual(scene.children.filter(node => node !== unrelated), meshes);
  fx.dispose(); fx.dispose(); fx.consume([shot()]); fx.update(1);
  assert.equal(disposed, 9); assert.deepEqual(scene.children, [unrelated]); assert.equal(fx.inspect().counts.marks, 0);
});

test('presentation sends authoritative local and remote attacks to the same persistent effect owner', () => {
  const fx = new PenetrationEffects(new THREE.Scene()), nothing = () => {};
  const presentation = { penetrations: fx, projectiles: { consume: nothing, clear: nothing }, rifleView: { consume: nothing, reset: nothing },
    shots: { emit: nothing, clear: nothing }, blood: { emit: nothing, clear: nothing }, flames: { emit: nothing, clear: nothing }, burning: { clear: nothing },
    trajectory: { update: nothing }, targets: new Map(), duelActors: new Map(), tone: nothing, shotSound: nothing };
  presentation.consume = (events, options) => FpsPresentation.prototype.consume.call(presentation, events, options);
  const events = [shot({ eventId: 1, epoch: 3 }), shot({ actorId: 'other', weaponId: 'laser_lmg', eventId: 2, epoch: 3 })];
  FpsPresentation.prototype.consumeDuel.call(presentation, events, 'self', 3);
  const state = fx.inspect(); assert.equal(state.counts.marks, 4);
  assert.deepEqual(state.marks.map(mark => mark.source), ['local', 'local', 'remote', 'remote']);
  FpsPresentation.prototype.consumeDuel.call(presentation, events, 'self', 3); assert.equal(fx.inspect().counts.marks, 4);
  FpsPresentation.prototype.reset.call(presentation); assert.equal(fx.inspect().counts.marks, 0);
  fx.dispose();
});

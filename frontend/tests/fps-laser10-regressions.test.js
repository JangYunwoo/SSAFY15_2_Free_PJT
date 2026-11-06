import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { WEAPONS } from '../src/game/fps/weapons.js';
import { createFpsSimulation, FIXED_DT } from '../src/game/fps/core.js';
import { FirearmEffects } from '../src/game/fps/firearm-effects.js';
import { FpsPresentation } from '../src/game/fps/presentation.js';

const arena = { spawn: { x: 0, y: 0, z: 0, yaw: 0 }, solids: [{ id: 'floor', x: 0, y: -.3, z: 0, width: 40, height: .6, depth: 40 }], targets: [] };
const stepFor = (sim, seconds, input = {}) => { let state; for (let i = 0; i < Math.ceil(seconds / FIXED_DT); i++) state = sim.step(input); return state; };
const equip = (sim, id) => stepFor(sim, .55, { weaponId: id });
const shot = { type: 'shot', weaponId: 'laser_pistol', x: 0, y: 1.6, z: 0, dx: 0, dy: 0, dz: -1, distance: 5 };
const near = (a, b) => assert.ok(new THREE.Vector3(...a).distanceTo(new THREE.Vector3(...b)) < 1e-6, `${a} != ${b}`);

test('holding automatic fires at its cadence while semi-automatic requires release', async () => {
  for (const id of ['laser_smg', 'laser_pistol']) {
    const sim = await createFpsSimulation(arena); equip(sim, id);
    const ticks = [];
    for (let i = 0; i < 60; i++) if (sim.step({ fireHeld: true }).events.some(e => e.type === 'shot')) ticks.push(i);
    if (WEAPONS[id].automatic) {
      assert.ok(ticks.length > 2);
      for (let i = 1; i < ticks.length; i++) assert.ok((ticks[i] - ticks[i - 1]) * FIXED_DT >= WEAPONS[id].shotInterval - 1e-8);
    } else { assert.equal(ticks.length, 1); sim.step({ fireHeld: false }); assert.ok(sim.step({ fireHeld: true }).events.some(e => e.type === 'shot')); }
    sim.dispose();
  }
});

test('energy weapons keep independent ammunition and reject reloads in full, reload and switch phases', async () => {
  const sim = await createFpsSimulation(arena); equip(sim, 'laser_pistol');
  assert.ok(!sim.step({ reloadPressed: true }).events.some(e => e.type === 'reload-start'));
  sim.step({ fireHeld: true }); sim.step({ fireHeld: false });
  let state = sim.step({ reloadPressed: true }); assert.equal(state.rifle.phase, 'reloading');
  state = sim.step({ weaponId: 'laser_smg', reloadPressed: true });
  assert.equal(state.weaponId, 'laser_pistol'); assert.ok(!state.events.some(e => e.type === 'reload-start'));
  stepFor(sim, 1.3); state = sim.step({ weaponId: 'laser_smg', reloadPressed: true });
  assert.equal(state.rifle.phase, 'switching'); assert.ok(!state.events.some(e => e.type === 'reload-start'));
  state = equip(sim, 'laser_smg'); assert.equal(state.rifle.magazine, WEAPONS.laser_smg.magazineSize);
  sim.step({ fireHeld: true }); sim.step({ fireHeld: false });
  state = equip(sim, 'laser_pistol'); assert.equal(state.rifle.magazine, WEAPONS.laser_pistol.magazineSize); assert.equal(state.rifle.reserve, WEAPONS.laser_pistol.reserve - 1);
  state = equip(sim, 'laser_smg'); assert.equal(state.rifle.magazine, WEAPONS.laser_smg.magazineSize - 1);
  sim.dispose();
});

test('depleted energy reserve denies reload and empty magazine cannot fire', async () => {
  const sim = await createFpsSimulation(arena); const id = 'laser_smg'; const weapon = WEAPONS[id]; equip(sim, id);
  let state;
  for (let cycle = 0; cycle <= weapon.reserve / weapon.magazineSize; cycle++) {
    state = stepFor(sim, weapon.magazineSize * (weapon.shotInterval + FIXED_DT) + .2, { fireHeld: true });
    assert.equal(state.rifle.magazine, 0);
    sim.step({ fireHeld: false });
    if (cycle < weapon.reserve / weapon.magazineSize) { sim.step({ reloadPressed: true }); state = stepFor(sim, weapon.reloadSeconds + .1); }
  }
  assert.equal(state.rifle.reserve, 0);
  state = sim.step({ reloadPressed: true, fireHeld: true });
  assert.equal(state.rifle.phase, 'ready'); assert.ok(!state.events.some(e => e.type === 'shot' || e.type === 'reload-start'));
  sim.dispose();
});

test('local laser beams start at projected muzzle and end at authoritative ray across FOVs', () => {
  for (const fov of [28, 58, 78]) {
    const camera = new THREE.PerspectiveCamera(fov, 16 / 9, .05, 140), weaponCamera = new THREE.PerspectiveCamera(62, 16 / 9, .01, 10);
    camera.position.y = 1.6;
    const muzzle = new THREE.Vector3(.15, -.1, -.6), effects = new FirearmEffects(new THREE.Scene());
    effects.emit(shot, { kind: 'local', view: { emissionPose: () => ({ muzzle, rotation: new THREE.Quaternion() }) } });
    effects.update(0, { camera, weaponCamera }); const beam = effects.inspect().beams[0];
    assert.equal(beam.bridged, true); near(beam.endpoint, [0, 1.6, -5]);
    const expected = muzzle.clone().project(weaponCamera), actual = new THREE.Vector3(...beam.start).project(camera);
    assert.ok(Math.abs(expected.x - actual.x) < 1e-6 && Math.abs(expected.y - actual.y) < 1e-6);
    effects.dispose();
  }
});

test('remote laser falls back to ray origin when view is missing, invalid, distant or mismatched', () => {
  const poses = [null, { muzzle: new THREE.Vector3(NaN, 0, 0), rotation: new THREE.Quaternion() }, { muzzle: new THREE.Vector3(20, 0, 0), rotation: new THREE.Quaternion() }];
  for (const pose of poses) {
    const scene = new THREE.Scene(), effects = new FirearmEffects(scene);
    effects.emit(shot, { kind: 'remote', view: pose ? { emissionPose: () => pose } : null }); effects.update(0);
    const beam = effects.inspect().beams[0]; assert.equal(beam.bridged, false); near(beam.start, [0, 1.6, 0]); near(beam.endpoint, [0, 1.6, -5]);
    effects.dispose(); assert.equal(scene.children.length, 0);
  }
  const effects = new FirearmEffects(new THREE.Scene());
  effects.emit(shot, { kind: 'remote', view: { emissionPose: id => id === 'rifle' ? { muzzle: new THREE.Vector3(), rotation: new THREE.Quaternion() } : null } }); effects.update(0);
  assert.equal(effects.inspect().beams[0].bridged, false); effects.dispose();
});

test('simulated scattergun wall impacts survive into all eight beam endpoints', async () => {
  const sim = await createFpsSimulation({ ...arena, solids: [...arena.solids, { id: 'wall', x: 0, y: 2, z: -3, width: 20, height: 4, depth: .2 }] });
  equip(sim, 'laser_scattergun'); const state = sim.step({ fireHeld: true }); const event = state.events.find(e => e.type === 'shot');
  assert.equal(event.rays.length, 8); assert.ok(event.rays.every(r => r.contact.kind === 'surface' && r.contact.solidId === 'wall'));
  const effects = new FirearmEffects(new THREE.Scene()); effects.emit(event); effects.update(0); const result = effects.inspect();
  assert.equal(result.beams.length, 8); assert.equal(result.energyImpacts.length, 8);
  for (let i = 0; i < 8; i++) { const r = event.rays[i]; near(result.beams[i].endpoint, [r.x + r.dx * r.distance, r.y + r.dy * r.distance, r.z + r.dz * r.distance]); assert.ok(Math.abs(result.beams[i].endpoint[2] + 2.9) < .01); }
  effects.dispose(); sim.dispose();
});

function fakeAudio() {
  const audio = { state: 'running', currentTime: 4, sampleRate: 1000, destination: {}, oscillators: [], gains: [], buffers: 0, sources: [] };
  const param = () => ({ calls: [], setValueAtTime(...a) { this.calls.push(a); }, exponentialRampToValueAtTime(...a) { this.calls.push(a); } });
  const node = () => ({ connect(other) { return other; }, disconnect() { this.disconnected = true; }, start(t) { this.started = t ?? true; }, stop(t) { this.stopped = t; } });
  audio.createOscillator = () => { const o = { ...node(), frequency: param() }; audio.oscillators.push(o); return o; };
  audio.createGain = () => { const g = { ...node(), gain: param() }; audio.gains.push(g); return g; };
  audio.createBuffer = (_, length) => { audio.buffers++; return { getChannelData: () => new Float32Array(length) }; };
  audio.createBufferSource = () => { const s = node(); audio.sources.push(s); return s; };
  audio.createBiquadFilter = () => ({ ...node(), frequency: {} });
  return audio;
}

test('energy sounds schedule capped voices, quarter volume and release ended voices', () => {
  const audio = fakeAudio(), presentation = { audio };
  const play = (id, scale) => FpsPresentation.prototype.shotSound.call(presentation, id, scale);
  audio.state = 'suspended'; play('laser_pistol', 1); assert.equal(audio.oscillators.length, 0);
  audio.state = 'running'; play('laser_pistol', 1); play('laser_pistol', .25);
  assert.equal(audio.gains[1].gain.calls[0][0], audio.gains[0].gain.calls[0][0] * .25);
  for (let i = 0; i < 20; i++) play('laser_pistol', 1);
  assert.equal(audio.oscillators.length, 16); assert.equal(audio.buffers, 0);
  assert.ok(audio.oscillators[0].stopped > audio.oscillators[0].started);
  audio.oscillators[0].onended(); assert.equal(audio.oscillators[0].disconnected, true); assert.equal(audio.gains[0].disconnected, true);
  play('laser_pistol', 1); assert.equal(audio.oscillators.length, 17);
  presentation.tone = (...args) => FpsPresentation.prototype.tone.call(presentation, ...args);
  play('rifle', 1); assert.equal(audio.buffers, 1); assert.equal(audio.sources.length, 1); assert.ok(audio.sources[0].started);
});

test('surface energy rings keep their contact orientation and size with reduced motion', () => {
  for(const reducedMotion of [false,true]){
    const scene=new THREE.Scene(),effects=new FirearmEffects(scene,{reducedMotion}),camera=new THREE.PerspectiveCamera();
    camera.rotation.set(.3,.6,.2);
    effects.emit({...shot,contact:{kind:'surface',nx:1,ny:0,nz:0}});effects.update(0,{camera});
    const mesh=scene.getObjectByName('fps-firearm-energyImpacts'),first=new THREE.Matrix4();mesh.getMatrixAt(0,first);
    const position=new THREE.Vector3(),rotation=new THREE.Quaternion(),size=new THREE.Vector3();first.decompose(position,rotation,size);
    near(new THREE.Vector3(0,0,1).applyQuaternion(rotation).toArray(),[1,0,0]);
    effects.update(.04,{camera});const later=new THREE.Matrix4();mesh.getMatrixAt(0,later);
    assert.deepEqual(later.toArray(),first.toArray());
    effects.dispose();
  }
});

test('reset stops and disconnects every active energy voice before audio shutdown', () => {
  const audio=fakeAudio(),clear=()=>{},presentation={audio,trajectory:{update:clear},projectiles:{clear},blood:{clear},flames:{clear},burning:{clear},shots:{clear},penetrations:{clear}};
  for(let i=0;i<3;i++)FpsPresentation.prototype.shotSound.call(presentation,'laser_pistol',1);
  assert.equal(presentation.energyVoices.size,3);
  FpsPresentation.prototype.reset.call(presentation);
  assert.equal(presentation.energyVoices.size,0);
  assert.ok(audio.oscillators.every(o=>o.stopped===undefined&&o.disconnected&&o.onended===null));
  assert.ok(audio.gains.every(g=>g.disconnected));
  FpsPresentation.prototype.reset.call(presentation);
});

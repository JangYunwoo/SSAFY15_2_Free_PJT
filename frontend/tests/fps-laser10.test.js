import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { WEAPONS, WEAPON_IDS } from '../src/game/fps/weapons.js';
import { getFirearmAppearance } from '../src/game/fps/firearm-appearance.js';
import { FirearmEffects } from '../src/game/fps/firearm-effects.js';
import { createFpsSimulation, FIXED_DT } from '../src/game/fps/core.js';

const ids = WEAPON_IDS.filter(id => WEAPONS[id].ammoKind === 'energycell');
const arena = { spawn: { x: 0, y: 0, z: 0, yaw: 0 }, solids: [{ id: 'floor', x: 0, y: -.3, z: 0, width: 40, height: .6, depth: 40 }], targets: [] };
const advance = (sim, seconds, input = {}) => { let state; for (let i = 0; i < Math.ceil(seconds / FIXED_DT); i++) state = sim.step(input); return state; };
const shot = { type: 'shot', weaponId: 'laser_pistol', x: 0, y: 1, z: 0, dx: 0, dy: 0, dz: -1, distance: 5 };
test('ten energy definitions have distinct profiles', () => {
  assert.equal(ids.length, 10);
  assert.equal(new Set(ids.map(id => getFirearmAppearance(id).color)).size, 10);
  assert.equal(new Set(ids.map(id => getFirearmAppearance(id).width)).size, 10);
});
for (const id of ids) test(id + ' fires and reloads its own cell', async () => {
  const sim = await createFpsSimulation(arena), weapon = WEAPONS[id];
  sim.step({ weaponId: id }); advance(sim, .55, { weaponId: id });
  let state = sim.step({ weaponId: id, fireHeld: true });
  assert.equal(state.rifle.magazine, weapon.magazineSize - 1);
  if (!weapon.automatic) {
    state = advance(sim, weapon.shotInterval + .1, { weaponId: id, fireHeld: true });
    assert.equal(state.rifle.magazine, weapon.magazineSize - 1);
  }
  sim.step({ weaponId: id, fireHeld: false });
  state = sim.step({ weaponId: id, reloadPressed: true });
  assert.equal(state.rifle.phase, 'reloading');
  state = advance(sim, weapon.reloadSeconds + .1, { weaponId: id });
  assert.equal(state.rifle.magazine, weapon.magazineSize);
  assert.equal(state.rifle.reserve, weapon.reserve - 1);
  sim.dispose();
});
test('beam preserves endpoints, surface contact, reduced motion, bounds and cleanup', () => {
  const effects = new FirearmEffects(new THREE.Scene(), { reducedMotion: true });
  assert.equal(effects.emit({ ...shot, distance: NaN }), false);
  assert.equal(effects.emit(shot), true); effects.update(0);
  let state = effects.inspect();
  assert.deepEqual(state.beams[0].endpoint, [0, 1, -5]);
  assert.equal(state.beams[0].headDistance, state.beams[0].length);
  assert.equal(state.energyImpacts.length, 0);
  assert.equal(state.casings.length + state.smoke.length + state.tracers.length, 0);
  effects.emit({ ...shot, blockedByMuzzle: true, contact: { kind: 'surface', nx: 0, ny: 0, nz: 1 } });
  effects.update(0); state = effects.inspect();
  assert.equal(state.beams.at(-1).bridged, false);
  assert.equal(state.energyImpacts.length, 1);
  for (let i = 0; i < 200; i++) { effects.emit(shot); effects.update(0); }
  assert.equal(effects.inspect().beams.length, 96);
  effects.clear(); assert.equal(effects.inspect().beams.length, 0);
  effects.dispose(); effects.dispose(); assert.equal(effects.emit(shot), false);
});

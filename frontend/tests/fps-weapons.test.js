import test from 'node:test';
import assert from 'node:assert/strict';
import { WEAPONS, WEAPON_IDS, WEAPON_SWITCH_SECONDS, getWeapon, lookSensitivity } from '../src/game/fps/weapons.js';
import { RIFLE_RULES } from '../src/game/fps/core.js';

test('all weapons use a half-second switch and switching disables every aim sensitivity mode', () => {
  assert.equal(WEAPON_SWITCH_SECONDS, .5);
  for (const weaponId of WEAPON_IDS) {
    for (const aimHeld of [false, true]) assert.equal(lookSensitivity({ weaponId, phase: 'switching' }, aimHeld), .002);
    assert.equal(lookSensitivity({ weaponId, phase: 'ready' }, true), WEAPONS[weaponId].aimSensitivity);
  }
});

test('scope sensitivity exits during reload while original aiming and non-aim weapons retain their rules', () => {
  assert.equal(lookSensitivity({ weaponId: 'sniper', phase: 'ready' }, true), .00055);
  assert.equal(lookSensitivity({ weaponId: 'sniper', phase: 'reloading' }, true), .002);
  assert.equal(lookSensitivity({ weaponId: 'sniper', phase: 'ready' }, false), .002);
  for (const weaponId of ['rifle', 'smg', 'pistol']) assert.equal(lookSensitivity({ weaponId, phase: 'reloading' }, true), .00115);
  for (const weaponId of ['whip', 'bat', 'flamethrower']) assert.equal(lookSensitivity({ weaponId, phase: 'ready' }, true), .002);
  assert.equal(lookSensitivity(undefined, false), .002);
});

test('weapon registry keeps rifle rules and defines distinct immutable weapon profiles', () => {
  assert.deepEqual(WEAPON_IDS.slice(0, 8), ['rifle', 'smg', 'pistol', 'sniper', 'shotgun', 'whip', 'bat', 'flamethrower']);
  assert.equal(getWeapon(), WEAPONS.rifle);
  for (const invalid of ['toString', '__proto__', '', null, 1, {}]) assert.equal(getWeapon(invalid), undefined);
  assert.deepEqual(['rifle', 'smg', 'pistol'].map(id => {
    const weapon = getWeapon(id);
    assert.equal(weapon.id, id);
    assert.ok(Object.isFrozen(weapon));
    return [weapon.magazineSize, weapon.reserve, weapon.reloadSeconds, weapon.shotInterval, weapon.aimedShotInterval, weapon.damage, weapon.range, weapon.hipSpread, weapon.aimSpread, weapon.visualRecoil, weapon.automatic];
  }), [
    [30, 150, 1.8, 0.12, 0.14, 25, 100, 0.008, 0.001, 1, true],
    [32, 160, 1.5, 0.075, 0.085, 18, 75, 0.012, 0.002, 0.65, true],
    [12, 72, 1.25, 0.22, 0.22, 34, 60, 0.008, 0.001, 1.2, false],
  ]);
  assert.equal(WEAPONS.rifle.assetUrl, '/fps-assets/dongle-rifle-design-v1.glb');
  assert.equal(WEAPONS.smg.assetUrl, '/fps-assets/dongle-smg-design-v1.glb');
  assert.equal(WEAPONS.pistol.assetUrl, '/fps-assets/dongle-pistol-design-v1.glb');
  assert.equal(new Set(WEAPON_IDS.map(id => WEAPONS[id].label)).size, WEAPON_IDS.length);
  assert.ok(Object.isFrozen(WEAPONS));
  assert.ok(Object.isFrozen(WEAPON_IDS));
  for (const key of ['magazineSize', 'reserve', 'reloadSeconds', 'shotInterval', 'aimedShotInterval', 'damage', 'range']) assert.equal(RIFLE_RULES[key], WEAPONS.rifle[key]);
  assert.equal(RIFLE_RULES.respawnSeconds, 3);
});

test('new profiles encode scope, pellets, resource-free swings and fuel', () => {
  assert.deepEqual(WEAPON_IDS.slice(0, 8).map(id => WEAPONS[id].attackType), ['ray', 'ray', 'ray', 'ray', 'pellets', 'melee', 'melee', 'flame']);
  for (const id of WEAPON_IDS) assert.ok(Object.isFrozen(WEAPONS[id]));
  assert.deepEqual(['sniper', 'shotgun', 'flamethrower'].map(id => [WEAPONS[id].magazineSize, WEAPONS[id].reserve, WEAPONS[id].reloadSeconds]), [[3, 25, 2.6], [8, 40, 2.4], [100, 300, 3]]);
  assert.deepEqual([WEAPONS.sniper.aimMode, WEAPONS.sniper.aimFov, WEAPONS.sniper.aimSensitivity], ['scope', 28, 0.00055]);
  for (const id of ['whip', 'bat']) assert.deepEqual([WEAPONS[id].ammoMode, WEAPONS[id].magazineSize, WEAPONS[id].reserve, WEAPONS[id].reloadSeconds, WEAPONS[id].aimMode, WEAPONS[id].cameraRecoil], ['none', null, null, 0, 'none', 0]);
  assert.equal(WEAPONS.flamethrower.ammoMode, 'fuel');
  assert.equal(WEAPONS.shotgun.pelletCount, 8);
});

test('bat attacks 1.2 times as fast with matching contact timing and unchanged damage', () => {
  for(const field of ['shotInterval','aimedShotInterval','attackSeconds'])assert.equal(WEAPONS.bat[field],.8/1.2);
  assert.equal(WEAPONS.bat.windupSeconds,.17/1.2);
  assert.equal(WEAPONS.bat.damage,65);
  assert.equal(WEAPONS.bat.range,2.2);
  assert.equal(WEAPONS.whip.attackSeconds,.55);
});

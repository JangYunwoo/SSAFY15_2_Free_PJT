import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {WEAPONS,WEAPON_IDS,WEAPON_SWITCH_SECONDS} from '../src/game/fps/weapons.js';
import {getFirearmAppearance} from '../src/game/fps/firearm-appearance.js';
// @covers assets/fps/arsenal-manifest.json
// @covers frontend/public/fps-assets/
const balance = { sniper: { magazineSize: 3 }, flamethrower: { damage: 6 }, dmr: { magazineSize: 5 }, lmg: { magazineSize: 100, damage: 11.2, wallDamage: 28, penetration: { maxThickness: 1.25, damageScale: .65 } }, auto_shotgun: { magazineSize: 10 } };
const baseline=JSON.parse(await readFile(new URL('./fixtures/fps-before-sustain.json',import.meta.url)));
const selected=['laser_smg','laser_rifle','laser_lmg'];
test('only three existing lasers become held beams and keep their damage and energy cadence',()=>{
 assert.deepEqual(WEAPON_IDS.slice(0,28),baseline.ids);assert.equal(WEAPON_SWITCH_SECONDS,.5);
 assert.deepEqual(WEAPON_IDS.filter(id=>WEAPONS[id].beamMode==='continuous'),selected);
 for(const id of baseline.ids){
  if(!selected.includes(id))assert.deepEqual({...WEAPONS[id],assetUrl:baseline.definitions[id].assetUrl},{...baseline.definitions[id],...(balance[id]||{})},id);
  else for(const key of ['automatic','magazineSize','reserve','reloadSeconds','shotInterval','aimedShotInterval','damage','range','ammoMode','ammoKind','attackType','aimMode','aimFov','aimSensitivity'])assert.deepEqual(WEAPONS[id][key],baseline.definitions[id][key],`${id} ${key}`);
  assert.deepEqual(getFirearmAppearance(id)??null,baseline.appearances[id],`${id} appearance`);
 }
});
test('all twenty-eight weapon assets and manifest entries are untouched',async()=>{
 const manifest=JSON.parse(await readFile(new URL('../../assets/fps/arsenal-manifest.json',import.meta.url)));
 assert.deepEqual(manifest.weapons,baseline.manifest);
 for(const id of baseline.ids){const bytes=await readFile(new URL('../public'+baseline.definitions[id].assetUrl,import.meta.url));assert.equal(createHash('sha256').update(bytes).digest('hex'),baseline.assets[id].sha256,id);}
});

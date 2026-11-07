import test from 'node:test';
import assert from 'node:assert/strict';
import { WEAPONS, WEAPON_IDS, WEAPON_MENU_GROUPS, weaponIdForKey, cycleWeaponId, nearbyWeaponIds } from '../src/game/fps/weapons.js';
import { getFirearmAppearance } from '../src/game/fps/firearm-appearance.js';
import { createFpsSimulation, FIXED_DT } from '../src/game/fps/core.js';
import { weaponChoices } from '../src/game/fps/interface.js';
const added = ['carbine','ak_rifle','bullpup','dmr','lmg','micro_smg','pdw','heavy_pistol','revolver','auto_shotgun'];
const arena = { spawn:{x:0,y:0,z:0,yaw:0}, solids:[{id:'floor',x:0,y:-.3,z:0,width:40,height:.6,depth:40}], targets:[] };
const advance = (sim, seconds, input = {}) => { let state; for (let i=0;i<Math.ceil(seconds/FIXED_DT);i++) state=sim.step(input); return state; };
test('registry, controls, menu and explicit effects cover the complete arsenal', () => {
 assert.equal(WEAPON_IDS.length,31); assert.deepEqual(WEAPON_IDS.slice(8,18),added);
 assert.deepEqual([...WEAPON_MENU_GROUPS.flatMap(g=>g.ids)].sort(), [...WEAPON_IDS].sort());
 assert.deepEqual(Array.from({length:10},(_,i)=>weaponIdForKey(`Digit${(i+1)%10}`)),WEAPON_IDS.slice(0,10));
 assert.equal(weaponIdForKey('DigitX'),undefined); assert.equal(cycleWeaponId('bad',1),undefined); assert.equal(cycleWeaponId('rifle',-1),WEAPON_IDS.at(-1)); assert.equal(cycleWeaponId('rifle',0),undefined);
 assert.deepEqual(nearbyWeaponIds('rifle',3),[WEAPON_IDS.at(-1),'rifle','smg']); assert.deepEqual(nearbyWeaponIds('bad'),[]);
 assert.equal((weaponChoices().match(/data-weapon-choice=/g)||[]).length,31);
 for (const id of added) assert.ok(getFirearmAppearance(id),id);
 assert.equal(getFirearmAppearance('revolver').casing,null); assert.equal(WEAPONS.auto_shotgun.pelletCount,7);
});
for (const id of added) test(`${id} fires, reloads and preserves independent inventory`, async () => {
 const sim=await createFpsSimulation(arena); const weapon=WEAPONS[id];
 sim.step({weaponId:id}); advance(sim,.55,{weaponId:id});
 let state=sim.step({weaponId:id,fireHeld:true}); assert.equal(state.rifle.magazine,weapon.magazineSize-1);
 if (!weapon.automatic) { state=advance(sim,weapon.shotInterval+.1,{weaponId:id,fireHeld:true}); assert.equal(state.rifle.magazine,weapon.magazineSize-1); }
 sim.step({weaponId:id,fireHeld:false}); state=sim.step({weaponId:id,reloadPressed:true}); assert.equal(state.rifle.phase,'reloading');
 state=advance(sim,weapon.reloadSeconds+.1,{weaponId:id}); assert.equal(state.rifle.magazine,weapon.magazineSize); assert.equal(state.rifle.reserve,weapon.reserve-1);
 sim.step({weaponId:'rifle'}); state=advance(sim,.55,{weaponId:'rifle'}); assert.equal(state.rifle.magazine,WEAPONS.rifle.magazineSize);
 sim.step({weaponId:id}); state=advance(sim,.55,{weaponId:id}); assert.equal(state.rifle.reserve,weapon.reserve-1); sim.dispose();
});

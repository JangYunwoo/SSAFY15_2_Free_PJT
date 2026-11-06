import test from 'node:test';
import assert from 'node:assert/strict';
import { practiceWeapons, cyclePracticeWeapon, equipPracticeWeapon } from '../src/game/fps/practice-weapons.js';
import { BATTLE_WEAPON_IDS, WEAPON_IDS } from '../src/game/fps/weapons.js';
import { weaponChoices } from '../src/game/fps/interface.js';
import { createFpsSimulation } from '../src/game/fps/core.js';

test('battle practice lists and cycles only eligible weapons while standalone retains all weapons',()=>{
  const battle=practiceWeapons(new URLSearchParams('entry=battle&weapon=bow'));
  assert.equal(battle.initial,'bow');assert.deepEqual(battle.allowed,BATTLE_WEAPON_IDS);
  assert.equal(practiceWeapons(new URLSearchParams('entry=battle&weapon=laser_pistol')).initial,'rifle');
  assert.equal(practiceWeapons(new URLSearchParams('weapon=laser_pistol')).initial,'laser_pistol');
  assert.deepEqual(practiceWeapons(new URLSearchParams()).allowed,WEAPON_IDS);
  assert.equal(cyclePracticeWeapon(battle.allowed,battle.allowed.at(-1),1),battle.allowed[0]);
  assert.equal(cyclePracticeWeapon(battle.allowed,battle.allowed[0],-1),battle.allowed.at(-1));
  assert.equal(cyclePracticeWeapon(battle.allowed,'laser_pistol',1),undefined);
  const markup=weaponChoices(battle.allowed);
  for(const id of BATTLE_WEAPON_IDS)assert.match(markup,new RegExp(`data-weapon-choice="${id}"`));
  assert.doesNotMatch(markup,/data-weapon-choice="laser_/);
});

test('the selected weapon is equipped immediately and again after reset',async()=>{
  const simulation=await createFpsSimulation();
  try { for(const id of ['bat','flamethrower','bow','lob_bomb']) { equipPracticeWeapon(simulation,id);assert.equal(simulation.snapshot().rifle.weaponId,id);simulation.reset();equipPracticeWeapon(simulation,id);assert.equal(simulation.snapshot().rifle.weaponId,id); } }
  finally { simulation.dispose(); }
});

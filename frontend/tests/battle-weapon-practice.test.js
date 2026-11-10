import test from 'node:test';
import assert from 'node:assert/strict';
import { practiceWeapons, cyclePracticeWeapon, equipPracticeWeapon,practiceLoadout,assignPracticeWeapon,togglePracticeWeapon,cyclePracticeSlot } from '../src/game/fps/practice-weapons.js';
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

test('practice loadouts preserve empty gun slots and reject weapons in the wrong slot',()=>{
  assert.deepEqual(practiceLoadout(),['rifle',null,null]);
  assert.deepEqual(practiceLoadout(undefined,'bat'),[null,null,'bat']);
  assert.deepEqual(practiceLoadout([null,'bow','bat']),[null,'bow','bat']);
  assert.deepEqual(practiceLoadout(['bat','laser_pistol','rifle']),[null,null,null]);
  let slots=assignPracticeWeapon(practiceLoadout(),1,'flamethrower');
  slots=assignPracticeWeapon(slots,2,'bat');
  assert.deepEqual(slots,['rifle','flamethrower','bat']);
  assert.equal(assignPracticeWeapon(slots,0,'bat'),slots);
  assert.equal(assignPracticeWeapon(slots,2,'rifle'),slots);
  assert.equal(assignPracticeWeapon(slots,3,'bow'),slots);
  assert.deepEqual(assignPracticeWeapon(slots,0,null),[null,'flamethrower','bat']);
  assert.deepEqual(slots,['rifle','flamethrower','bat']);
});

test('catalog slots clear occupied weapons before equipping and keep their slot roles',()=>{
  const original=['rifle','bow','bat'];
  const empty=togglePracticeWeapon(original,0,'bat');
  assert.deepEqual(empty,[null,'bow','bat']);
  assert.deepEqual(original,['rifle','bow','bat']);
  assert.equal(togglePracticeWeapon(empty,0,'bat'),empty);
  assert.deepEqual(togglePracticeWeapon(empty,0,'flamethrower'),['flamethrower','bow','bat']);
  assert.deepEqual(togglePracticeWeapon(original,2,'rifle'),['rifle','bow',null]);
  const unarmed=[null,null,null];
  assert.equal(togglePracticeWeapon(unarmed,2,'rifle'),unarmed);
  assert.deepEqual(togglePracticeWeapon(unarmed,2,'bat'),[null,null,'bat']);
  for(const slot of [-1,3,1.5])assert.equal(togglePracticeWeapon(original,slot,'rifle'),original);
});

test('practice scroll visits all four slots including empty slots and the barrier',()=>{
  let slot=0;const forward=[],backward=[];
  for(let i=0;i<4;i++){slot=cyclePracticeSlot(slot,1);forward.push(slot);}
  for(let i=0;i<4;i++){slot=cyclePracticeSlot(slot,-1);backward.push(slot);}
  assert.deepEqual(forward,[1,2,3,0]);assert.deepEqual(backward,[3,2,1,0]);
  for(const invalid of [0,NaN,Infinity])assert.equal(cyclePracticeSlot(2,invalid),2);
  assert.equal(cyclePracticeSlot(-1,1),-1);
});

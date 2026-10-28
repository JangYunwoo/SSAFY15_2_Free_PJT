import test from 'node:test';
import assert from 'node:assert/strict';
import { rewardWeights, rollRewards, applyReward, rewardLabel } from '../src/game/minigames/survivalRewards.js';
import { SurvivalModel } from '../src/game/minigames/survivalModel.js';

test('reward rarity chances increase at levels 5 and 10', () => {
  assert.deepEqual(rewardWeights(2), [80, 20, 0]); assert.deepEqual(rewardWeights(4), [80, 20, 0]);
  assert.deepEqual(rewardWeights(5), [55, 40, 5]); assert.deepEqual(rewardWeights(9), [55, 40, 5]); assert.deepEqual(rewardWeights(10), [30, 50, 20]);
  for (const [level, roll, expected] of [[2,.79,'common'],[2,.8,'rare'],[2,.99,'rare'],[6,.54,'common'],[6,.55,'rare'],[6,.95,'legendary'],[11,.3,'rare'],[11,.8,'legendary']]) {
    let n = 0; const cards = rollRewards(new SurvivalModel(), level, () => n++ % 2 === 0 ? 0 : roll);
    assert.ok(cards.every((c) => c.rarity === expected));
  }
});
test('offers contain distinct kinds and every fifth level guarantees at least rare', () => {
  const p = new SurvivalModel();
  for (const level of [5,10,15,20]) {
    const cards = rollRewards(p, level, () => 0); assert.equal(cards.length, 3); assert.equal(new Set(cards.map((c) => c.kind)).size, 3);
    assert.ok(cards.some((c) => c.rarity === 'rare')); assert.ok(cards.every((c) => c.level === level));
  }
  p.crit=p.range=p.dash=p.sustain=5; p.burstCount=p.pellets=5; p.fireRate=2.5; p.speed=1.7; p.maxHp=p.hp=10;
  assert.deepEqual(rollRewards(p, 10, () => 0).map((c) => c.kind), ['power']);
});
test('higher tiers apply stronger effects and respect all stat caps', () => {
  for (const [rarity, expected] of [['common',1.22],['rare',1.32],['legendary',1.45]]) {
    const p = new SurvivalModel(); applyReward(p, {kind:'power',rarity}); assert.equal(p.damage, expected);
  }
  const p = new SurvivalModel(); p.burstCount=p.pellets=4; p.fireRate=2.4; p.speed=1.65; p.maxHp=9; p.hp=1;
  for (const kind of ['burst','pellets','haste','speed','heal']) applyReward(p, {kind,rarity:'legendary'});
  assert.equal(p.burstCount,5); assert.equal(p.pellets,5); assert.equal(p.fireRate,2.5); assert.equal(p.speed,1.7); assert.equal(p.maxHp,10); assert.equal(p.hp,6);
  assert.ok(rewardLabel({kind:'burst',rarity:'rare'},p).includes('+8%'));
});
test('solo offers stay fixed, reject unissued IDs and are consumed exactly once', () => {
  const p = new SurvivalModel({spawning:false,random:()=>0}); p.kills=6; p.tick(.05);
  const offers = p.upgradeChoices(); assert.equal(p.upgradeChoices(),offers); assert.equal(p.upgrade('power'),false); assert.equal(p.upgrade('forged-legendary'),false);
  assert.equal(p.upgrade(offers[0].id),true); assert.equal(p.damage,1.22); assert.equal(p.upgrade(offers[0].id),false);
  assert.deepEqual(p.upgradeChoices(),[]);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { survivalExperience, createEnemyHealthResources, createEnemyHealthBar, updateEnemyHealthBar } from '../src/game/minigames/survivalHud.js';

test('co-op XP bar uses personal experience, including equal shares without the last hit', () => {
  assert.deepEqual(survivalExperience({ level: 1, xp: 6, needXp: 72, kills: 0 }), { level: 1, current: 6, required: 72, ratio: 1 / 12 });
  assert.deepEqual(survivalExperience({ level: 2, xp: 96, needXp: 168 }), { level: 2, current: 24, required: 96, ratio: .25 });
});
test('level-up starts a new XP segment in both solo and co-op', () => {
  for (const model of [{ level: 2, xp: 72, needXp: 168 }, { level: 2, kills: 6, nextLevelKills: 14 }]) {
    assert.deepEqual(survivalExperience(model), { level: 2, current: 0, required: 96, ratio: 0 });
  }
  assert.equal(survivalExperience({ level: 3, xp: 228, needXp: 288 }).ratio, .5);
  assert.equal(survivalExperience({ level: 1, kills: 3, nextLevelKills: 6 }).ratio, .5);
  assert.equal(survivalExperience({ level: 1, xp: 1000, needXp: 72 }).ratio, 1);
});
test('enemy health bar shrinks from the right and changes colour at health thresholds', () => {
  const resources = createEnemyHealthResources(), bar = createEnemyHealthBar(resources), fill = bar.userData.fill;
  try {
    updateEnemyHealthBar(bar, 10, 10); assert.equal(fill.scale.x, .86); assert.equal(fill.material, resources.materials.healthy);
    updateEnemyHealthBar(bar, 5, 10); assert.equal(fill.scale.x, .43); assert.equal(fill.material, resources.materials.wounded);
    assert.equal(fill.position.x - fill.scale.x / 2, -.43);
    updateEnemyHealthBar(bar, 2, 10); assert.equal(fill.material, resources.materials.critical);
    updateEnemyHealthBar(bar, 0, 10); assert.equal(bar.visible, false);
    updateEnemyHealthBar(bar, 12, 10); assert.equal(bar.visible, true); assert.equal(fill.scale.x, .86);
  } finally { resources.dispose(); }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { rearEnemyThreats } from '../src/game/minigames/survivalView.js';
const player = { x: 0, z: 0 };
const enemy = (x, z, hp = 1) => ({ x, z, hp });
test('rear proximity uses five-unit radius, living enemies and camera-relative rear directions', () => {
  assert.equal(rearEnemyThreats([enemy(0, 5)], player, 0).length, 1);
  assert.equal(rearEnemyThreats([enemy(0, 5.01), enemy(0, -2), enemy(0, 2, 0), enemy(4, 0)], player, 0).length, 0);
  assert.deepEqual(rearEnemyThreats([enemy(-3, 3), enemy(0, 4), enemy(3, 3)], player, 0).map(w => w.label), ['왼쪽 뒤', '뒤쪽', '오른쪽 뒤']);
  assert.equal(rearEnemyThreats([enemy(0, 3)], player, Math.PI).length, 0);
  assert.equal(rearEnemyThreats([enemy(0, -3)], player, Math.PI)[0].label, '뒤쪽');
  assert.equal(rearEnemyThreats([enemy(0, 4), enemy(0, 2)], player, 0)[0].distanceSq, 4);
  assert.equal(rearEnemyThreats([enemy(0, 4)], { x: 0, z: 10 }, 0).length, 0);
});

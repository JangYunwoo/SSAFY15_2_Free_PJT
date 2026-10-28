import test from 'node:test';
import assert from 'node:assert/strict';
import { survivalArenaLayout } from '../src/game/minigames/survivalArenaLayout.js';
import { COVER, ARENA_HALF } from '../src/game/minigames/survivalModel.js';

test('solo retains 26-unit arena; co-op uses 44-unit arena with eight covers', () => {
  const solo=survivalArenaLayout(),coop=survivalArenaLayout(true);
  assert.equal(solo.half,ARENA_HALF);assert.equal(solo.scale,1);assert.equal(solo.covers,COVER);
  assert.equal(coop.half,22);assert.equal(coop.covers.length,8);assert.ok(coop.scale**2>2.8);
  for(const c of coop.covers){assert.ok(Math.abs(c.x)+c.r<coop.half);assert.ok(Math.abs(c.z)+c.r<coop.half);assert.equal(c.r,1.05);}
  assert.ok(coop.covers.some(c=>Math.abs(c.x)>13));
});

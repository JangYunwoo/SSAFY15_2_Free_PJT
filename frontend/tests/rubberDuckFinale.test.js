import assert from 'node:assert/strict';
import test from 'node:test';
import { LANDMARKS, SEOKCHON_LAKES, seokchonLakeD } from '../src/game/seoulMap.js';
import { RUBBER_DUCK_SPOT, insideRubberDuckSpot } from '../src/game/rubberDuckSpot.js';

// Value: protects=#16 the final duck view completes by stepping into a visible ground circle in front of the duck; fails_when=spot moves into water/behind the duck or E-dialog becomes the trigger again; why_new=1101 #16 replaces the dialog trigger; seam=rubberDuckSpot.js + engine wiring; no_claim=server position validation
test('the Rubber Duck viewing spot sits on the south lakeside walkway in front of the duck', () => {
  const site = LANDMARKS.find((l) => l.id === 'seokchon');
  const lake = SEOKCHON_LAKES[1];
  const lx = RUBBER_DUCK_SPOT.x - site.x, lz = RUBBER_DUCK_SPOT.z - site.z;
  const d = seokchonLakeD(lake, lx, lz);
  assert.ok(d > 1 && d < 1.12, `spot must be on the walkway ring, got ${d}`); // 물이 아닌 둘레 산책로
  assert.ok(lz > lake.z + lake.rz * 0.8, 'spot is on the south shore (in front of the duck)');
  assert.ok(Math.abs(lx - lake.x) < 1.5, 'spot faces the duck');
  assert.ok(RUBBER_DUCK_SPOT.r >= 1.5, 'big ground circle');
  assert.equal(insideRubberDuckSpot(RUBBER_DUCK_SPOT.x + 1, RUBBER_DUCK_SPOT.z), true);
  assert.equal(insideRubberDuckSpot(RUBBER_DUCK_SPOT.x + RUBBER_DUCK_SPOT.r + 0.1, RUBBER_DUCK_SPOT.z), false);
});

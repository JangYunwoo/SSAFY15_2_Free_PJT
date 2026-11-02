import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { WALKING_CHALLENGE_ROUTE } from '../src/game/walkingChallenge.js';
import { SeoulMap, T, LANDMARKS } from '../src/game/seoulMap.js';
import { GRADE_SPEED, WALK_SPEED, carSpeedLimit, gradeSpeed } from '../src/game/movementSpeed.js';
import { COFFEE_SPEED } from '../src/game/coffeeBuff.js';
import { DEFAULT_TEMPLATE } from '../src/game/car.js';
import { GRADES } from '../src/game/vehicleModels.js';
import { tierSpeed } from '../src/vehicle/ownership.js';
import { TRAVEL_SCALE } from '../src/game/movementSpeed.js';

const java = readFileSync(new URL('../../backend/src/main/java/com/ssafy/seoulisland/story/StoryProgressionService.java', import.meta.url), 'utf8');

// Value: protects=1101 #11 the seven-spot route matches the server, runs clockwise and every check-in point is open ground; fails_when=a spot drifts from the server table, sits in water or inside a landmark, or the order stops being clockwise; why_new=route replaced; seam=pure data; no_claim=3D colliders
test('the seven-spot walking race matches the server, runs clockwise and ends at the dealer on open ground', () => {
  const map = new SeoulMap();
  for (const c of WALKING_CHALLENGE_ROUTE) {
    assert.ok(java.includes(`new WalkingCheckpoint("${c.code}", ${c.x}, ${c.z}, ${c.r}, `), `${c.code} matches the server`);
    assert.notEqual(map.tileAt(c.x, c.z), T.WATER, `${c.code} not in water`);
    assert.ok(!LANDMARKS.some((L) => Math.abs(c.x - L.x) < L.hw && Math.abs(c.z - L.z) < L.hd), `${c.code} not inside a landmark`);
  }
  assert.equal(WALKING_CHALLENGE_ROUTE.length, 8);
  assert.equal(WALKING_CHALLENGE_ROUTE.at(-1).code, 'COMPLETE_WALKING_CHALLENGE');
  // 시계방향 (위에서 보면 · z 는 남쪽이 +): 섬 가운데 둘레 각도가 한쪽으로만 돈다
  const spots = WALKING_CHALLENGE_ROUTE.slice(0, 7), cx = 30, cz = -10;
  const angle = ({ x, z }) => Math.atan2(z - cz, x - cx);
  for (let i = 1; i < spots.length; i++) {
    let d = angle(spots[i]) - angle(spots[i - 1]);
    d = Math.atan2(Math.sin(d), Math.cos(d));
    assert.ok(d > 0, `${spots[i - 1].code} → ${spots[i].code} turns clockwise`);
  }
});

test('grade speeds: a basic car beats walking but not coffee, and each grade is faster up to F1', () => {
  const basic = carSpeedLimit(DEFAULT_TEMPLATE.physics, { grade: 'COMMON' }) * TRAVEL_SCALE;
  assert.ok(basic > WALK_SPEED, 'faster than walking');
  assert.ok(basic < WALK_SPEED * COFFEE_SPEED, 'slower than the coffee buff');
  assert.ok(GRADE_SPEED.COMMON < GRADE_SPEED.PREMIUM && GRADE_SPEED.PREMIUM < GRADE_SPEED.RARE && GRADE_SPEED.RARE < GRADE_SPEED.ELITE);
  assert.equal(gradeSpeed(undefined), 1);
  for (const [code, g] of Object.entries(GRADES)) {
    assert.equal(g.speed, Math.round(GRADE_SPEED[code] * 100), `${code} card speed matches the driving speed`);
    assert.equal(tierSpeed(code), g.speed);
  }
});

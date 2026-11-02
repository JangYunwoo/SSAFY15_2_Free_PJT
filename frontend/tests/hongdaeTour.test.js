import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BORI_STATION, HONGDAE, HONGDAE_SPOTS, inHongdae, insideHongdaeSpot, nearestStation, nextHongdaeSpot } from '../src/game/hongdaeTour.js';
import { SeoulMap, T } from '../src/game/seoulMap.js';

const java = readFileSync(new URL('../../backend/src/main/java/com/ssafy/seoulisland/story/StoryProgressionService.java', import.meta.url), 'utf8');

// Value: protects=1101 #5 #6 the client spots match the server checkpoints and stand on walkable grass; fails_when=a spot drifts from the server or lands inside a shop; why_new=walk to Hongdae + explore; seam=pure module; no_claim=3D colliders
test('Hongdae spots and Bori station are the same as the server, and each spot is open ground outside the shops', () => {
  for (const spot of HONGDAE_SPOTS) {
    assert.ok(java.includes(`new WalkingCheckpoint("${spot.code}", ${spot.x}, ${spot.z}, `), `${spot.code} matches the server`);
    assert.ok(spot.radius < 3.4, 'client circle is smaller than the server radius');
    assert.ok(inHongdae(spot.x, spot.z), `${spot.code} is inside Hongdae`);
  }
  assert.ok(java.includes(`HONGDAE_X = ${HONGDAE.x}, HONGDAE_Z = ${HONGDAE.z}, HONGDAE_RADIUS = 14`));
  assert.ok(HONGDAE.radius < 14);
  assert.ok(java.includes(`BORI_STATION = "${BORI_STATION}"`));
  const map = new SeoulMap();
  for (const spot of HONGDAE_SPOTS) assert.equal(map.tileAt(spot.x, spot.z), T.GRASS, `${spot.code} on grass`);
});

test('explore guides to the nearest spot not yet visited and finishes after all three', () => {
  const from = { x: -32, z: 16 };
  assert.equal(nextHongdaeSpot([], from).code, 'HONGDAE_SPOT_CLAW');
  assert.equal(nextHongdaeSpot([{ stepCode: 'HONGDAE_SPOT_CLAW' }], from).code, 'HONGDAE_SPOT_PARK');
  assert.equal(nextHongdaeSpot(HONGDAE_SPOTS.map((s) => s.code), from), null);
  const park = HONGDAE_SPOTS[0];
  assert.equal(insideHongdaeSpot(park, park.x + park.radius - 0.01, park.z), true);
  assert.equal(insideHongdaeSpot(park, park.x + park.radius + 0.01, park.z), false);
  assert.equal(inHongdae(1, -10), false, 'Gwanghwamun is not Hongdae');
});

test('the subway guide starts at the nearest station', () => {
  const stations = [{ id: 'cityhall', exit: [3, 7.8] }, { id: 'hongdae', exit: [-39.5, 4.3] }, { id: 'wangsimni', exit: [40, -20] }];
  assert.equal(nearestStation(stations, { x: -30, z: 10 }).id, 'hongdae');
  assert.equal(nearestStation(stations, { x: 50, z: -25 }).id, 'wangsimni');
  assert.equal(nearestStation([], { x: 0, z: 0 }), null);
});

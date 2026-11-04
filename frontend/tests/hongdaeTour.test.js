import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BORI_STATION, HONGDAE, inHongdae, nearestStation, shouldAutoGuideHongdae } from '../src/game/hongdaeTour.js';

const java = readFileSync(new URL('../../backend/src/main/java/com/ssafy/seoulisland/story/StoryProgressionService.java', import.meta.url), 'utf8');

// Value: protects=1101 #5 #6 the client Hongdae area and Bori station match the server; fails_when=the arrival radius or station drifts from the server; why_new=walk to Hongdae (explore step removed 2026-11-04); seam=pure module; no_claim=3D colliders
test('Hongdae area and Bori station are the same as the server', () => {
  assert.ok(java.includes(`HONGDAE_X = ${HONGDAE.x}, HONGDAE_Z = ${HONGDAE.z}, HONGDAE_RADIUS = 14`));
  assert.ok(HONGDAE.radius < 14);
  assert.ok(java.includes(`BORI_STATION = "${BORI_STATION}"`));
  assert.ok(!java.includes('HONGDAE_SPOTS'), 'the three-spot explore step is gone');
  assert.equal(inHongdae(-38, 16), true);
  assert.equal(inHongdae(1, -10), false, 'Gwanghwamun is not Hongdae');
});

test('the subway guide starts at the nearest station', () => {
  const stations = [{ id: 'cityhall', exit: [3, 7.8] }, { id: 'hongdae', exit: [-39.5, 4.3] }, { id: 'wangsimni', exit: [40, -20] }];
  assert.equal(nearestStation(stations, { x: -30, z: 10 }).id, 'hongdae');
  assert.equal(nearestStation(stations, { x: 50, z: -25 }).id, 'wangsimni');
  assert.equal(nearestStation([], { x: 0, z: 0 }), null);
});

test('걸어서 홍대: 다른 안내 · 지도 · 대화가 없으면 길 안내를 저절로 다시 켜고, 직접 끄면 켜지 않는다 (QA story1.hongdae-walk)', () => {
  const base = { step: 'WALK_TO_HONGDAE', inside: false, declined: false, guiding: false, busy: false };
  assert.equal(shouldAutoGuideHongdae(base), true);
  assert.equal(shouldAutoGuideHongdae({ ...base, guiding: true }), false, '이미 안내 중이면 덮어쓰지 않음');
  assert.equal(shouldAutoGuideHongdae({ ...base, busy: true }), false, '지도 · 대화 · 탈것 중');
  assert.equal(shouldAutoGuideHongdae({ ...base, declined: true }), false, '「안내 종료」를 직접 누름');
  assert.equal(shouldAutoGuideHongdae({ ...base, inside: true }), false, '이미 홍대 거리');
  assert.equal(shouldAutoGuideHongdae({ ...base, step: 'TALK_TO_LOCAL' }), false);
});

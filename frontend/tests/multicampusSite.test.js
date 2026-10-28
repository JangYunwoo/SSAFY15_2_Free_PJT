import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SeoulMap } from '../src/game/seoulMap.js';
import { downtownLots } from '../src/game/gangnamCity.js';
import { MULTICAMPUS_SITE, overlapsMulticampusLot } from '../src/game/multicampusSite.js';
import { pickStandSpot, seatAway } from '../src/game/seatStand.js';
import {
  MULTICAMPUS_CHAIR, MULTICAMPUS_DESK, MULTICAMPUS_DESK_X, MULTICAMPUS_STUDY_SEAT, MULTICAMPUS_STUDY_SPOTS,
} from '../src/game/multicampusLayout.js';

test('multicampus reserves its footprint from generated downtown buildings', () => {
  const lots = downtownLots(new SeoulMap());
  assert.equal(lots.some((lot) => overlapsMulticampusLot(lot)), false);
});

test('multicampus keeps the entrance outside the building footprint', () => {
  assert.ok(MULTICAMPUS_SITE.entranceX > MULTICAMPUS_SITE.x + MULTICAMPUS_SITE.width / 2);
  assert.ok(Math.abs(MULTICAMPUS_SITE.entranceZ - MULTICAMPUS_SITE.z) < MULTICAMPUS_SITE.depth / 2);
});

test('multicampus building and entrance stay clear of the railway', () => {
  const map = new SeoulMap();
  const distance = (x, z) => Math.min(...map.transport.railSamples.map((sample) => Math.hypot(sample.x - x, sample.z - z)));
  const cornerRadius = Math.hypot(MULTICAMPUS_SITE.width / 2, MULTICAMPUS_SITE.depth / 2);
  assert.ok(distance(MULTICAMPUS_SITE.x, MULTICAMPUS_SITE.z) - cornerRadius > 1.5);
  assert.ok(distance(MULTICAMPUS_SITE.entranceX, MULTICAMPUS_SITE.entranceZ) > 3);
});

test('every classroom desk has a usable seat with a clear stand-up spot', () => {
  assert.deepEqual(MULTICAMPUS_DESK_X, [-2.7, 0, 2.7]);
  assert.deepEqual(MULTICAMPUS_STUDY_SPOTS.map((spot) => spot.x), MULTICAMPUS_DESK_X);
  assert.ok(MULTICAMPUS_STUDY_SPOTS.every((spot) => spot.kind === 'study' && spot.seat.x === spot.x));
  assert.ok(MULTICAMPUS_STUDY_SEAT.standZ - MULTICAMPUS_STUDY_SEAT.z > 0.9);
});

test('every chair sits centered in front of its desk, facing the monitor', () => {
  assert.equal(MULTICAMPUS_STUDY_SEAT.yaw, Math.PI); // -z = 모니터 쪽
  assert.equal(MULTICAMPUS_STUDY_SEAT.z, MULTICAMPUS_CHAIR.z);
  const deskFront = MULTICAMPUS_DESK.z + MULTICAMPUS_DESK.depth / 2;
  assert.ok(MULTICAMPUS_CHAIR.z > deskFront && MULTICAMPUS_CHAIR.z - deskFront < 0.5);
  for (const spot of MULTICAMPUS_STUDY_SPOTS) assert.equal(spot.seat.x, spot.x);
});

test('standing up without a saved spot steps away from the desk, never into it', () => {
  for (const { seat } of MULTICAMPUS_STUDY_SPOTS) {
    const at = [seat.x, seat.z];
    const [x, z] = pickStandSpot({ seat: at, away: seatAway(at, seat.yaw, [seat.x, MULTICAMPUS_DESK.z]) }, () => true);
    assert.equal(x, seat.x);
    assert.ok(z > seat.z + 0.5); // 책상 반대쪽 (+z)
    assert.ok(z > MULTICAMPUS_DESK.z + MULTICAMPUS_DESK.depth / 2 + 0.3); // 책상 충돌 여유 밖
  }
});

test('chair and desk fit the indoor avatar: seat near hip height, desk above the knees', () => {
  assert.ok(MULTICAMPUS_CHAIR.seatTop > 0.3 && MULTICAMPUS_CHAIR.seatTop < 0.4); // 서 있을 때 엉덩이 0.35m
  assert.ok(MULTICAMPUS_CHAIR.seatTop + MULTICAMPUS_CHAIR.backHeight <= 0.8); // 등받이는 목 아래
  assert.ok(MULTICAMPUS_DESK.top > MULTICAMPUS_CHAIR.seatTop + 0.2);
});

test('multicampus interior binds the fixed shop kind before construction', () => {
  const source = readFileSync(new URL('../src/game/multicampusInterior.js', import.meta.url), 'utf8');
  assert.match(source, /super\(['"]multicampus['"], options\)/);
});

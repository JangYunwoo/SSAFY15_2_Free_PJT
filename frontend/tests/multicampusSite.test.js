import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SeoulMap } from '../src/game/seoulMap.js';
import { downtownLots } from '../src/game/gangnamCity.js';
import { MULTICAMPUS_SITE, overlapsMulticampusLot } from '../src/game/multicampusSite.js';
import {
  MULTICAMPUS_CHAIR, MULTICAMPUS_DESK_X, MULTICAMPUS_STUDY_SEAT, MULTICAMPUS_STUDY_SPOTS,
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
  assert.equal(MULTICAMPUS_STUDY_SEAT.y, -0.42);
  assert.ok(MULTICAMPUS_STUDY_SEAT.standZ - MULTICAMPUS_STUDY_SEAT.z > 0.9);
});

test('chair back stays below the neck instead of enclosing the avatar', () => {
  const seatTop = MULTICAMPUS_CHAIR.seatY + MULTICAMPUS_CHAIR.seatHeight / 2;
  const backTop = MULTICAMPUS_CHAIR.backY + MULTICAMPUS_CHAIR.backHeight / 2;
  assert.equal(seatTop, 0.5);
  assert.ok(backTop <= 1);
});

test('multicampus interior binds the fixed shop kind before construction', () => {
  const source = readFileSync(new URL('../src/game/multicampusInterior.js', import.meta.url), 'utf8');
  assert.match(source, /super\(['"]multicampus['"], options\)/);
});

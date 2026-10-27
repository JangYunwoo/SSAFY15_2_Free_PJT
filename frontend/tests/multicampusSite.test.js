import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SeoulMap } from '../src/game/seoulMap.js';
import { downtownLots } from '../src/game/gangnamCity.js';
import { MULTICAMPUS_SITE, overlapsMulticampusLot } from '../src/game/multicampusSite.js';

test('multicampus reserves its footprint from generated downtown buildings', () => {
  const lots = downtownLots(new SeoulMap());
  assert.equal(lots.some((lot) => overlapsMulticampusLot(lot)), false);
});

test('multicampus keeps the entrance outside the building footprint', () => {
  assert.ok(MULTICAMPUS_SITE.entranceX > MULTICAMPUS_SITE.x + MULTICAMPUS_SITE.width / 2);
  assert.ok(Math.abs(MULTICAMPUS_SITE.entranceZ - MULTICAMPUS_SITE.z) < MULTICAMPUS_SITE.depth / 2);
});

test('multicampus interior binds the fixed shop kind before construction', () => {
  const source = readFileSync(new URL('../src/game/multicampusInterior.js', import.meta.url), 'utf8');
  assert.match(source, /super\(['"]multicampus['"], options\)/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { GANGNAM_KIMSSAFY, gangnamStationDestination } from '../src/game/mainStoryLocation.js';

test('Kimssafy waits at the transformed Gangnam Station position', () => {
  assert.deepEqual(GANGNAM_KIMSSAFY, { x: 41.7, z: 100.5, name: '강남의 김싸피' });
});

// Regression: ISSUE-001 — the first story guide button must target Gangnam Station on the map
// Found by /qa on 2026-10-28
// Report: .gstack/qa-reports/run-20261028T000000Z/qa-report-main-story-guide-2026-10-28.md
test('main story guide resolves the map Gangnam Station and rejects a missing station', () => {
  const places = [
    { id: '명소:강남역 광장', cat: '명소', name: '강남역 광장', x: 10, z: 20 },
    { id: '지하철:강남역', cat: '지하철', name: '강남역', x: 31, z: 49 },
  ];

  assert.deepEqual(gangnamStationDestination(places), places[1]);
  assert.equal(gangnamStationDestination([]), null);
});

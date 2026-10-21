import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

const SRC = JSON.parse(readFileSync(new URL('../../shared/seoul-roads.src.json', import.meta.url), 'utf8'));

test('real road source carries OpenStreetMap attribution and ODbL license', () => {
  assert.match(SRC.source, /OpenStreetMap/);
  assert.match(SRC.license, /ODbL/);
  assert.match(SRC.extractDate, /^\d{4}-\d{2}-\d{2}$/);
});

test('real road source stays within the route budget and is well formed', () => {
  assert.ok(SRC.roads.length >= 20 && SRC.roads.length <= 35, `routes ${SRC.roads.length}`);
  for (const r of SRC.roads) {
    assert.ok(['expressway', 'bridge', 'arterial'].includes(r.grade), r.name);
    assert.ok([2, 4].includes(r.lanes), r.name);
    for (const line of r.lines) for (const [lo, la] of line) assert.ok(lo > 126.7 && lo < 127.3 && la > 37.4 && la < 37.75, r.name);
  }
});

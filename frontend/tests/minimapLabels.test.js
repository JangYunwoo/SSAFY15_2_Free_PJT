import assert from 'node:assert/strict';
import { test } from 'node:test';
import { layoutMinimapLabels } from '../src/game/minimapLabels.js';

const label = (id, left, top, right, bottom, priority = 0) => ({ id, bounds: { left, top, right, bottom }, priority });

test('crowded map labels keep districts and destinations ahead of overlapping places', () => {
  const labels = [label('place', 10, 10, 80, 30), label('district', 15, 15, 85, 35, 2), label('destination', 20, 20, 90, 40, 4)];
  assert.deepEqual(layoutMinimapLabels(labels, 200, 100).map((l) => l.id), ['destination']);
});

test('zooming apart overlapping labels makes both visible again', () => {
  const a = label('a', 10, 10, 60, 30), b = label('b', 40, 10, 90, 30);
  assert.equal(layoutMinimapLabels([a, b], 200, 100).length, 1);
  assert.equal(layoutMinimapLabels([a, label('b', 100, 10, 150, 30)], 200, 100).length, 2);
});

test('place names leave the current location marker and badge unobstructed', () => {
  const reserved = [{ left: 50, top: 30, right: 110, bottom: 90 }];
  const labels = [label('under badge', 60, 35, 100, 55, 4), label('clear', 120, 10, 170, 30)];
  assert.deepEqual(layoutMinimapLabels(labels, 200, 100, reserved).map((l) => l.id), ['clear']);
});

test('labels outside the viewport are omitted and input order stays unchanged', () => {
  const labels = [label('clipped', -2, 10, 20, 30), label('low', 20, 40, 50, 60), label('high', 80, 40, 110, 60, 2)];
  assert.deepEqual(layoutMinimapLabels(labels, 200, 100).map((l) => l.id), ['high', 'low']);
  assert.deepEqual(labels.map((l) => l.id), ['clipped', 'low', 'high']);
});

test('a district or resident name lying on a road moves to the nearest clear side', async () => {
  const { nudgeOffRoads } = await import('../src/game/minimapLabels.js');
  const road = (x, y) => y > 95 && y < 105; // 가로 차도 (y 95~105)
  const label = { txt: '동대문구', x: 50, y: 102, bounds: { left: 30, right: 70, top: 88, bottom: 107 } };
  const moved = nudgeOffRoads(label, road);
  assert.ok(moved.bounds.bottom <= 95 || moved.bounds.top >= 105, `moved off the road: ${JSON.stringify(moved.bounds)}`);
  assert.equal(moved.x, 50);
  const clear = { txt: '광진구', x: 50, y: 40, bounds: { left: 30, right: 70, top: 26, bottom: 45 } };
  assert.equal(nudgeOffRoads(clear, road), clear, 'labels off the road stay put');
});

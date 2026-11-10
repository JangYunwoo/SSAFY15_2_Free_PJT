import test from 'node:test';
import assert from 'node:assert/strict';
import { sortFishInventory } from '../src/fishdex/fishInventory.js';

test('fish inventory sorts rarity before Korean name, then longest individual first without changing the source', () => {
  const items = [
    { id: 'ordinary', grade: 'C', name: '가물치', lengthCm: 100 },
    { id: 'bream-short', grade: 'A', name: '참돔', lengthCm: 20 },
    { id: 'shark', grade: 'S+', name: '상어', lengthCm: 200 },
    { id: 'mackerel', grade: 'A', name: '고등어', lengthCm: 15 },
    { id: 'special', grade: 'S', name: '방어', lengthCm: 60 },
    { id: 'bream-long', grade: 'A', name: '참돔', lengthCm: '90' },
    { id: 'premium', grade: 'B', name: '갈치', lengthCm: 80 },
    { id: 'legacy', name: '가물치', lengthCm: 120 },
  ];
  const original = items.map(item => item.id);
  assert.deepEqual(sortFishInventory(items).map(item => item.id),
    ['shark', 'special', 'mackerel', 'bream-long', 'bream-short', 'premium', 'ordinary', 'legacy']);
  assert.deepEqual(items.map(item => item.id), original);
  assert.deepEqual(sortFishInventory(), []);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { interactionProximity } from '../src/game/interactionZone.js';

test('도토리 상호작용은 미니게임 입구 대신 NPC 둘레 어느 방향에서나 뜬다', () => {
  const dotori = { x: 0, z: 0, r: 2, interactionAtHost: true, hostSpot: { x: 3, z: 4 } };
  for (const [dx, dz] of [[1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]]) {
    assert.equal(interactionProximity(dotori, { x: 3 + dx, z: 4 + dz }), 1.5);
  }
  assert.equal(interactionProximity(dotori, { x: 0, z: 0 }), Infinity, '옛 입구만 가까운 자리에서는 뜨지 않음');
  assert.equal(interactionProximity(dotori, { x: 5.1, z: 4 }), Infinity, '멀리서는 뜨지 않음');
});

test('다른 상호작용과 NPC 자리 미확정 상태는 원래 판정 중심을 유지한다', () => {
  const regular = { x: 0, z: 0, r: 2, hostSpot: { x: 3, z: 4 } };
  assert.equal(interactionProximity(regular, { x: 1, z: 0 }), 1);
  assert.equal(interactionProximity(regular, { x: 3, z: 4 }), Infinity);
  assert.equal(interactionProximity({ ...regular, interactionAtHost: true, hostSpot: null }, { x: 1, z: 0 }), 1);
});

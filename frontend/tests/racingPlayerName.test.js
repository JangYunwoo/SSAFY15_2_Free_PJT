import test from 'node:test';
import assert from 'node:assert/strict';
import { playerLabel } from '../src/racing/core/playerName.ts';

test('순위표 내 이름: 섬 닉네임 (YOU 대신) · 비었으면 나', () => {
  assert.equal(playerLabel('바퀴왕'), '바퀴왕');
  assert.equal(playerLabel('  차주  '), '차주');
  assert.equal(playerLabel(''), '나');
  assert.equal(playerLabel(null), '나');
  assert.equal(playerLabel(undefined), '나');
});

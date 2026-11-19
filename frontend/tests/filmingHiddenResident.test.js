import assert from 'node:assert/strict';
import test from 'node:test';
import { FILMING_HIDDEN_NPC_CODES, isFilmingHiddenResident } from '../src/game/filmingHiddenResident.js';

test('촬영 브랜치에서는 민서연 주민과 민서현 NPC를 화면에서 제외한다', () => {
  assert.equal(isFilmingHiddenResident('민서연', true), true);
  assert.equal(FILMING_HIDDEN_NPC_CODES.has('seohyun'), true);
});

test('촬영 기능이 꺼졌거나 다른 주민이면 그대로 보인다', () => {
  assert.equal(isFilmingHiddenResident('민서연', false), false);
  assert.equal(isFilmingHiddenResident('김싸피', true), false);
  assert.equal(FILMING_HIDDEN_NPC_CODES.has('rangi'), false);
});

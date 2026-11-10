import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { playerPageNumbers } from '../admin/playerPagination.js';

test('회원 목록 페이지 번호는 현재 페이지 주변 최대 5개를 보여 준다', () => {
  assert.deepEqual(playerPageNumbers(1, 0), []);
  assert.deepEqual(playerPageNumbers(1, 3), [1, 2, 3]);
  assert.deepEqual(playerPageNumbers(1, 10), [1, 2, 3, 4, 5]);
  assert.deepEqual(playerPageNumbers(5, 10), [3, 4, 5, 6, 7]);
  assert.deepEqual(playerPageNumbers(10, 10), [6, 7, 8, 9, 10]);
});

test('회원 목록은 더 보기를 누적하지 않고 페이지 단위로 교체한다', () => {
  const source = readFileSync(new URL('../admin/Players.jsx', import.meta.url), 'utf8');
  assert.match(source, /setList\(r\.players\)/);
  assert.match(source, /aria-label="회원 목록 페이지"/);
  assert.match(source, />이전<\/button>/);
  assert.match(source, />다음<\/button>/);
  assert.doesNotMatch(source, />더 보기<\/button>/);
});

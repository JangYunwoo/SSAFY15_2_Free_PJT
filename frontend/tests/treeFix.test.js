import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/game/world.js', import.meta.url), 'utf8');

test('hand fixes for scattered trees: City Hall station ginkgo removed, green tree nudged left', () => {
  const block = /export const TREE_FIX = \[([\s\S]*?)\];/.exec(src)[1];
  assert.match(block, /x: 9\.697, z: 10\.552, remove: true/, '시청역 출구 앞 은행나무 지우기');
  assert.match(block, /x: 4\.219, z: 14\.301, dx: -1\.5/, '왼쪽 초록나무를 −x(화면 왼쪽)로');
  // 고친 나무는 원래 자리 충돌 원을 치우고, 옮긴 나무는 새 자리에 충돌 원을 다시 둔다
  assert.match(src, /TREE_FIX\.find\(/);
  assert.match(src, /for \(const t of moved\) if \(this\.treeList\.includes\(t\)\) this\.addCollider/);
});

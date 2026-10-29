import test from 'node:test';
import assert from 'node:assert/strict';

// 캐릭터 얼굴 캔버스 흉내 (node 에는 DOM 이 없음)
const ctx2d = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {}, width: 1 })), set: (o, k, v) => { o[k] = v; return true; } });
globalThis.document ??= { createElement: () => ({ style: {}, width: 0, height: 0, getContext: () => ctx2d }) };
const { Avatar } = await import('../src/game/character.js');
const { EXAMINER, EXAMINER_DEF, dressExaminer } = await import('../src/game/licenseExaminer.js');
const { onCourse } = await import('../src/game/licenseYard.js');

test('시험관 박문기: 정수리가 벗어진 머리 · 옆 · 뒷머리만 희끗한 띠 · 목걸이 명찰', () => {
  const av = new Avatar(EXAMINER_DEF.look, { height: 1.7 });
  const head = av.joints.head, before = head.children.length;
  dressExaminer(av);
  const shell = head.children.find((m) => m.userData.hairPaint);
  assert.ok(shell && !shell.visible, '짧은 머리 숨김');
  const fringe = head.children[before];
  assert.ok(fringe?.geometry.index.count > 300, '옆 · 뒷머리 띠');
  const p = fringe.geometry.attributes.position, idx = fringe.geometry.index;
  for (let i = 0; i < idx.count; i++) {
    const v = idx.getX(i);
    assert.ok(p.getY(v) < 0.5, '정수리는 비어 있음');
  }
  assert.equal(av.look.top, 'shirt_white');
  assert.equal(EXAMINER_DEF.name, '박문기');
  assert.match(EXAMINER_DEF.sub, /무도 심판.*운전면허 시험관/);
  assert.match(EXAMINER_DEF.lines.at(-1), /시험 볼래요/);
});

test('시험관은 코스 밖 잔디에 섬', () => {
  assert.equal(onCourse(EXAMINER.x, EXAMINER.z), false);
});

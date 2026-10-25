import assert from 'node:assert/strict';
import { test } from 'node:test';
import { arrowHead, checkOf, circleOf, drawAll, drawMark, markWidth, toCanvas } from '../src/game/shotMarkup.js';

// 그린 호출만 기록하는 가짜 2D 컨텍스트
function fakeCtx(w = 200, h = 100) {
  const calls = [];
  const rec = (name) => (...a) => calls.push([name, ...a]);
  return {
    calls, canvas: { width: w, height: h },
    save: rec('save'), restore: rec('restore'), beginPath: rec('beginPath'), stroke: rec('stroke'),
    moveTo: rec('moveTo'), lineTo: rec('lineTo'), ellipse: rec('ellipse'), clearRect: rec('clearRect'), drawImage: rec('drawImage'),
  };
}

test('선 굵기: 긴 변의 0.6%, 최소 3', () => {
  assert.equal(markWidth(1280, 720), 8);
  assert.equal(markWidth(200, 100), 3);
});

test('동그라미: 드래그 상자에 맞는 타원, 너무 작으면 반지름 12', () => {
  assert.deepEqual(circleOf([[10, 20], [110, 80]]), { cx: 60, cy: 50, rx: 50, ry: 30 });
  assert.deepEqual(circleOf([[50, 50], [52, 51]]), { cx: 51, cy: 50.5, rx: 12, ry: 12 });
});

test('체크: 왼쪽 가운데 → 아래 → 오른쪽 위, 그냥 누르면 40px', () => {
  assert.deepEqual(checkOf([[0, 0], [100, 100]]).map((p) => p.map(Math.round)), [[0, 55], [38, 100], [100, 0]]);
  const tap = checkOf([[100, 100], [101, 101]]);
  assert.equal(tap[2][0] - tap[0][0], 40);
});

test('화살표 머리: 끝점 뒤쪽 양옆', () => {
  const [l, r] = arrowHead([[0, 0], [100, 0]], 20);
  assert.ok(l[0] < 100 && r[0] < 100);
  assert.ok(Math.sign(l[1]) === -Math.sign(r[1]));
});

test('표시 그리기: 도구마다 다른 모양 · 원본 이미지 위에', () => {
  const ctx = fakeCtx();
  const img = {};
  drawAll(ctx, img, [
    { tool: 'pen', color: '#f00', width: 3, points: [[0, 0], [5, 5], [9, 2]] },
    { tool: 'circle', color: '#f00', width: 3, points: [[10, 10], [30, 30]] },
    { tool: 'check', color: '#f00', width: 3, points: [[0, 0], [40, 40]] },
    { tool: 'arrow', color: '#f00', width: 3, points: [[0, 0], [50, 0]] },
  ]);
  const names = ctx.calls.map((c) => c[0]);
  assert.equal(names[0], 'clearRect');
  assert.deepEqual(ctx.calls[1], ['drawImage', img, 0, 0, 200, 100]);
  assert.equal(names.filter((n) => n === 'stroke').length, 4);
  assert.equal(names.filter((n) => n === 'ellipse').length, 1);
  // 펜은 점 개수 - 1 번 lineTo
  const pen = fakeCtx(); drawMark(pen, { tool: 'pen', color: '#f00', width: 3, points: [[0, 0], [1, 1], [2, 2]] });
  assert.equal(pen.calls.filter((c) => c[0] === 'lineTo').length, 2);
});

test('포인터 좌표 → 원본 픽셀 (화면에 반으로 줄여 보여 줘도)', () => {
  const rect = { left: 100, top: 50, width: 640, height: 360 };
  assert.deepEqual(toCanvas(rect, { width: 1280, height: 720 }, 420, 230), [640, 360]);
});

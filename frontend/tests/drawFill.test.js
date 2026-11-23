import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { floodFill } from '../src/components/drawFill.js';
import ko from '../src/i18n/locales/ko.js';
import en from '../src/i18n/locales/en.js';

const W = 20, H = 20;
const px = (d, x, y) => Array.from(d.slice((y * W + x) * 4, (y * W + x) * 4 + 4));
function board(draw) {
  const d = new Uint8ClampedArray(W * H * 4).fill(255);   // 흰 바탕
  const set = (x, y, rgb) => { const i = (y * W + x) * 4; d[i] = rgb[0]; d[i + 1] = rgb[1]; d[i + 2] = rgb[2]; d[i + 3] = 255; };
  draw?.(set);
  return d;
}
// 4~15 테두리 검은 네모 (두께 2px · 실제 펜은 가장 가는 것도 4px)
const square = (set, gap = false) => {
  for (let i = 4; i <= 15; i++) for (const t of [0, 1]) {
    set(i, 4 + t, [0, 0, 0]); set(i, 15 - t, [0, 0, 0]); set(4 + t, i, [0, 0, 0]);
    if (!(gap && i >= 8 && i <= 10)) set(15 - t, i, [0, 0, 0]);
  }
};

test('페인트 통: 네모 안을 누르면 안만 채워지고 바깥 · 테두리는 그대로', () => {
  const d = board((set) => square(set));
  assert.equal(floodFill(d, W, H, 9, 9, '#ff6b6b'), true);
  assert.deepEqual(px(d, 9, 9), [255, 107, 107, 255]);
  assert.deepEqual(px(d, 6, 13), [255, 107, 107, 255]);
  assert.deepEqual(px(d, 4, 9), [0, 0, 0, 255], '테두리 선은 남는다');
  assert.deepEqual(px(d, 1, 1), [255, 255, 255, 255], '바깥은 그대로');
  assert.deepEqual(px(d, 18, 9), [255, 255, 255, 255]);
});

test('페인트 통: 선 가장자리의 섞인 색(안티앨리어싱)까지 1px 더 칠해 흰 틈이 안 남는다', () => {
  const d = board((set) => { square(set); for (let i = 6; i <= 13; i++) set(6, i, [140, 140, 140]); });
  floodFill(d, W, H, 9, 9, '#5aa9e6');
  assert.deepEqual(px(d, 6, 9), [90, 169, 230, 255]);
  assert.deepEqual(px(d, 4, 9), [0, 0, 0, 255], '진한 선 안쪽까지는 안 번진다');
});

test('페인트 통: 닫히지 않은 모양이면 바깥까지 번지고 · 같은 색이면 아무것도 안 한다', () => {
  const open = board((set) => square(set, true));
  floodFill(open, W, H, 9, 9, '#6ad28a');
  assert.deepEqual(px(open, 1, 1), [106, 210, 138, 255]);
  const white = board();
  assert.equal(floodFill(white, W, H, 3, 3, '#ffffff'), false);
  assert.equal(floodFill(white, W, H, -1, 3, '#000000'), false, '판 밖');
});

test('그림판: 채우기 버튼 · 채우기도 획 목록에 들어가 되돌리기가 된다', () => {
  const src = readFileSync(new URL('../src/components/DrawCanvas.jsx', import.meta.url), 'utf8');
  assert.match(src, />\{t\('drawFill'\)\}<\/button>/);
  assert.match(src, /\{ fill: true, color, points: \[p\] \}/);
  assert.match(src, /if \(s\.fill\)/, '다시 그릴 때 채우기도 다시 한다');
  assert.equal(ko.drawFill, '🪣 채우기');
  assert.ok(en.drawFill && en.drawFillHelp && ko.drawFillHelp);
});

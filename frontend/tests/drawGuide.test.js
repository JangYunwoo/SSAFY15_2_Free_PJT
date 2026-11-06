import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BACK_LABEL, FRONT_LABEL, GUIDE_TEXT, SMALL_TEXT, guideRect, inkBounds, isTooSmall } from '../src/components/drawGuide.js';
import ko from '../src/i18n/locales/ko.js';

const W = 768, H = 512;
const near = (a, b) => Math.abs(a - b) < 1e-6;

// 흰 바탕 RGBA 판에 [x0,y0]~[x1,y1] 직사각형을 rgb 로 칠한다
function board(rects = []) {
  const data = new Uint8ClampedArray(W * H * 4).fill(255);
  for (const { x0, y0, x1, y1, rgb = [43, 43, 51] } of rects) {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) data.set([...rgb, 255], (y * W + x) * 4);
  }
  return data;
}

test('the guide is a centred landscape box, 80% wide and 55% tall', () => {
  const g = guideRect(W, H);
  assert.ok(near(g.w, W * 0.8) && near(g.h, H * 0.55));
  assert.ok(near(g.x * 2 + g.w, W) && near(g.y * 2 + g.h, H));
  assert.ok(g.w > g.h);
});

test('ink bounds wrap only non-white pixels and ignore faint anti-aliasing', () => {
  assert.equal(inkBounds(board(), W, H), null);
  const data = board([
    { x0: 100, y0: 150, x1: 199, y1: 249 },
    { x0: 600, y0: 300, x1: 610, y1: 320, rgb: [255, 107, 107] },
    { x0: 5, y0: 5, x1: 20, y1: 20, rgb: [250, 250, 250] },   // 거의 흰색 → 잉크 아님
  ]);
  assert.deepEqual(inkBounds(data, W, H), { x: 100, y: 150, w: 511, h: 171 });
});

test('a drawing below 65% of the guide width or 45% of its height is too small', () => {
  const g = guideRect(W, H);
  const minW = Math.ceil(g.w * 0.65), minH = Math.ceil(g.h * 0.45);
  assert.equal(isTooSmall(null, g), true);
  assert.equal(isTooSmall({ w: minW, h: minH }, g), false);
  assert.equal(isTooSmall({ w: minW - 1, h: g.h }, g), true);
  assert.equal(isTooSmall({ w: g.w, h: minH - 1 }, g), true);
  // 실제 픽셀로: 가이드를 넉넉히 채운 차는 통과, 구석의 작은 차는 경고
  assert.equal(isTooSmall(inkBounds(board([{ x0: 110, y0: 180, x1: 660, y1: 380 }]), W, H), g), false);
  assert.equal(isTooSmall(inkBounds(board([{ x0: 300, y0: 220, x1: 500, y1: 300 }]), W, H), g), true);
});

test('guide copy talks about the 2D drawing only, never a guaranteed 3D width', () => {
  assert.equal(GUIDE_TEXT, '앞이 왼쪽을 보게, 점선 영역을 채우도록 옆모습을 크게 그려 주세요.');
  assert.equal(SMALL_TEXT, '그림이 너무 작아요. 자동차를 점선 영역에 맞춰 더 크게 그려 주세요.');
  for (const t of [GUIDE_TEXT, SMALL_TEXT]) assert.doesNotMatch(t, /폭|\d\s*m\b|미터/);
});

// JSX 는 node --test 로 렌더할 수 없어 소스 구조로 확인
test('the guide is an overlay outside the canvas pixels, and the warning is an alert with both choices', () => {
  const canvas = readFileSync(new URL('../src/components/DrawCanvas.jsx', import.meta.url), 'utf8');
  const repaint = canvas.slice(canvas.indexOf('const repaint'), canvas.indexOf('useEffect(() => { repaint'));
  assert.doesNotMatch(repaint, /guide|setLineDash|CAR_/i, 'repaint draws only white background and strokes');
  assert.match(canvas, /<svg[\s\S]*className=\{`draw-guide/);
  assert.match(canvas, /viewBox=\{`0 0 \$\{w\} \$\{h\}`\}/);
  assert.match(canvas, /const w = square \? H : W, h = H/);

  const css = readFileSync(new URL('../src/styles/style.css', import.meta.url), 'utf8');
  assert.match(css, /\.draw-guide \{[^}]*pointer-events: none/);

  const garage = readFileSync(new URL('../src/components/GaragePanel.jsx', import.meta.url), 'utf8');
  assert.match(garage, /role="alert"/);
  assert.match(garage, /t\('drawnDrawAgain'\)[\s\S]*make\(true\)[^<]*t\('garageCreateAnyway'\)/);
});

// Worker 는 그림을 Hunyuan 의 "left" 시점으로 넣는다 → 그림 왼쪽이 게임의 앞(+Z)
test('the board says the front is on the left, always visible, and the silhouette faces left', () => {
  assert.match(GUIDE_TEXT, /앞이 왼쪽/);
  assert.match(FRONT_LABEL, /◀/);
  assert.match(BACK_LABEL, /▶/);

  const canvas = readFileSync(new URL('../src/components/DrawCanvas.jsx', import.meta.url), 'utf8');
  const heading = canvas.slice(canvas.indexOf('className="draw-heading"'));
  assert.match(heading, /x=\{G\.x \/ 2\}[^>]*>\{t\('drawFrontLabel'\)\}/, 'front label sits in the left margin');
  assert.match(heading, /x=\{w - G\.x \/ 2\}[^>]*>\{t\('drawBackLabel'\)\}/, 'back label sits in the right margin');
  assert.equal(ko.drawFrontLabel, FRONT_LABEL);
  assert.equal(ko.drawBackLabel, BACK_LABEL);
  assert.doesNotMatch(canvas, /draw-heading\$\{|draw-heading[^"]*faded/, 'heading never fades');
  const light = canvas.match(/HEADLIGHT = \{ cx: (\d+)/);
  assert.ok(light && Number(light[1]) < W / 2, 'headlight is on the left end of the silhouette');

  const css = readFileSync(new URL('../src/styles/style.css', import.meta.url), 'utf8');
  assert.match(css, /\.draw-heading \{[^}]*pointer-events: none/);
});

// Value: protects=car and ride view selection; fails_when=front/both car inputs become unreachable; seam=none; no_claim=SVG rendering
test('자동차와 탈것 모두 앞 · 옆 · 앞+옆을 지원하고 기본 자동차 방향은 옆모습이다', async () => {
  const g = await import('../src/components/drawGuide.js');
  assert.deepEqual(g.TARGETS, ['car', 'ride']);
  assert.deepEqual(g.TARGET_VIEWS.car, ['side', 'front', 'both']);
  assert.equal(g.viewFor('car', 'front'), 'front');
  assert.equal(g.viewFor('car', 'both'), 'both');
  assert.equal(g.viewFor('car', 'nope'), 'side');
  assert.equal(g.viewFor('ride', 'both'), 'both');
  assert.equal(g.viewFor('ride', 'nope'), 'front');
  assert.equal(g.normalizeTarget('boat'), 'car');
  assert.match(g.guideText('ride', 'side'), /머리가 왼쪽/);
  assert.match(g.guideText('car', 'side'), /앞이 왼쪽/);
  assert.equal(g.guideText('ride', 'front'), g.FRONT_GUIDE_TEXT);
  assert.equal(g.DRAW_COACH.length, 3);
  const canvas = readFileSync(new URL('../src/components/DrawCanvas.jsx', import.meta.url), 'utf8');
  assert.match(canvas, /data-subject="ride"/);
  assert.match(canvas, /data-subject="car"/);
});

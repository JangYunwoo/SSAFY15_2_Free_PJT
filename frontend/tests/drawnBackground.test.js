import test from 'node:test';
import assert from 'node:assert/strict';
import { borderColors, extractSilhouette } from '../src/vehicle/drawing3d/silhouette.js';
import { generateVehicle } from '../src/vehicle/drawing3d/generate.js';

// 배경 지우기: 체크무늬 바탕 · 오려 낸 투명 PNG · 틈이 큰 윤곽선 그림 (사용자 보고 2026-10-25: 오리 · 얼굴 · 먼작귀)
function canvas(w, h, bg = [255, 255, 255, 255]) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set(bg, i * 4);
  const img = { width: w, height: h, data };
  img.fill = (inside, c) => { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (inside(x, y)) data.set(c, (y * w + x) * 4); };
  return img;
}
const inE = (cx, cy, rx, ry) => (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
const YELLOW = [250, 220, 120, 255], INK = [50, 40, 60, 255], BLACK = [25, 25, 28, 255], SKIN = [225, 170, 140, 255];
const area = (sil) => sil.mask.reduce((a, b) => a + b, 0) / sil.mask.length;

test('a fake "transparent" checkerboard background baked into a JPG is removed', () => {
  const img = canvas(400, 400);
  img.fill((x, y) => (Math.floor(x / 9) + Math.floor(y / 9)) % 2 === 0, [193, 193, 193, 255]);   // 실제 그림처럼 9px 칸 · 193 / 255
  img.fill(inE(200, 220, 130, 110), INK); img.fill(inE(200, 220, 120, 100), YELLOW);
  assert.ok(borderColors(img).length >= 2, 'both checker colours are background candidates');
  const sil = extractSilhouette(img);
  assert.ok(sil.ok);
  const [x0, y0, x1, y1] = sil.crop;
  assert.ok((x1 - x0) < sil.width * 0.8 && (y1 - y0) < sil.height * 0.7, `only the duck, not the whole picture (${sil.crop})`);
});

test('a cut-out PNG whose dark hair touches the top edge keeps the hair', () => {
  const img = canvas(300, 320, [0, 0, 0, 0]);
  img.fill((x, y) => inE(150, 120, 130, 130)(x, y) && y < 170, BLACK);   // 머리카락: 윗변에 닿음
  img.fill((x, y) => y < 6 && x > 60 && x < 240, BLACK);
  img.fill(inE(150, 200, 95, 110), SKIN);
  const sil = extractSilhouette(img);
  assert.ok(sil.ok && sil.parts.length === 1, 'one body');
  assert.ok(area(sil) > 0.45, `hair is kept (${area(sil).toFixed(2)})`);
});

// 윤곽선만: 몸 테두리에 큰 틈(아래 · 양옆), 안쪽은 바탕과 같은 색 또는 투명
function gappyOutline(bg) {
  const img = canvas(400, 400, bg);
  const ring = (cx, cy, r, gaps) => img.fill((x, y) => { const d = Math.hypot(x - cx, y - cy), a = Math.atan2(y - cy, x - cx); return d > r - 7 && d < r + 7 && !gaps.some(([g, w]) => Math.abs(Math.atan2(Math.sin(a - g), Math.cos(a - g))) < w); }, INK);
  ring(200, 230, 140, [[Math.PI / 2, 0.16], [0, 0.12], [Math.PI, 0.12]]);   // 틈 ≈ 그림 폭의 8%
  ring(110, 90, 30, []); ring(290, 90, 30, []);                                // 귀
  img.fill(inE(160, 220, 9, 11), INK); img.fill(inE(240, 220, 9, 11), INK);
  img.fill(inE(130, 265, 18, 12), [240, 150, 160, 255]); img.fill(inE(270, 265, 18, 12), [240, 150, 160, 255]);
  return img;
}

for (const [name, bg] of [['white paper', [255, 255, 255, 255]], ['transparent PNG', [0, 0, 0, 0]]]) {
  test(`outline-only drawing with big gaps on ${name} becomes a solid body`, async () => {
    const sil = extractSilhouette(gappyOutline(bg));
    assert.ok(sil.ok);
    assert.ok(sil.fill > 0.55, `filled inside (fill ${sil.fill})`);
    const m = await generateVehicle(gappyOutline(bg), { view: 'front' });
    assert.ok(m.size.length > 0.45, `thick, not a wire (${m.size.length.toFixed(2)})`);
  });
}

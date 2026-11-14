import test from 'node:test';
import assert from 'node:assert/strict';
import { applyLook, generateVehicle } from '../src/vehicle/drawing3d/generate.js';
import { setThickness } from '../src/vehicle/drawing3d/inflate.js';
import { modelFromSaved, toMeshDoc } from '../src/vehicle/drawing3d/meshDoc.js';
import { roofRows, twoViewRegionAt } from '../src/vehicle/drawing3d/twoView.js';

// 5번: 지붕(위를 보는 면)은 옆모습 위쪽 색 — 앞 그림 맨 윗줄이 지붕에 늘어나지 않게 (차고 차 · 탈것 = symmetric)
function canvas(w, h) {
  const data = new Uint8ClampedArray(w * h * 4).fill(255);
  const img = { width: w, height: h, data };
  img.fill = (inside, c) => { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (inside(x, y)) data.set(c, (y * w + x) * 4); };
  return img;
}
const BLACK = [25, 25, 25, 255], RED = [230, 60, 60, 255], YELLOW = [250, 210, 40, 255], BLUE = [40, 90, 230, 255];
const inE = (cx, cy, rx, ry) => (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
const ring = (cx, cy, rx, ry, t) => (x, y) => inE(cx, cy, rx, ry)(x, y) && !inE(cx, cy, rx - t, ry - t)(x, y);
// 앞: 노란 몸 + 가운데 파란 창 + 위쪽에 굵은 빨간 테두리(맨 윗부분 띠) · 옆: 노란 몸 + 위쪽 파란 띠 + 검은 바깥 테두리
//  (옆 그림 색은 앞 그림 영역 중 가장 가까운 색으로 이어지므로 앞에도 파랑이 있어야 파란 영역이 생긴다 — sideRegionMap)
function frontRedTop() {
  const img = canvas(300, 260);
  img.fill(inE(150, 130, 120, 110), YELLOW); img.fill((x, y) => inE(150, 130, 120, 110)(x, y) && y < 70, RED); img.fill(inE(150, 120, 50, 30), BLUE);
  return img;
}
function sideBlueTop(outline = true) {
  const img = canvas(520, 280);
  img.fill(inE(260, 150, 230, 110), YELLOW);
  img.fill((x, y) => inE(260, 150, 230, 110)(x, y) && y < 110, BLUE);
  if (outline) img.fill(ring(260, 150, 230, 110, 6), BLACK);
  return img;
}
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const sample = (tex, u, v) => {
  const { width: w, height: h, data } = tex.image, x = Math.min(w - 1, Math.max(0, Math.floor(u * w))), y = Math.min(h - 1, Math.max(0, Math.floor(v * h))), i = (y * w + x) * 4;
  return [data[i], data[i + 1], data[i + 2]];
};
// 위를 보는 꼭짓점(노멀 y > 0.9)마다 섞인 색 = 앞 · 옆 · 지붕 · 뒷면 무게 합 → 목표 색 가까운 몫 · 앞 그림(앞 · 뒷면 텍스처)에서 온 무게
function topShare(m, want) {
  const g = m.mesh.geometry, N = g.attributes.normal, UV = g.attributes.uv, S = g.attributes.aSideUv, FW = g.attributes.aFrontW, SW = g.attributes.aSideW, RW = g.attributes.aRoofW;
  let n = 0, hit = 0, frontW = 0;
  for (let v = 0; v < N.count; v++) {
    if (!(N.getY(v) > 0.9)) continue;
    const fw = FW.getX(v), sw = SW.getX(v), rw = RW ? RW.getX(v) : 0, bw = Math.max(0, 1 - fw - sw - rw);
    const parts = [[sample(m.texture, UV.getX(v), UV.getY(v)), fw], [sample(m.sideTexture, S.getX(v), S.getY(v)), sw], [sample(m.backTexture, UV.getX(v), UV.getY(v)), bw]];
    if (m.roofTexture) parts.push([sample(m.roofTexture, S.getX(v), 0.5), rw]);
    const c = [0, 1, 2].map((k) => parts.reduce((s, [px, w]) => s + px[k] * w, 0));
    n++; if (dist(c, want) < 50) hit++; frontW += fw + bw;
  }
  return { n, share: hit / n, frontW: frontW / n };
}
const pct = (v) => `${(v * 100).toFixed(1)}%`;

test('side top blue + front top border red → the top faces are blue (garage); boats keep the old look', async () => {
  const off = await generateVehicle(frontRedTop(), { view: 'both', sideImage: sideBlueTop() });
  const on = await generateVehicle(frontRedTop(), { view: 'both', sideImage: sideBlueTop(), symmetric: true });
  const blueSoft = rgb(on.paint.regions[on.sideFront.labels[on.roofRows[Math.floor(on.sideFront.width / 2)] * on.sideFront.width + Math.floor(on.sideFront.width / 2)]].soft);
  const a = topShare(off, blueSoft), b = topShare(on, blueSoft);
  console.log(`item5 roof: top vertices (ny > 0.9) ${a.n}/${b.n} · blue (side top) share ${pct(a.share)} → ${pct(b.share)} · weight from the front picture ${pct(a.frontW)} → ${pct(b.frontW)}`);
  assert.ok(dist(blueSoft, rgb(on.paint.regions.find((r) => dist(rgb(r.color), BLUE) < 60).soft)) < 1, 'roof region is the blue one');
  assert.ok(a.share < 0.2, 'before: the front top red stretched over the roof');
  assert.ok(b.share > 0.9, `after: blue roof ${pct(b.share)}`);
  assert.ok(b.frontW < 0.02);
  // 보트(옵션 없음): 지붕 무게 0 · 지붕 텍스처 없음
  assert.equal(off.roofTexture, null);
  assert.ok([...off.mesh.geometry.attributes.aRoofW.array].every((w) => w === 0));
});

test('weights: smooth by normal, front + side + roof ≤ 1 (back takes the rest); thickness rebuild keeps the roof', async () => {
  const m = await generateVehicle(frontRedTop(), { view: 'both', sideImage: sideBlueTop(), symmetric: true });
  const check = () => {
    const g = m.mesh.geometry, N = g.attributes.normal, F = g.attributes.aFrontW, S = g.attributes.aSideW, R = g.attributes.aRoofW;
    let maxRoof = 0, roofOnSide = 0;
    for (let v = 0; v < N.count; v++) {
      const f = F.getX(v), s = S.getX(v), r = R.getX(v);
      assert.ok(f >= 0 && s >= 0 && r >= 0 && f + s + r <= 1 + 1e-5, `weights ${f} ${s} ${r}`);
      if (N.getY(v) > 0.95) maxRoof = Math.max(maxRoof, r);
      if (N.getY(v) < 0.4) roofOnSide = Math.max(roofOnSide, r);
    }
    assert.ok(maxRoof > 0.99 && roofOnSide === 0);
  };
  check();
  assert.ok(setThickness(m, 1.3));
  check();
});

test('front and side photos differ: the top never uses the front photo', async () => {
  // 사진처럼 색이 번지는 두 장 (앞 = 초록 ~ 청록 가로 그라데이션, 옆 = 보라 위 · 주황 아래)
  const f = canvas(300, 260), s = canvas(520, 280);
  f.fill(inE(150, 130, 120, 110), [0, 0, 0, 255]);
  for (let y = 0; y < 260; y++) for (let x = 0; x < 300; x++) if (inE(150, 130, 120, 110)(x, y)) f.data.set([40 + (x % 7), 160 + Math.round(x / 4), 90 + Math.round(x / 3), 255], (y * 300 + x) * 4);
  for (let y = 0; y < 280; y++) for (let x = 0; x < 520; x++) if (inE(260, 150, 230, 110)(x, y)) s.data.set(y < 120 ? [150 + (x % 9), 70, 200 - (y % 5), 255] : [240, 140 + (y % 11), 40, 255], (y * 520 + x) * 4);
  const off = await generateVehicle(f, { view: 'both', sideImage: s });
  const on = await generateVehicle(f, { view: 'both', sideImage: s, symmetric: true });
  const t = (m) => topShare(m, [0, 0, 0]).frontW;
  console.log(`item7 photos: top weight from the front photo ${pct(t(off))} → ${pct(t(on))}`);
  assert.ok(t(off) > 0.9 && t(on) < 0.02);
  // 지붕 칸 = 옆 사진 맨 위(보라) 쪽 영역
  const mid = Math.floor(on.sideFront.width / 2), top = on.roofRows[mid];
  assert.ok(top < on.sideFront.height * 0.2, `roof row ${top}`);
});

test('customizing a region colour redraws the roof; clicking the roof picks the roof region', async () => {
  const m = await generateVehicle(frontRedTop(), { view: 'both', sideImage: sideBlueTop(), symmetric: true });
  const w = m.sideFront.width, x = Math.floor(w / 2), region = m.sideFront.labels[m.roofRows[x] * w + x];
  applyLook(m, { ...m.look, regions: { ...m.look.regions, [region]: '#00ff00' } });
  assert.deepEqual(sample(m.roofTexture, (x + 0.5) / w, 0.5), [0, 255, 0]);
  // 가장 위 꼭짓점이 있는 삼각형을 누름 → 지붕 영역
  const g = m.mesh.geometry, P = g.attributes.position, idx = g.index.array;
  let best = 0;
  for (let t = 0; t < idx.length; t += 3) if (P.getY(idx[t]) + P.getY(idx[t + 1]) + P.getY(idx[t + 2]) > P.getY(idx[best]) + P.getY(idx[best + 1]) + P.getY(idx[best + 2])) best = t;
  const face = { a: idx[best], b: idx[best + 1], c: idx[best + 2] }, uv = { x: g.attributes.uv.getX(face.a), y: g.attributes.uv.getY(face.a) };
  const pick = twoViewRegionAt(m, face, uv);
  assert.equal(pick.kind, 'roof');
  assert.equal(pick.region, region);
});

test('old saved docs (outline still in the paint) open with a roof that skips the outline', async () => {
  const old = await generateVehicle(frontRedTop(), { view: 'both', sideImage: sideBlueTop() });
  const doc = JSON.parse(JSON.stringify(toMeshDoc(old)));
  const { model, recovered } = await modelFromSaved({ mesh: doc, look: old.look }, { symmetric: true });
  assert.equal(recovered, null);
  assert.ok(model.roofTexture && model.roofRows);
  const sp = model.side.paint, w = sp.width, x = Math.floor(w / 2);
  assert.ok(dist(rgb(sp.regions[sp.labels[model.roofRows[x] * w + x]].color), BLUE) < 60, 'roof = blue under the black outline');
  // 테두리 없는 칠 재료: 가장 위 실루엣 칸 (선 가장자리 흐린 층만 건너뜀)
  const plain = await generateVehicle(frontRedTop(), { view: 'both', sideImage: sideBlueTop(false) });
  const rows = roofRows(plain.side.paint), p = plain.side.paint;
  for (let c = 0; c < p.width; c++) {
    let first = -1;
    for (let y = 0; y < p.height; y++) if (p.mask[y * p.width + c]) { first = y; break; }
    if (first >= 0) assert.ok(rows[c] >= first && rows[c] - first <= 3, `column ${c}: ${rows[c]} vs ${first}`);   // 흐린 가장자리 층만 건너뜀
  }
});

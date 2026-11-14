import test from 'node:test';
import assert from 'node:assert/strict';
import { generateVehicle } from '../src/vehicle/drawing3d/generate.js';
import { buildPaintSource, outerBorder, stripOuterBorder } from '../src/vehicle/drawing3d/paintTexture.js';
import { extractSilhouette } from '../src/vehicle/drawing3d/silhouette.js';
import { checkMeshDoc, fromMeshDoc, modelFromSaved, toMeshDoc } from '../src/vehicle/drawing3d/meshDoc.js';
import { sideInsetUv } from '../src/vehicle/drawing3d/twoView.js';

// 바깥 테두리 선을 색에서 빼기 (차고 차 · 탈것 새로 만들기만, 보트는 그대로)
function canvas(w, h) {
  const data = new Uint8ClampedArray(w * h * 4).fill(255);
  const img = { width: w, height: h, data };
  img.fill = (inside, c) => { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (inside(x, y)) data.set(c, (y * w + x) * 4); };
  return img;
}
const BLACK = [25, 25, 25, 255], RED = [230, 60, 60, 255], YELLOW = [250, 210, 40, 255], BLUE = [40, 90, 230, 255];
const inE = (cx, cy, rx, ry) => (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
const ring = (cx, cy, rx, ry, t) => (x, y) => inE(cx, cy, rx, ry)(x, y) && !inE(cx, cy, rx - t, ry - t)(x, y);
const rectRing = (x0, y0, x1, y1, t) => (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1 && !(x >= x0 + t && x <= x1 - t && y >= y0 + t && y <= y1 - t);
// 손그림처럼 선 가장자리를 흐리게 (3×3 평균 한 번 = 안티에일리어싱)
function blur(img) {
  const { width: w, height: h, data } = img, out = new Uint8ClampedArray(data);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) for (let k = 0; k < 3; k++) {
    let s = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += data[((y + dy) * w + x + dx) * 4 + k];
    out[(y * w + x) * 4 + k] = s / 9;
  }
  data.set(out);
  return img;
}
const lum = (hex) => parseInt(hex.slice(1, 3), 16) * 0.3 + parseInt(hex.slice(3, 5), 16) * 0.59 + parseInt(hex.slice(5, 7), 16) * 0.11;
const darkIds = (paint) => paint.regions.filter((r) => lum(r.color) < 70).map((r) => r.id);

// 흰 바탕 + 검은 테두리 + 빨간 안쪽
function outlined(fillColor = RED) { const img = canvas(320, 260); img.fill(inE(160, 130, 120, 100), fillColor); img.fill(ring(160, 130, 120, 100, 6), BLACK); return img; }
// 옆모습: 검은 테두리 + 노란 몸 + 앞(왼쪽)에 굵은 파란 띠
function sideOutlined() {
  const img = canvas(500, 300);
  img.fill(inE(250, 170, 220, 110), YELLOW);
  img.fill((x, y) => inE(250, 170, 220, 110)(x, y) && x < 60, BLUE);
  img.fill(ring(250, 170, 220, 110, 6), BLACK);
  return img;
}

test('white background + black outline + red inside: no black left in the paint (front, side, front+side)', async () => {
  for (const [view, sideImage] of [['front', null], ['side', null], ['both', sideOutlined()]]) {
    const off = await generateVehicle(outlined(), { view, sideImage });
    const on = await generateVehicle(outlined(), { view, sideImage, symmetric: true });
    assert.ok(darkIds(off.paint).length > 0, `${view}: without the option the outline is a colour region`);
    assert.deepEqual(darkIds(on.paint), [], `${view}: outline removed from the regions`);
    assert.ok(lum(on.paint.regions[on.paint.edge].color) >= 70, 'thickness face colour is not the outline');
    if (view === 'both') {
      assert.deepEqual(darkIds(on.side.paint), [], 'side picture outline removed too');
      for (const id of on.sideFront.labels) assert.ok(lum(on.paint.regions[id].color) >= 70);
    }
    for (const id of on.back.labels) assert.ok(lum(on.paint.regions[id].color) >= 70, 'back texture has no outline colour');
    // 저장 → 다시 열기: 문서 검사 통과 · 같은 칠
    const doc = JSON.parse(JSON.stringify(toMeshDoc(on)));
    assert.deepEqual(checkMeshDoc(doc), []);
    assert.deepEqual([...fromMeshDoc(doc, { symmetric: true }).paint.labels], [...on.paint.labels]);
  }
});

test('outline-only drawing: the line colour stays (no inner paint to take over)', async () => {
  const img = canvas(320, 260); img.fill(ring(160, 130, 120, 100, 6), BLACK);
  const sil = extractSilhouette(img);
  const plain = buildPaintSource(sil, img), stripped = buildPaintSource(sil, img, { stripBorder: true });
  assert.ok(darkIds(stripped).length > 0, 'black stays');
  assert.deepEqual([...stripped.labels], [...plain.labels]);
  assert.deepEqual(stripped.regions, plain.regions);
});

test('wide black-painted body: black stays', async () => {
  const img = canvas(320, 260); img.fill(inE(160, 130, 120, 100), BLACK); img.fill(inE(160, 110, 30, 20), [240, 240, 240, 255]);
  const sil = extractSilhouette(img);
  const plain = buildPaintSource(sil, img), stripped = buildPaintSource(sil, img, { stripBorder: true });
  assert.equal(outerBorder(plain), null, 'no outline band found');
  assert.deepEqual([...stripped.labels], [...plain.labels]);
  assert.ok(lum(stripped.regions[0].color) < 70, 'widest region is still black');
});

test('inner window line stays while the outer outline goes', async () => {
  const img = outlined(); img.fill(rectRing(120, 80, 200, 130, 5), BLACK);
  const sil = extractSilhouette(img);
  const p = buildPaintSource(sil, img, { stripBorder: true });
  const dark = new Set(darkIds(p));
  assert.equal(dark.size, 1, 'the line colour is still a region (window line)');
  const [x0, y0, x1, y1] = sil.crop, k = img.width / sil.image.width;
  const at = (x, y) => p.labels[Math.floor((y - y0 * k) / ((y1 - y0) * k) * p.height) * p.width + Math.floor((x - x0 * k) / ((x1 - x0) * k) * p.width)];
  assert.ok(dark.has(at(160, 82)), 'window line top edge is dark');
  assert.ok(dark.has(at(122, 105)), 'window line left edge is dark');
  assert.ok(!dark.has(at(160, 33)), 'outer outline (top) is not dark');
  assert.ok(!dark.has(at(43, 130)), 'outer outline (left) is not dark');
  // 실루엣 가장자리 칸 중 선 색 = 0
  let edgeDark = 0;
  for (let y = 0; y < p.height; y++) for (let x = 0; x < p.width; x++) {
    const i = y * p.width + x;
    if (!p.mask[i]) continue;
    const edge = x === 0 || y === 0 || x === p.width - 1 || y === p.height - 1 || !p.mask[i - 1] || !p.mask[i + 1] || !p.mask[i - p.width] || !p.mask[i + p.width];
    if (edge && dark.has(p.labels[i])) edgeDark++;
  }
  assert.equal(edgeDark, 0);
});

test('anti-aliased outline (blurred edges): every line layer goes, the body and a round headlight on the edge stay', async () => {
  const img = outlined();
  img.fill(inE(60, 150, 14, 14), YELLOW);   // 테두리에 붙은 동그란 전조등
  blur(img);
  const sil = extractSilhouette(img), p = buildPaintSource(sil, img, { stripBorder: true });
  assert.deepEqual(darkIds(p), [], `regions: ${p.regions.map((r) => r.color).join(' ')}`);
  assert.ok(p.regions.some((r) => r.color.startsWith('#f') && parseInt(r.color.slice(3, 5), 16) > 180), 'yellow headlight region kept');
  assert.ok(parseInt(p.regions[0].color.slice(1, 3), 16) > 200, 'widest region is the red body');
});

test('stripOuterBorder unit: band replaced by nearest inner paint, empty regions dropped and renumbered', () => {
  // 10×10: 바깥 1칸 = 0 (검정), 안쪽 = 1 (빨강)
  const w = 10, h = 10, labels = new Int16Array(w * h), mask = new Uint8Array(w * h).fill(1);
  for (let y = 1; y < 9; y++) for (let x = 1; x < 9; x++) labels[y * w + x] = 1;
  const paint = { width: w, height: h, labels, mask, regions: [{ id: 0, color: '#101010', soft: '#303030' }, { id: 1, color: '#e03c3c', soft: '#f08080' }], edge: 0 };
  const out = stripOuterBorder(paint);
  assert.deepEqual(out.regions, [{ id: 0, color: '#e03c3c', soft: '#f08080' }]);
  assert.ok(out.labels.every((l) => l === 0));
  assert.equal(out.edge, 0);
  // 안쪽 칠이 종이뿐이면 그대로
  assert.equal(stripOuterBorder(paint, { paper: [false, true] }), paint);
});

// 옆 그림 줄마다 실루엣 처음 · 끝 칸
function rowExtents(paint) {
  const { width: w, height: h, mask } = paint, ext = [];
  for (let r = 0; r < h; r++) { let a = -1, b = -1; for (let x = 0; x < w; x++) if (mask[r * w + x]) { if (a < 0) a = x; b = x; } ext.push([a, b]); }
  return ext;
}

test('front-facing vertices never read the side picture edge column', async () => {
  const off = await generateVehicle(outlined(), { view: 'both', sideImage: sideOutlined() });
  const on = await generateVehicle(outlined(), { view: 'both', sideImage: sideOutlined(), symmetric: true });
  const count = (m) => {
    const g = m.mesh.geometry, S = g.attributes.aSideUv, SW = g.attributes.aSideW, N = g.attributes.normal, sp = m.side.paint, ext = rowExtents(sp);
    let edgeReads = 0, frontSide = 0;
    for (let v = 0; v < S.count; v++) {
      if (N.getZ(v) >= 0.7 && SW.getX(v) > 0) frontSide++;
      if (SW.getX(v) <= 0.01) continue;
      const r = Math.min(sp.height - 1, Math.floor(S.getY(v) * sp.height)), [a, b] = ext[r], x = Math.floor(S.getX(v) * sp.width);
      if (a >= 0 && (x <= a + 1 || x >= b - 1)) edgeReads++;
    }
    return { edgeReads, frontSide };
  };
  const a = count(off), b = count(on);
  console.log(`item4 side uv: vertices reading the side picture edge columns ${a.edgeReads} → ${b.edgeReads} · front-facing (nz ≥ 0.7) vertices with side weight ${a.frontSide} → ${b.frontSide}`);
  assert.ok(a.edgeReads > 0 && a.frontSide > 0, `before: ${JSON.stringify(a)}`);
  assert.deepEqual(b, { edgeReads: 0, frontSide: 0 });
  // 두께를 바꿔 다시 만들어도 (reshape) 그대로
  const inset = sideInsetUv(on.side.paint);
  assert.ok(inset(0, 0.5) > 0 && inset(1, 0.5) < 1);
});

// 4번 확인: 앞을 보는 꼭짓점(노멀 z > 0)마다 앞 · 옆 · 뒷면 텍스처 무게 중 선 색(line, 파스텔 RGB) 칸에서 온 몫
//  rim = 앞에서 옆으로 휘는 둘레(0 < nz < 0.9) — 손그림 테두리가 "잉크 번진 자국" 으로 보이던 곳
const near = (c, line) => (c[0] - line[0]) ** 2 + (c[1] - line[1]) ** 2 + (c[2] - line[2]) ** 2 < 60 ** 2;
function lineShare(m, line) {
  const g = m.mesh.geometry, N = g.attributes.normal, UV = g.attributes.uv, S = g.attributes.aSideUv, FW = g.attributes.aFrontW, SW = g.attributes.aSideW;
  const sample = (tex, u, v) => {
    const { width: w, height: h, data } = tex.image, x = Math.min(w - 1, Math.max(0, Math.floor(u * w))), y = Math.min(h - 1, Math.max(0, Math.floor(v * h))), i = (y * w + x) * 4;
    return [data[i], data[i + 1], data[i + 2]];
  };
  let rimN = 0, rimW = 0, rimHit = 0;
  for (let v = 0; v < N.count; v++) {
    const nz = N.getZ(v);
    if (!(nz > 0 && nz < 0.9)) continue;
    const fw = FW.getX(v), sw = SW.getX(v), bw = Math.max(0, 1 - fw - sw);
    const lw = (near(sample(m.texture, UV.getX(v), UV.getY(v)), line) ? fw : 0) + (near(sample(m.sideTexture, S.getX(v), S.getY(v)), line) ? sw : 0)
      + (near(sample(m.backTexture, UV.getX(v), UV.getY(v)), line) ? bw : 0);
    rimN++; rimW += lw; if (lw >= 0.2) rimHit++;
  }
  // 앞 그림 텍스처 둘레(실루엣 가장자리 칸)에서 선 색 칸의 비율
  const { width: w, height: h, mask } = m.paint, px = m.texture.image.data;
  let edgeN = 0, edgeHit = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (!mask[i] || !(x === 0 || y === 0 || x === w - 1 || y === h - 1 || !mask[i - 1] || !mask[i + 1] || !mask[i - w] || !mask[i + w])) continue;
    edgeN++; if (near([px[i * 4], px[i * 4 + 1], px[i * 4 + 2]], line)) edgeHit++;
  }
  return { rimN, rimMean: rimW / rimN, rimHit: rimHit / rimN, edge: edgeHit / edgeN };
}

test('item 4: no line-coloured band left around the front view perimeter', async () => {
  const pct = (v) => `${(v * 100).toFixed(1)}%`;
  for (const [name, f, s] of [['sharp', outlined(), sideOutlined()], ['anti-aliased', blur(outlined()), blur(sideOutlined())]]) {
    const off = await generateVehicle(f, { view: 'both', sideImage: s });
    const on = await generateVehicle(f, { view: 'both', sideImage: s, symmetric: true });
    const hex = off.paint.regions.find((r) => lum(r.color) < 70).soft, line = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const a = lineShare(off, line), b = lineShare(on, line);
    console.log(`item4 ${name}: front texture edge cells line-coloured ${pct(a.edge)} → ${pct(b.edge)} · front rim (${a.rimN}/${b.rimN} vertices) line weight mean ${pct(a.rimMean)} → ${pct(b.rimMean)}, vertices ≥20% line ${pct(a.rimHit)} → ${pct(b.rimHit)}`);
    assert.ok(a.edge > 0.1 && a.rimHit > 0, 'before: a line-coloured band around the front');
    assert.equal(b.edge, 0);
    assert.equal(b.rimHit, 0);
  }
});

test('boat path (no option) and old saved docs: unchanged paint, open without errors', async () => {
  const plain = await generateVehicle(outlined(), { view: 'front' }), off = await generateVehicle(outlined(), { view: 'front', symmetric: false });
  assert.deepEqual([...plain.paint.labels], [...off.paint.labels]);
  assert.ok(darkIds(plain.paint).length > 0, 'boats keep the outline colour');
  // 예전 문서(테두리 색 들어 있음)를 차고 옵션으로 열기: 오류 없음 · 칠 재료(안쪽 칸)는 문서 그대로
  for (const old of [plain, await generateVehicle(outlined(), { view: 'both', sideImage: sideOutlined() })]) {
    const doc = JSON.parse(JSON.stringify(toMeshDoc(old)));
    const { model, recovered, lookKept } = await modelFromSaved({ mesh: doc, look: old.look }, { symmetric: true });
    assert.equal(recovered, null);
    assert.equal(lookKept, true);
    assert.deepEqual(model.paint.regions, old.paint.regions);
    for (let i = 0; i < old.paint.labels.length; i++) if (old.paint.mask[i]) assert.equal(model.paint.labels[i], old.paint.labels[i]);
  }
});

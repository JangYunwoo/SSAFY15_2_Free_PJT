// ============================================================
//  차량 꾸미기 템플릿·stock decal 자산 만들기 (Phase 0 통합 리드 도구)
//
//  node shared/vehicle-customization/tools/build-template-assets.mjs          → PNG 를 새로 쓰고 manifest 해시를 채움
//  node shared/vehicle-customization/tools/build-template-assets.mjs --check  → 다시 만들어 보고 해시가 다르면 실패
//
//  - 마스크는 manifest 의 canonical side projection(regions/masks)에서만 만든다. 편집기·주행·decal geometry 도 같은 값을 읽는다
//  - 해시는 PNG 바이트가 아니라 decode 한 1024x512 raw RGBA 의 SHA-256 이다 (PNG 압축기가 바뀌어도 해시는 그대로)
//  - 외부 패키지 없이 node:zlib 만 쓴다
// ============================================================
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync, inflateSync } from 'node:zlib';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TEMPLATE_DIR = join(ROOT, 'templates');
const MANIFEST = join(TEMPLATE_DIR, 'seoul-car.v1.json');
const STOCK_MANIFEST = join(ROOT, 'stock-decals.v1.json');
const STOCK_DIR = join(ROOT, 'stock-decals');
const CHECK = process.argv.includes('--check');

// ---------- PNG (RGBA 8bit, filter 0, interlace 없음) ----------
const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0); out.write(type, 4, 'ascii'); data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
export function encodePng({ width, height, data }) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 6; // RGBA 8bit
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) Buffer.from(data.buffer, data.byteOffset + y * width * 4, width * 4).copy(raw, y * (width * 4 + 1) + 1);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
// 이 도구가 쓴 PNG(필터 0)만 읽는다. 일반 decoder 는 frontend/src/vehicle/png.js
function decodeOwnPng(buf) {
  const width = buf.readUInt32BE(16), height = buf.readUInt32BE(20);
  const idat = [];
  for (let o = 8; o < buf.length;) { const len = buf.readUInt32BE(o), type = buf.toString('ascii', o + 4, o + 8); if (type === 'IDAT') idat.push(buf.subarray(o + 8, o + 8 + len)); o += 12 + len; }
  const raw = inflateSync(Buffer.concat(idat)), data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) { if (raw[y * (width * 4 + 1)] !== 0) throw new Error('filter 0 만 지원'); raw.copy(data, y * width * 4, y * (width * 4 + 1) + 1, (y + 1) * (width * 4 + 1)); }
  return { width, height, data };
}
export const rawSha256 = (img) => createHash('sha256').update(img.data).digest('hex');

// ---------- 모양 판정 (픽셀 중심 기준, manifest projection.sampleRule) ----------
function inside(shape, x, y) {
  switch (shape.shape) {
    case 'rect': return x >= shape.x0 && x < shape.x1 && y >= shape.y0 && y < shape.y1;
    case 'circle': { const dx = x - shape.cx, dy = y - shape.cy; return dx * dx + dy * dy < shape.radius * shape.radius; }
    case 'ring': { const dx = x - shape.cx, dy = y - shape.cy, d2 = dx * dx + dy * dy; return d2 >= shape.r0 * shape.r0 && d2 < shape.r1 * shape.r1; }
    case 'roundedRect': {
      if (!(x >= shape.x0 && x < shape.x1 && y >= shape.y0 && y < shape.y1)) return false;
      const r = shape.radius, qx = Math.max(shape.x0 + r - x, 0, x - (shape.x1 - r)), qy = Math.max(shape.y0 + r - y, 0, y - (shape.y1 - r));
      return qx * qx + qy * qy < r * r;
    }
    default: throw new Error(`모르는 모양 ${shape.shape}`);
  }
}

// manifest.masks 정의를 그대로 코드로: body = bodyPanel − wheelArches, protected = body ∩ (archTrims ∪ lights), secondary = body ∩ band − protected
export function maskTests(manifest) {
  const R = manifest.regions;
  const body = (x, y) => inside(R.bodyPanel, x, y) && !R.wheelArches.some((s) => inside(s, x, y));
  const protectedAt = (x, y) => body(x, y) && [...R.archTrims, ...R.lights].some((s) => inside(s, x, y));
  const secondary = (x, y) => body(x, y) && inside(R.secondaryBand, x, y) && !protectedAt(x, y);
  return { body, protected: protectedAt, secondary };
}

function maskImage(width, height, test) {
  const data = new Uint8Array(width * height * 4);
  for (let py = 0; py < height; py++) for (let px = 0; px < width; px++) {
    if (test(px + 0.5, py + 0.5)) data.fill(255, (py * width + px) * 4, (py * width + px) * 4 + 4);
  }
  return { width, height, data };
}

// ---------- 4x4 supersampling 그림 (base image · stock decal) ----------
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
// layers: [{ color, test(x, y) }] 아래 → 위. 각 픽셀에서 16 샘플 중 덮인 비율을 alpha 로 source-over
function paint(width, height, layers) {
  const data = new Uint8Array(width * height * 4);
  for (let py = 0; py < height; py++) for (let px = 0; px < width; px++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (const layer of layers) {
      let hit = 0;
      for (let sy = 0; sy < 4; sy++) for (let sx = 0; sx < 4; sx++) if (layer.test(px + (sx + 0.5) / 4, py + (sy + 0.5) / 4)) hit++;
      if (!hit) continue;
      const la = (hit / 16) * (layer.alpha ?? 1), [lr, lg, lb] = hex(layer.color);
      const na = la + a * (1 - la);
      r = (lr * la + r * a * (1 - la)) / na; g = (lg * la + g * a * (1 - la)) / na; b = (lb * la + b * a * (1 - la)) / na; a = na;
    }
    const i = (py * width + px) * 4;
    data[i] = Math.floor(r + 0.5); data[i + 1] = Math.floor(g + 0.5); data[i + 2] = Math.floor(b + 0.5); data[i + 3] = Math.floor(a * 255 + 0.5);
    if (data[i + 3] === 0) data[i] = data[i + 1] = data[i + 2] = 0;
  }
  return { width, height, data };
}

const poly = (pts) => (x, y) => { // even-odd
  let inn = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inn = !inn;
  }
  return inn;
};
const circle = (cx, cy, r) => (x, y) => (x - cx) ** 2 + (y - cy) ** 2 < r * r;
const ring = (cx, cy, r0, r1) => (x, y) => { const d = (x - cx) ** 2 + (y - cy) ** 2; return d >= r0 * r0 && d < r1 * r1; };
const rect = (x0, y0, x1, y1) => (x, y) => x >= x0 && x < x1 && y >= y0 && y < y1;
const any = (...fs) => (x, y) => fs.some((f) => f(x, y));
const not = (f) => (x, y) => !f(x, y);
const both = (...fs) => (x, y) => fs.every((f) => f(x, y));

// 편집기 바탕 그림: car.js makeBody 의 측면 실루엣 (차체 판 자리는 비워 두고 합성 결과가 위에 놓임)
function baseImage(manifest) {
  const { width, height } = manifest.logicalSize, P = manifest.projection;
  const px = (z) => ((z - P.zFromU.origin) / P.zFromU.span) * width;
  const py = (y) => ((y - P.yFromV.origin) / P.yFromV.span) * height;
  const box = (cz, cy, d, h) => rect(px(cz - d / 2), py(cy + h / 2), px(cz + d / 2), py(cy - h / 2));
  const glass = (() => { // rbox(1.3, 0.42, 0.07) @ (y 1.08, z 0.36), rotation.x = -0.35
    const a = -0.35, uz = Math.sin(a), uy = Math.cos(a), tz = Math.cos(a), ty = -Math.sin(a), h = 0.21, t = 0.035;
    const c = [0.36, 1.08], pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([s, k]) => [px(c[0] + uz * h * k + tz * t * s), py(c[1] + uy * h * k + ty * t * s)]);
    return poly(pts);
  })();
  const R = manifest.regions;
  const wheels = [[-0.85], [0.85]].map(([z]) => [px(z), py(0.28)]);
  return paint(width, height, [
    { color: '#000000', alpha: 0.12, test: (x, y) => ((x - width / 2) / 470) ** 2 + ((y - py(0.01)) / 16) ** 2 < 1 }, // 바닥 그림자
    { color: '#E9EDF2', test: any(box(0.82, 0.82, 0.85, 0.22), box(-0.98, 0.84, 0.62, 0.26), box(0, 0.5, 2.6, 0.5)) }, // 보닛·트렁크·몸통
    { color: '#FFF3D6', test: box(-0.55, 0.95, 0.18, 0.42) }, // 등받이
    { color: '#CFEAF6', alpha: 0.85, test: glass },
    ...wheels.map(([cx, cy]) => ({ color: '#2B2B33', test: circle(cx, cy, 0.28 / P.metersPerPixel) })),
    ...wheels.map(([cx, cy]) => ({ color: '#E6E6E6', test: circle(cx, cy, 0.126 / P.metersPerPixel) })),
    { color: '#C8D0DA', alpha: 0.6, test: (x, y) => inside(R.bodyPanel, x, y) && !inside(R.bodyPanel, x - 3, y) }, // 판 왼쪽 윤곽
  ]);
}

// ---------- stock decal (모두 같은 4x4 supersampling 으로 결정적) ----------
function star(cx, cy, ro, ri, n = 5) { const pts = []; for (let i = 0; i < n * 2; i++) { const a = -Math.PI / 2 + (i * Math.PI) / n, r = i % 2 ? ri : ro; pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); } return poly(pts); }
const heart = (cx, cy, s) => (x, y) => { const u = (x - cx) / s, v = -(y - cy) / s + 0.25; const q = u * u + v * v - 1; return q * q * q - u * u * v * v * v <= 0; };
const STOCK = [
  { stockId: 'stripe-01', label: '레이싱 줄무늬', width: 512, height: 64, tint: 'secondary', layers: () => [
    { color: '#FFFFFF', test: any(rect(0, 8, 512, 30), rect(0, 38, 512, 50)) }] },
  { stockId: 'stripe-02', label: '스피드 라인', width: 256, height: 128, tint: 'secondary', layers: () => [
    { color: '#FFFFFF', test: any(...[0, 1, 2].map((i) => poly([[40 + i * 60, 16], [96 + i * 60, 16], [56 + i * 60, 112], [0 + i * 60, 112]]))) }] },
  { stockId: 'star-01', label: '별', width: 128, height: 128, tint: 'none', layers: () => [
    { color: '#6B4A1F', test: star(64, 68, 62, 26) }, { color: '#FFD23F', test: star(64, 68, 52, 21) }] },
  { stockId: 'heart-01', label: '하트', width: 128, height: 128, tint: 'none', layers: () => [
    { color: '#B8325A', test: heart(64, 60, 46) }, { color: '#FF5C8A', test: heart(64, 60, 39) }] },
  { stockId: 'bolt-01', label: '번개', width: 128, height: 128, tint: 'none', layers: () => {
    const pts = [[74, 4], [24, 72], [58, 72], [44, 124], [104, 48], [68, 48], [88, 4]];
    return [{ color: '#3A3220', test: poly(pts) }, { color: '#FFE14D', test: poly(pts.map(([x, y]) => [64 + (x - 64) * 0.82, 64 + (y - 64) * 0.86])) }];
  } },
  { stockId: 'flame-01', label: '불꽃', width: 256, height: 128, tint: 'none', layers: () => {
    const tongue = (y0, len, thick) => poly([[0, y0 - thick], [len * 0.55, y0 - thick * 1.1], [len, y0], [len * 0.55, y0 + thick * 1.1], [0, y0 + thick]]);
    return [
      { color: '#E8461E', test: any(tongue(36, 236, 22), tongue(66, 252, 28), tongue(96, 228, 22)) },
      { color: '#FFB020', test: any(tongue(36, 170, 12), tongue(66, 196, 16), tongue(96, 164, 12)) },
    ];
  } },
  { stockId: 'circle-01', label: '번호판 원', width: 128, height: 128, tint: 'none', layers: () => [
    { color: '#222222', test: circle(64, 64, 62) }, { color: '#FFFFFF', test: circle(64, 64, 52) }] },
  { stockId: 'checker-01', label: '체크 깃발', width: 256, height: 128, tint: 'none', layers: () => [
    { color: '#FFFFFF', test: rect(0, 0, 256, 128) },
    { color: '#1E1E1E', test: (x, y) => x >= 0 && x < 256 && y >= 0 && y < 128 && ((Math.floor(x / 32) + Math.floor(y / 32)) % 2 === 0) }] },
  { stockId: 'paw-01', label: '발바닥', width: 128, height: 128, tint: 'none', layers: () => [
    { color: '#6B4F3A', test: any((x, y) => ((x - 64) / 34) ** 2 + ((y - 86) / 28) ** 2 < 1, circle(28, 50, 13), circle(50, 30, 13), circle(78, 30, 13), circle(100, 50, 13)) }] },
];

// ---------- 실행 ----------
function emit(path, img) {
  const want = rawSha256(img);
  if (CHECK) {
    const have = rawSha256(decodeOwnPng(readFileSync(path)));
    if (have !== want) throw new Error(`${path}: raw RGBA 해시가 다름 ${have} != ${want}`);
  } else {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, encodePng(img));
    const back = rawSha256(decodeOwnPng(readFileSync(path)));
    if (back !== want) throw new Error(`${path}: 다시 읽은 해시가 다름`);
  }
  return want;
}

const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8'));
const { width, height } = manifest.logicalSize;
const tests = maskTests(manifest);
const hashes = {
  bodyMask: emit(join(TEMPLATE_DIR, manifest.assets.bodyMask.path), maskImage(width, height, tests.body)),
  secondaryMask: emit(join(TEMPLATE_DIR, manifest.assets.secondaryMask.path), maskImage(width, height, tests.secondary)),
  protectedMask: emit(join(TEMPLATE_DIR, manifest.assets.protectedMask.path), maskImage(width, height, tests.protected)),
  baseImage: emit(join(TEMPLATE_DIR, manifest.assets.baseImage.path), baseImage(manifest)),
};
const stock = {
  kind: 'StockDecalCatalog', catalogVersion: 1,
  description: '서버 allowlist 이자 편집기 목록. 통합 리드만 수정한다. PNG 는 tools/build-template-assets.mjs 가 만든다. tint=secondary 는 합성할 때 RGB 를 secondaryColor 로 바꾼다 (alpha 유지).',
  items: STOCK.map((s) => ({
    stockId: s.stockId, label: s.label, width: s.width, height: s.height, tint: s.tint, path: `stock-decals/${s.stockId}.png`,
    rawRgbaSha256: emit(join(STOCK_DIR, `${s.stockId}.png`), paint(s.width, s.height, s.layers())),
  })),
};

if (CHECK) {
  for (const [k, h] of Object.entries(hashes)) if (manifest.assets[k].rawRgbaSha256 !== h) throw new Error(`manifest ${k} 해시가 PNG 와 다름`);
  const have = JSON.parse(readFileSync(STOCK_MANIFEST, 'utf8'));
  if (JSON.stringify(have.items) !== JSON.stringify(stock.items)) throw new Error('stock-decals.v1.json 이 PNG 와 다름');
  console.log('template assets OK');
} else {
  for (const [k, h] of Object.entries(hashes)) manifest.assets[k].rawRgbaSha256 = h;
  writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
  writeFileSync(STOCK_MANIFEST, `${JSON.stringify(stock, null, 2)}\n`);
  console.log(hashes, stock.items.map((s) => `${s.stockId} ${s.rawRgbaSha256.slice(0, 12)}`));
}

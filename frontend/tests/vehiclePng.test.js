import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { decodePng, encodePng, sha256Hex, PngError } from '../src/vehicle/png.js';
import { loadTemplate, AssetIntegrityError } from '../src/vehicle/template.js';
import { fsBytes, sharedJson, template } from './vehicleTestUtil.js';

// 테스트용 PNG 만들기: color type · 필터 · interlace · bit depth 를 마음대로 (decoder 를 독립적으로 검사)
const CRC = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const v of b) c = CRC[(c ^ v) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0); out.write(type, 4, 'ascii'); Buffer.from(data).copy(out, 8);
  out.writeUInt32BE(crc(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
const paeth = (a, b, c) => { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; };
function makePng({ width, height, type, pixels, filters, depth = 8, interlace = 0, plte, trns }) {
  const bpp = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type], stride = width * bpp;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const f = filters[y % filters.length]; raw[y * (stride + 1)] = f;
    for (let x = 0; x < stride; x++) {
      const v = pixels[y * stride + x], a = x >= bpp ? pixels[y * stride + x - bpp] : 0, b = y ? pixels[(y - 1) * stride + x] : 0, c = x >= bpp && y ? pixels[(y - 1) * stride + x - bpp] : 0;
      const pred = [0, a, b, (a + b) >> 1, paeth(a, b, c)][f];
      raw[y * (stride + 1) + 1 + x] = (v - pred) & 0xff;
    }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = depth; ihdr[9] = type; ihdr[12] = interlace;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), ...(plte ? [chunk('PLTE', plte)] : []), ...(trns ? [chunk('tRNS', trns)] : []),
    chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const rand = (n, seed = 7) => { const a = new Uint8Array(n); let s = seed; for (let i = 0; i < n; i++) { s = (s * 1103515245 + 12345) >>> 0; a[i] = s >>> 24; } return a; };

test('RGBA encode → decode round trip keeps every byte', async () => {
  const width = 37, height = 11, data = new Uint8ClampedArray(rand(width * height * 4));
  const png = await encodePng({ width, height, data });
  const back = await decodePng(png);
  assert.equal(back.width, width); assert.equal(back.height, height);
  assert.deepEqual([...back.data], [...data]);
  assert.equal(await sha256Hex(back.data), await sha256Hex(data));
});

test('all five filters and colour types 0/2/3/4/6 decode to the same RGBA', async () => {
  const width = 9, height = 10;
  for (const type of [0, 2, 3, 4, 6]) {
    const bpp = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
    const pixels = rand(width * height * bpp, type + 3);
    let plte;
    if (type === 3) { plte = rand(256 * 3, 99); for (let i = 0; i < pixels.length; i++) pixels[i] %= 256; }
    const expect = await decodePng(makePng({ width, height, type, pixels, filters: [0], plte }));
    for (const f of [1, 2, 3, 4]) {
      const got = await decodePng(makePng({ width, height, type, pixels, filters: [f, (f + 1) % 5], plte }));
      assert.deepEqual([...got.data], [...expect.data], `type ${type} filter ${f}`);
    }
    // 첫 픽셀이 형식대로 RGBA 가 됐는지
    const p = expect.data;
    if (type === 0) assert.deepEqual([...p.slice(0, 4)], [pixels[0], pixels[0], pixels[0], 255]);
    if (type === 2) assert.deepEqual([...p.slice(0, 4)], [pixels[0], pixels[1], pixels[2], 255]);
    if (type === 3) assert.deepEqual([...p.slice(0, 4)], [plte[pixels[0] * 3], plte[pixels[0] * 3 + 1], plte[pixels[0] * 3 + 2], 255]);
    if (type === 4) assert.deepEqual([...p.slice(0, 4)], [pixels[0], pixels[0], pixels[0], pixels[1]]);
    if (type === 6) assert.deepEqual([...p.slice(0, 4)], [...pixels.slice(0, 4)]);
  }
});

test('palette tRNS alpha is applied', async () => {
  const png = makePng({ width: 2, height: 1, type: 3, pixels: Uint8Array.from([0, 1]), filters: [0], plte: Uint8Array.from([255, 0, 0, 0, 255, 0]), trns: Uint8Array.from([0, 128]) });
  assert.deepEqual([...(await decodePng(png)).data], [255, 0, 0, 0, 0, 255, 0, 128]);
});

test('interlaced, 16-bit, truncated and non-PNG input are rejected with a clear error', async () => {
  const pixels = rand(4 * 4 * 4);
  await assert.rejects(decodePng(makePng({ width: 4, height: 4, type: 6, pixels, filters: [0], interlace: 1 })), (e) => e instanceof PngError && /interlace/.test(e.message));
  await assert.rejects(decodePng(makePng({ width: 2, height: 4, type: 6, pixels, filters: [0], depth: 16 })), (e) => e instanceof PngError && /16bit/.test(e.message));
  const ok = makePng({ width: 4, height: 4, type: 6, pixels, filters: [0] });
  await assert.rejects(decodePng(ok.subarray(0, ok.length - 20)), PngError);
  await assert.rejects(decodePng(new TextEncoder().encode('GIF89a not a png')), PngError);
  const bad = Buffer.from(ok); bad[bad.length - 30] ^= 0xff; // IDAT 안쪽을 깨뜨림 → CRC
  await assert.rejects(decodePng(bad), PngError);
});

test('shared template and stock PNGs decode to the raw RGBA hashes in the manifest', async () => {
  const T = await template();
  const M = sharedJson('templates/seoul-car.v1.json');
  assert.equal(T.masks.body.rawRgbaSha256, M.assets.bodyMask.rawRgbaSha256);
  assert.equal(T.masks.secondary.rawRgbaSha256, M.assets.secondaryMask.rawRgbaSha256);
  assert.equal(T.masks.protected.rawRgbaSha256, M.assets.protectedMask.rawRgbaSha256);
  assert.equal(T.base.rawRgbaSha256, M.assets.baseImage.rawRgbaSha256);
  for (const s of sharedJson('stock-decals.v1.json').items) {
    const img = T.stock.get(s.stockId);
    assert.equal(img.rawRgbaSha256, s.rawRgbaSha256, s.stockId);
    assert.equal(img.width, s.width); assert.equal(img.height, s.height); assert.equal(img.tint, s.tint);
  }
});

test('a template asset whose pixels differ from the manifest fails loudly', async () => {
  const tamper = async (url) => {
    const bytes = await fsBytes(url);
    if (!String(url).endsWith('star-01.png')) return bytes;
    const img = await decodePng(bytes); img.data[0] ^= 1;
    return encodePng(img);
  };
  await assert.rejects(loadTemplate({ loadBytes: tamper }), (e) => e instanceof AssetIntegrityError && e.asset === 'star-01');
});

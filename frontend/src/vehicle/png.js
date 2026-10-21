// ============================================================
//  PNG 읽기·쓰기 (차량 꾸미기)
//  - 합성·해시 비교는 브라우저마다 다른 Canvas 디코딩을 믿지 않고 여기서 직접 푼다
//  - 읽기: 8bit · color type 0/2/3/4/6 · 필터 5종 · tRNS. interlace·16bit 는 분명한 오류로 거절
//  - 쓰기: RGBA 8bit, 필터 0, metadata 없음 (서버가 다시 decode 해서 raw RGBA 해시를 본다)
//  - DecompressionStream/CompressionStream('deflate') 은 브라우저·Node 20+ 에 다 있다
// ============================================================

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(bytes, start, end) {
  let c = 0xffffffff;
  for (let i = start; i < end; i++) c = CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export class PngError extends Error {
  constructor(message) { super(message); this.name = 'PngError'; this.code = 'UNSUPPORTED_IMAGE'; }
}

async function pipe(bytes, stream) {
  const out = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}
const inflate = (bytes) => pipe(bytes, new DecompressionStream('deflate'));
const deflate = (bytes) => pipe(bytes, new CompressionStream('deflate'));

const toBytes = (input) => (input instanceof Uint8Array ? input
  : ArrayBuffer.isView(input) ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
    : new Uint8Array(input));

// 색 형식별 한 픽셀 바이트 수
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

/**
 * PNG 바이트 → { width, height, data: Uint8ClampedArray(RGBA, straight alpha) }
 * 깨진 파일·지원하지 않는 형식은 PngError (code UNSUPPORTED_IMAGE)
 */
export async function decodePng(input) {
  const b = toBytes(input);
  if (b.length < 8 || SIGNATURE.some((v, i) => b[i] !== v)) throw new PngError('PNG 파일이 아니에요');
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let width = 0, height = 0, depth = 0, type = -1, palette = null, trns = null, ended = false;
  const idat = [];
  for (let o = 8; o < b.length;) {
    if (o + 12 > b.length) throw new PngError('PNG 가 중간에 잘렸어요');
    const len = dv.getUint32(o), name = String.fromCharCode(b[o + 4], b[o + 5], b[o + 6], b[o + 7]);
    if (o + 12 + len > b.length) throw new PngError('PNG 가 중간에 잘렸어요');
    if (crc32(b, o + 4, o + 8 + len) !== dv.getUint32(o + 8 + len)) throw new PngError(`PNG ${name} 조각의 CRC 가 맞지 않아요`);
    const body = b.subarray(o + 8, o + 8 + len);
    if (name === 'IHDR') {
      width = dv.getUint32(o + 8); height = dv.getUint32(o + 12); depth = body[8]; type = body[9];
      if (body[10] !== 0 || body[11] !== 0) throw new PngError('PNG 압축·필터 방식이 표준이 아니에요');
      if (body[12] !== 0) throw new PngError('interlace(Adam7) PNG 는 지원하지 않아요');
      if (depth !== 8) throw new PngError(`${depth}bit PNG 는 지원하지 않아요 (8bit 만)`);
      if (!(type in CHANNELS)) throw new PngError(`PNG color type ${type} 은 지원하지 않아요`);
      if (!width || !height) throw new PngError('PNG 크기가 0 이에요');
    } else if (name === 'PLTE') palette = body.slice();
    else if (name === 'tRNS') trns = body.slice();
    else if (name === 'IDAT') idat.push(body);
    else if (name === 'IEND') { ended = true; break; }
    o += 12 + len;
  }
  if (!width) throw new PngError('PNG 머리(IHDR)가 없어요');
  if (!ended || !idat.length) throw new PngError('PNG 가 중간에 잘렸어요');
  if (type === 3 && !palette) throw new PngError('팔레트 PNG 에 PLTE 가 없어요');

  const joined = new Uint8Array(idat.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of idat) { joined.set(c, at); at += c.length; }
  let raw;
  try { raw = await inflate(joined); } catch { throw new PngError('PNG 압축을 풀지 못했어요'); }

  const bpp = CHANNELS[type], stride = width * bpp;
  if (raw.length < (stride + 1) * height) throw new PngError('PNG 픽셀 데이터가 모자라요');
  const px = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)], src = y * (stride + 1) + 1, dst = y * stride, up = dst - stride;
    for (let x = 0; x < stride; x++) {
      const v = raw[src + x];
      const a = x >= bpp ? px[dst + x - bpp] : 0, u = y > 0 ? px[up + x] : 0, c = x >= bpp && y > 0 ? px[up + x - bpp] : 0;
      let out;
      switch (f) {
        case 0: out = v; break;
        case 1: out = v + a; break;
        case 2: out = v + u; break;
        case 3: out = v + ((a + u) >> 1); break;
        case 4: { const p = a + u - c, pa = Math.abs(p - a), pb = Math.abs(p - u), pc = Math.abs(p - c); out = v + (pa <= pb && pa <= pc ? a : pb <= pc ? u : c); break; }
        default: throw new PngError(`PNG 필터 ${f} 은 알 수 없어요`);
      }
      px[dst + x] = out & 0xff;
    }
  }

  const data = new Uint8ClampedArray(width * height * 4);
  const n = width * height;
  const key = trns && trns.length >= 2 ? (type === 0 ? [trns[1]] : type === 2 && trns.length >= 6 ? [trns[1], trns[3], trns[5]] : null) : null;
  for (let i = 0; i < n; i++) {
    let r, g, bl, al = 255;
    if (type === 0) { r = g = bl = px[i]; if (key && px[i] === key[0]) al = 0; }
    else if (type === 2) { r = px[i * 3]; g = px[i * 3 + 1]; bl = px[i * 3 + 2]; if (key && r === key[0] && g === key[1] && bl === key[2]) al = 0; }
    else if (type === 3) {
      const k = px[i];
      if (k * 3 + 2 >= palette.length) throw new PngError('팔레트 범위를 넘는 색이 있어요');
      r = palette[k * 3]; g = palette[k * 3 + 1]; bl = palette[k * 3 + 2]; al = trns && k < trns.length ? trns[k] : 255;
    } else if (type === 4) { r = g = bl = px[i * 2]; al = px[i * 2 + 1]; }
    else { r = px[i * 4]; g = px[i * 4 + 1]; bl = px[i * 4 + 2]; al = px[i * 4 + 3]; }
    data[i * 4] = r; data[i * 4 + 1] = g; data[i * 4 + 2] = bl; data[i * 4 + 3] = al;
  }
  return { width, height, data };
}

function chunk(name, body) {
  const out = new Uint8Array(12 + body.length), dv = new DataView(out.buffer);
  dv.setUint32(0, body.length);
  for (let i = 0; i < 4; i++) out[4 + i] = name.charCodeAt(i);
  out.set(body, 8);
  dv.setUint32(8 + body.length, crc32(out, 4, 8 + body.length));
  return out;
}

/** { width, height, data(RGBA) } → PNG 바이트 (Uint8Array) */
export async function encodePng({ width, height, data }) {
  if (data.length !== width * height * 4) throw new PngError('RGBA 크기가 맞지 않아요');
  const ihdr = new Uint8Array(13), dv = new DataView(ihdr.buffer);
  dv.setUint32(0, width); dv.setUint32(4, height); ihdr[8] = 8; ihdr[9] = 6;
  const stride = width * 4, raw = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++) raw.set(data.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  const parts = [Uint8Array.from(SIGNATURE), chunk('IHDR', ihdr), chunk('IDAT', await deflate(raw)), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/** 바이트의 SHA-256 (소문자 hex). raw RGBA 해시도 이것으로 본다 */
export async function sha256Hex(bytes) {
  const view = toBytes(bytes);
  const hash = await crypto.subtle.digest('SHA-256', view);
  return [...new Uint8Array(hash)].map((v) => v.toString(16).padStart(2, '0')).join('');
}

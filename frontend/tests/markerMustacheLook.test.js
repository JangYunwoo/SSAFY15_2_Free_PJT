import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { readFileSync, existsSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

// 캐릭터 얼굴 캔버스 흉내 (node 에는 DOM 이 없음)
const ctx2d = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {}, width: 1 })), set: (o, k, v) => { o[k] = v; return true; } });
globalThis.document ??= { createElement: () => ({ style: {}, width: 0, height: 0, getContext: () => ctx2d }) };
const { Avatar, defaultLook, PNG_SIZE, pngFaceAt } = await import('../src/game/character.js');
const { CUSTOM_ITEMS, wearPatch } = await import('../src/data/customization.js');

const look = (patch) => ({ ...defaultLook(), gender: 'f', hairStyle: 'bob', ...patch });
const FILE = new URL('../public/textures/face-mustache-marker.png', import.meta.url);
// 8비트 RGBA PNG 풀기 (줄마다 필터 0~4 되돌림) → 알파 채널
function pngAlpha(file) {
  const b = readFileSync(file), W = b.readUInt32BE(16), H = b.readUInt32BE(20), idat = [];
  for (let o = 8; o < b.length;) { const n = b.readUInt32BE(o), t = b.toString('ascii', o + 4, o + 8); if (t === 'IDAT') idat.push(b.subarray(o + 8, o + 8 + n)); o += n + 12; }
  const raw = inflateSync(Buffer.concat(idat)), px = Buffer.alloc(W * H * 4), S = W * 4;
  for (let y = 0; y < H; y++) {
    const f = raw[y * (S + 1)], src = raw.subarray(y * (S + 1) + 1, (y + 1) * (S + 1)), row = px.subarray(y * S, (y + 1) * S), up = y ? px.subarray((y - 1) * S, y * S) : Buffer.alloc(S);
    for (let i = 0; i < S; i++) {
      const a = i >= 4 ? row[i - 4] : 0, c = i >= 4 ? up[i - 4] : 0, u = up[i];
      const p = a + u - c, pa = Math.abs(p - a), pb = Math.abs(p - u), pc = Math.abs(p - c);
      row[i] = (src[i] + [0, a, u, (a + u) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? u : c][f]) & 255;
    }
  }
  return (x, y) => px[(Math.round(y) * W + Math.round(x)) * 4 + 3];
}
// 머리 위 (x, y) 칸 → 수염 그림 (턱까지 덮는 얼굴 좌표) 의 알파
const alphaAt = (() => { const a = existsSync(FILE) ? pngAlpha(FILE) : () => NaN; return (x, y) => { const [px, py] = pngFaceAt(x, y, PNG_SIZE, PNG_SIZE, true); return a(px, py); }; })();

test('동글 마커 수염: 얼굴 꾸밈 (반창고와 같은 부위) · 개별 판매 · 반창고류 가격 · 그림 PNG 1024×1024 RGBA', () => {
  const it = CUSTOM_ITEMS.mustache_marker;
  assert.equal(it?.slot, 'faceDeco');
  assert.equal(it.kind, CUSTOM_ITEMS.bandage_nose.kind, '반창고와 같은 상점 칸');
  assert.equal(it.name, '동글 마커 수염');
  assert.ok(it.price >= 100 && it.price <= 180 && !it.reward && !('rarity' in it));
  assert.ok(existsSync(FILE));
  const b = readFileSync(FILE);
  assert.deepEqual([b.readUInt32BE(16), b.readUInt32BE(20), b[24], b[25]], [PNG_SIZE, PNG_SIZE, 8, 6], '1024×1024 · 8비트 RGBA');
});

test('반창고와 같은 부위라 하나만 · 안경 · 헤어와는 같이', () => {
  assert.deepEqual(wearPatch('faceDeco', 'mustache_marker'), { faceDeco: 'mustache_marker' });
  const av = new Avatar(look({ faceDeco: 'mustache_marker', faceAcc: 'glasses_round', hairStyle: 'long' }));
  const decos = av.meshes.filter((m) => m.userData.part === 'faceDeco');
  assert.equal(decos.length, 1);
  assert.equal(decos[0].parent, av.joints.head, '얼굴 위 (머리 관절)');
  assert.equal(decos[0].material.depthWrite, false, '얼굴 그림 위 한 겹 (안경 · 헤어가 가림)');
  assert.ok(av.meshes.some((m) => m.userData.part === 'faceAcc'));
  assert.ok(new Avatar({ ...look({ faceDeco: 'mustache_marker' }), type: 'cat' }).meshes.some((m) => m.userData.part === 'faceDeco'), '동물도 얼굴 앞에');
});

test('수염 곡면은 반창고보다 턱 쪽으로 더 내려옴 (고리 아랫선이 함박 입 아래로)', () => {
  const low = (faceDeco) => { const av = new Avatar(look({ faceDeco })); const m = av.meshes.find((x) => x.userData.part === 'faceDeco'); m.geometry.computeBoundingBox(); return m.geometry.boundingBox.min.y; };
  assert.ok(low('mustache_marker') < low('bandage_nose') - 0.05);
});

test('테두리 선만: 코 (가장 큰 산호빛 코 아래 끝 -2.1) · 모든 입 파츠 자리는 투명 · 고리 위 · 옆 · 아래는 진한 선 · 아랫선이 더 굵음', () => {
  // 입 파츠가 닿는 끝 (입 가운데 (0, -2.8) 기준): 함박 입꼬리 · 아랫선 · 물결 · 냥냥 끝 · 벌린 입 아래 · 코
  const clear = [[0, -2.8], [1.2, -2.52], [-1.2, -2.52], [0, -4.38], [0.9, -3.9], [-0.9, -3.9], [1.15, -2.95], [-1.15, -2.95], [0.96, -2.65], [0, -3.42], [0, -1.8], [0, -2.1], [0.3, -2.05], [-0.3, -2.05]];
  for (const [x, y] of clear) assert.ok(alphaAt(x, y) < 8, `(${x}, ${y}) 투명 (번짐 끝자락도 3% 미만)`);
  for (const [x, y] of [[0, -2.3], [0, -4.7], [1.55, -2.98], [-1.55, -2.98]]) assert.ok(alphaAt(x, y) > 200, `(${x}, ${y}) 선`);
  const thick = (y0, y1) => { let n = 0; for (let y = y0; y >= y1; y -= 0.005) if (alphaAt(0, y) > 128) n++; return n * 0.005; };
  assert.ok(thick(-4.4, -5.0) > thick(-2.0, -2.6) * 1.2, '아랫선이 위보다 굵게');
});

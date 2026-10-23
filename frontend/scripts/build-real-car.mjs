// ============================================================
//  오픈소스 차 모델 → 섬 차종 차체 GLB (실제 차 모델 시범: 스포츠카 1대)
//    node scripts/build-real-car.mjs
//  원본: Kenney Car Kit 3.1 `sedan-sports.glb` (CC0, assets/vehicles/sources/kenney-car-kit/)
//  원본은 메시 6개(차체 · 스포일러 · 바퀴 4) · 재질 1개(colormap 팔레트 텍스처)라 그대로는 색을 못 바꾼다.
//  이 스크립트가 하는 일:
//   1. 차 좌표로 (m, 앞 +z, 위 +y, 바닥 y=0) · 차종 크기(TARGET)에 맞게 늘림
//   2. 바퀴 4개는 버림: 섬은 템플릿 바퀴(등급 휠 · 굴림 · 조향)를 쓴다. 바퀴 자리 · 반지름은 extras 로 남김
//   3. 삼각형마다 팔레트 색을 읽어 칠할 자리로 나눔 → 메시 이름 = meshTag
//        body(차체색) · secondary(보조색: 아래 차체) · trim(검은 몰딩 · 휠하우스) · glass · light-head · light-tail
//   4. 텍스처 없이 자리별 단색 재질로 씀 (섬 툰 재질로 바꿀 때 텍스처가 필요 없음)
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readGlb, readPng, writeGlb } from './real-car-glb.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SRC = path.join(ROOT, 'assets/vehicles/sources/kenney-car-kit');
const OUT = path.join(ROOT, 'frontend/public/models/vehicles/sports-coupe.glb');

// 섬 스포츠카 차체 크기 (바퀴 포함 길이 · 차체 폭) · 높이는 바퀴가 휠하우스에 맞게 약간 줄임
const TARGET = { length: 2.66, width: 1.5, heightScale: 0.95 };
const TIRE_WIDTH = 0.24; // car.js makeWheel 타이어 폭

const { meshes } = readGlb(fs.readFileSync(path.join(SRC, 'sedan-sports.glb')));
const png = readPng(fs.readFileSync(path.join(SRC, 'colormap.png')));

// ---- 1. 크기 ----
const PARTS = ['body', 'spoiler'], WHEELS = ['wheel-front-left', 'wheel-front-right', 'wheel-back-left', 'wheel-back-right'];
const box = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
for (const name of PARTS) {
  const m = meshes.get(name);
  for (let i = 0; i < m.positions.length; i++) {
    const v = m.positions[i] + m.translation[i % 3];
    box.min[i % 3] = Math.min(box.min[i % 3], v); box.max[i % 3] = Math.max(box.max[i % 3], v);
  }
}
const S = [TARGET.width / (box.max[0] - box.min[0]), TARGET.heightScale, TARGET.length / (box.max[2] - box.min[2])];
const cx = (box.min[0] + box.max[0]) / 2, cz = (box.min[2] + box.max[2]) / 2;
const place = (x, y, z) => [(x - cx) * S[0], y * S[1], (z - cz) * S[2]];

// 바퀴 자리: 원본 바퀴 메시의 상자 → 반지름 · 가운데. 템플릿 타이어 바깥면이 원본 타이어 바깥면에 오게 x 를 정함
const wheelBox = (name) => {
  const m = meshes.get(name), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < m.positions.length; i++) { const v = m.positions[i] + m.translation[i % 3]; lo[i % 3] = Math.min(lo[i % 3], v); hi[i % 3] = Math.max(hi[i % 3], v); }
  return { lo: place(...lo), hi: place(...hi) };
};
const wb = WHEELS.map(wheelBox);
const r3 = (v) => Math.round(v * 1000) / 1000;
const wheelRadius = r3((wb[0].hi[1] - wb[0].lo[1]) / 2);
const wheelX = r3(Math.max(...wb.map((w) => Math.max(Math.abs(w.lo[0]), Math.abs(w.hi[0])))) - TIRE_WIDTH / 2);
const wheelZ = [r3((wb[0].lo[2] + wb[0].hi[2]) / 2), r3((wb[2].lo[2] + wb[2].hi[2]) / 2)];

// ---- 3. 칠할 자리 (팔레트 색 · 위치) ----
const hsl = ([r, g, b]) => {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s, l };
};
function slotOf(rgb, y) {
  const { h, s, l } = hsl(rgb);
  if (h > 38 && h < 60 && s > 0.6) return 'light-head';          // 노란 전조등
  if (s > 0.45 && (h < 20 || h > 340)) {
    if (rgb[1] / rgb[0] < 0.36) return 'light-tail';              // 더 붉은 후미등
    return 'body';                                                // 주황 차체 (원본 칠)
  }
  if (l > 0.8 && y > 0.45) return 'glass';                        // 창 (밝은 하늘색 · 흰색)
  if (l < 0.3) return 'trim';                                     // 검은 몰딩 · 휠하우스 안쪽
  return 'secondary';                                             // 회청색 아래 차체 · 범퍼 끝
}
const texel = (u, v) => {
  const x = Math.min(png.width - 1, Math.max(0, Math.floor(u * png.width))), y = Math.min(png.height - 1, Math.max(0, Math.floor(v * png.height)));
  const o = (y * png.width + x) * 4;
  return [png.data[o] / 255, png.data[o + 1] / 255, png.data[o + 2] / 255];
};

// slot → { positions, normals, indices, colorSum, n }
const slots = new Map();
const slot = (name) => {
  if (!slots.has(name)) slots.set(name, { positions: [], normals: [], indices: [], remap: new Map(), color: [0, 0, 0], n: 0 });
  return slots.get(name);
};
for (const name of PARTS) {
  const m = meshes.get(name), t = m.translation;
  for (let k = 0; k < m.indices.length; k += 3) {
    const tri = [m.indices[k], m.indices[k + 1], m.indices[k + 2]];
    let u = 0, v = 0, y = 0;
    for (const i of tri) { u += m.uvs[i * 2] / 3; v += m.uvs[i * 2 + 1] / 3; y += (m.positions[i * 3 + 1] + t[1]) / 3; }
    const rgb = texel(u, v), s = slot(slotOf(rgb, y));
    s.color = s.color.map((c, j) => c + rgb[j]); s.n++;
    for (const i of tri) {
      const key = `${name}:${i}`;
      let j = s.remap.get(key);
      if (j === undefined) {
        j = s.positions.length / 3; s.remap.set(key, j);
        s.positions.push(...place(m.positions[i * 3] + t[0], m.positions[i * 3 + 1] + t[1], m.positions[i * 3 + 2] + t[2]));
        // 늘린 만큼 법선은 반대로 (역전치) 후 정규화
        const nx = m.normals[i * 3] / S[0], ny = m.normals[i * 3 + 1] / S[1], nz = m.normals[i * 3 + 2] / S[2], nl = Math.hypot(nx, ny, nz) || 1;
        s.normals.push(nx / nl, ny / nl, nz / nl);
      }
      s.indices.push(j);
    }
  }
}

// ---- 4. 쓰기 ----
const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const order = ['body', 'secondary', 'trim', 'glass', 'light-head', 'light-tail'].filter((n) => slots.has(n));
const materials = order.map((n) => ({ name: n, color: slots.get(n).color.map((c) => r3(srgbToLinear(c / slots.get(n).n))) }));
const out = order.map((n, i) => {
  const s = slots.get(n);
  return { name: n, material: i, positions: new Float32Array(s.positions), normals: new Float32Array(s.normals), indices: new Uint16Array(s.indices) };
});
const all = out.flatMap((m) => [...m.positions]);
const height = r3(Math.max(...all.filter((_, i) => i % 3 === 1)));
const extras = {
  seoulislandVehicle: {
    wheels: 'template',
    source: 'Kenney Car Kit 3.1 sedan-sports (CC0)',
    chassis: { look: { length: TARGET.length, width: TARGET.width, height }, wheelRadius, wheelX, wheelZ },
  },
};
fs.mkdirSync(path.dirname(OUT), { recursive: true });
const glb = writeGlb({ meshes: out, materials, extras });
fs.writeFileSync(OUT, glb);
console.log(`${path.relative(ROOT, OUT)}: ${glb.length} bytes`);
for (const m of out) console.log(`  ${m.name.padEnd(10)} ${m.indices.length / 3} triangles`);
console.log('  chassis', JSON.stringify(extras.seoulislandVehicle.chassis));

// ============================================================
//  오픈소스 차 모델 → 섬 차종 차체 GLB (실제 차 모델 차체)
//    node scripts/build-real-car.mjs            (전부)
//    node scripts/build-real-car.mjs silver-gt  (하나만)
//  원본: assets/vehicles/sources/ (Kenney Car Kit CC0 · Poly Pizza CC0/CC-BY, 출처는 public/models/vehicles/CREDITS.md)
//  모델마다 하는 일:
//   1. 차 좌표로 (m, 앞 +z, 위 +y, 바닥 y=0 = 바퀴 아래) · 길이를 TARGET 에 맞춰 한 배율, 폭은 섬 차처럼 조금 넓힘(최대 1.25배)
//   2. 바퀴는 버림: 섬은 템플릿 바퀴(등급 휠 · 굴림 · 조향)를 쓴다. 원본 바퀴 자리 · 반지름은 extras 로 남김
//   3. 삼각형을 칠할 자리로 나눔 → 메시 이름 = 자리
//        body(차체색) · secondary(보조색) · trim(검은 몰딩) · glass · light-head · light-tail
//      재질이 자리별로 나뉜 모델은 재질 이름 표(materials)로, 팔레트 텍스처 하나인 모델(Kenney)은 텍스처 색으로
//   4. 텍스처 없이 자리별 단색 재질로 씀 (섬 툰 재질로 바꿀 때 텍스처가 필요 없음)
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readGlb, readPng, writeGlb } from './real-car-glb.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SRC = path.join(ROOT, 'assets/vehicles/sources');
const OUT = path.join(ROOT, 'frontend/public/models/vehicles');

const TARGET = { length: 2.66, width: 1.5 }; // 기본 차체 길이 · 폭 = 섬 스포츠카 (공통 상한 2.70 × 1.74 안) · 모델마다 target 으로 바꿈
const MAX_STRETCH = 1.25;                    // 폭만 넓히는 한도 (실제 차 비율이 너무 무너지지 않게)
const TIRE_WIDTH = 0.24;                     // car.js makeWheel 타이어 폭

// ---- Kenney 팔레트 색 → 자리 ----
const hsl = ([r, g, b]) => {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s, l };
};
function kenneySlot(rgb, y) {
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

// ---- 텍스처 한 장 로드스터(Poly by Google Convertible) 색 → 자리 ----
function roadsterSlot(rgb) {
  const { h, s, l } = hsl(rgb);
  if (s > 0.35 && (h < 15 || h > 330)) return 'body';             // 빨간 차체
  if (h > 40 && h < 65 && s > 0.5) return 'light-head';           // 노란 등
  if (l > 0.82) return 'light-head';                              // 흰 등 · 은색 전조등
  if (l > 0.6) return 'secondary';                                // 밝은 회색 (범퍼 · 휠캡 자리)
  return 'trim';                                                  // 검정 · 회색 실내 · 몰딩
}

// ---- 모델 목록 ----
//  front: 원본에서 차 앞이 보는 방향 · wheel(prim, box): 버릴 바퀴 조각인지 · materials: 재질 이름 → 자리
//  heightScale: 길이 배율에 곱하는 높이 배율 (바퀴가 휠하우스에 맞게) · target: 차체 길이 · 폭 (차종 외형 상자 안)
//  palette: 팔레트 PNG 경로 또는 'embedded' (GLB 안 첫 이미지) · paletteSlot: 그 색 → 자리 (materials 에 있는 재질은 표가 먼저)
const MODELS = {
  'sports-coupe': {
    src: 'kenney-car-kit/sedan-sports.glb', palette: 'kenney-car-kit/colormap.png', front: '+z', heightScale: 0.91,
    wheel: (p) => p.node.startsWith('wheel-'),
    source: 'Kenney Car Kit 3.1 sedan-sports (CC0)',
  },
  'silver-gt': {
    src: 'poly-pizza/sports-car-quaternius.glb', front: '+z',
    wheel: (p) => /Wheel/.test(p.node),
    materials: { White: 'body', Windows: 'glass', Grey: 'trim', Headlights: 'light-head', TailLights: 'light-tail', Black: 'trim' },
    source: 'Quaternius "Sports Car" (CC0) · poly.pizza/m/1mkmFkAz5v',
  },
  'rosso-v12': {
    src: 'poly-pizza/red-car-j-toastie.glb', front: '-z',
    wheel: (p) => /Wheel/.test(p.node),
    materials: { 'Material.001': 'body', 'Material.004': 'secondary', 'Material.005': 'trim', 'Material.006': 'glass' },
    source: 'J-Toastie "Red Car" (CC-BY 3.0) · poly.pizza/m/dVLJ5CjB0h',
  },
  'volt-wedge': {
    src: 'poly-pizza/80s-car-nick-ladd.glb', front: '-z',
    // 노드 이름이 없는 모델: 차 아래 양옆(|x| > 0.2)에 있는 둥근 조각 = 타이어 · 휠
    wheel: (p, b) => Math.abs((b.min[0] + b.max[0]) / 2) > 0.2 && b.max[1] <= 0.03 && b.min[1] < -0.12,
    materials: { mat2: 'body', mat1: 'body', mat23: 'trim', mat17: 'trim', mat22: 'trim', mat25: 'light-head', mat14: 'light-tail', mat8: 'light-tail', mat15: 'secondary' },
    source: 'Nick Ladd "80s Car" (CC-BY 3.0) · poly.pizza/m/7tPSW5UYD20',
  },
  // ---- 일상 차 (차종 기본 차체 · realCars CLASS_DEFAULT) ----
  'city-sedan': {
    src: 'poly-pizza/sedan-quaternius.glb', front: '+z', target: { length: 2.66, width: 1.5 },
    wheel: (p) => /Wheel/.test(p.node),
    materials: { Blue: 'body', Windows: 'glass', Black: 'trim', Grey: 'trim', Headlights: 'light-head', TailLights: 'light-tail' },
    source: 'Quaternius "Car" (CC0) · poly.pizza/m/Cz6yDaUcM9',
  },
  'city-hatch': {
    src: 'poly-pizza/hatchback-quaternius.glb', front: '+z', target: { length: 2.26, width: 1.46 },
    wheel: (p) => /Wheel/.test(p.node),
    materials: { LightBlue: 'body', Windows: 'glass', Black: 'trim', Grey: 'trim', Headlights: 'light-head', TailLights: 'light-tail', 'Material.007': 'secondary' },
    source: 'Quaternius "Car" (CC0) · poly.pizza/m/unqqkULtRU',
  },
  'city-suv': {
    src: 'poly-pizza/suv-quaternius.glb', front: '+z', target: { length: 2.62, width: 1.56 },
    wheel: (p) => /Wheel/.test(p.node),
    materials: { White: 'body', Windows: 'glass', Black: 'trim', Grey: 'trim', Headlights: 'light-head', TailLights: 'light-tail' },
    source: 'Quaternius "SUV" (CC0) · poly.pizza/m/xsMtZhBkxL',
  },
  'city-roadster': {
    src: 'poly-pizza/convertible-poly-by-google.glb', front: '+z', target: { length: 2.62, width: 1.5 },
    wheel: (p) => /^Wheel/.test(p.node), palette: 'embedded', paletteSlot: roadsterSlot,
    materials: { lambert6SG: 'glass' },
    source: 'Poly by Google "Convertible" (CC-BY 3.0) · poly.pizza/m/4P4buLkUIjH',
  },
};

const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const r3 = (v) => Math.round(v * 1000) / 1000;
const ORDER = ['body', 'secondary', 'trim', 'glass', 'light-head', 'light-tail'];

function boxOf(positions) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) { min[i % 3] = Math.min(min[i % 3], positions[i]); max[i % 3] = Math.max(max[i % 3], positions[i]); }
  return { min, max };
}

function build(name, cfg) {
  const { json, prims, image } = readGlb(fs.readFileSync(path.join(SRC, cfg.src)));
  const png = cfg.palette === 'embedded' ? readPng(image(0)) : cfg.palette ? readPng(fs.readFileSync(path.join(SRC, cfg.palette))) : null;
  const T = cfg.target ?? TARGET, paletteSlot = cfg.paletteSlot ?? kenneySlot;
  // 앞이 -z 인 원본은 y 축으로 반 바퀴 (x · z 부호를 뒤집음)
  const flip = cfg.front === '-z' ? -1 : 1;
  for (const p of prims) for (let i = 0; i < p.positions.length; i += 3) { p.positions[i] *= flip; p.positions[i + 2] *= flip; p.normals[i] *= flip; p.normals[i + 2] *= flip; }
  const wheels = [], body = [];
  for (const p of prims) (cfg.wheel(p, boxOf(p.positions)) ? wheels : body).push(p);
  if (!wheels.length) throw new Error(`${name}: 바퀴 조각을 못 찾았어요`);

  // ---- 1. 크기 ----
  const bb = boxOf(body.flatMap((p) => [...p.positions])), wbAll = boxOf(wheels.flatMap((p) => [...p.positions]));
  const k = T.length / (bb.max[2] - bb.min[2]);
  const S = [k * Math.min(MAX_STRETCH, Math.max(1, T.width / ((bb.max[0] - bb.min[0]) * k))), k * (cfg.heightScale ?? 1), k];
  const cx = (bb.min[0] + bb.max[0]) / 2, cz = (bb.min[2] + bb.max[2]) / 2, gy = wbAll.min[1];
  const place = (x, y, z) => [(x - cx) * S[0], (y - gy) * S[1], (z - cz) * S[2]];

  // 바퀴 자리: 바퀴 정점을 (좌우, 앞뒤) 네 칸으로 나눠 칸마다 상자 → 반지름 · 가운데. 템플릿 타이어 바깥면 = 원본 타이어 바깥면
  const quad = new Map();
  for (const p of wheels) for (let i = 0; i < p.positions.length; i += 3) {
    const v = place(p.positions[i], p.positions[i + 1], p.positions[i + 2]), key = `${Math.sign(v[0])}${Math.sign(v[2])}`;
    const q = quad.get(key) ?? { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
    for (let c = 0; c < 3; c++) { q.min[c] = Math.min(q.min[c], v[c]); q.max[c] = Math.max(q.max[c], v[c]); }
    quad.set(key, q);
  }
  if (quad.size !== 4) throw new Error(`${name}: 바퀴가 네 자리로 안 나뉘어요 (${[...quad.keys()]})`);
  const qs = [...quad.values()], front = qs.filter((q) => q.min[2] + q.max[2] > 0), back = qs.filter((q) => q.min[2] + q.max[2] < 0);
  const avg = (list, f) => list.reduce((s, q) => s + f(q), 0) / list.length;
  const wheelRadius = r3(avg(qs, (q) => (q.max[1] - q.min[1]) / 2));
  const wheelX = r3(avg(qs, (q) => Math.max(Math.abs(q.min[0]), Math.abs(q.max[0]))) - TIRE_WIDTH / 2);
  const wheelZ = [r3(avg(front, (q) => (q.min[2] + q.max[2]) / 2)), r3(avg(back, (q) => (q.min[2] + q.max[2]) / 2))];

  // ---- 3. 칠할 자리 ----
  const texel = (u, v) => {
    const x = Math.min(png.width - 1, Math.max(0, Math.floor(u * png.width))), y = Math.min(png.height - 1, Math.max(0, Math.floor(v * png.height)));
    const o = (y * png.width + x) * 4;
    return [png.data[o] / 255, png.data[o + 1] / 255, png.data[o + 2] / 255];
  };
  const factor = (matName) => {
    const m = json.materials.find((x) => x.name === matName);
    return (m?.pbrMetallicRoughness?.baseColorFactor ?? [1, 1, 1]).slice(0, 3);
  };
  const slots = new Map();
  const slot = (n) => {
    if (!slots.has(n)) slots.set(n, { positions: [], normals: [], indices: [], remap: new Map(), color: [0, 0, 0], n: 0 });
    return slots.get(n);
  };
  body.forEach((p, pi) => {
    for (let t = 0; t < p.indices.length; t += 3) {
      const tri = [p.indices[t], p.indices[t + 1], p.indices[t + 2]];
      let name2, linear;
      if (png && !cfg.materials?.[p.material]) {
        let u = 0, v = 0, y = 0;
        for (const i of tri) { u += p.uvs[i * 2] / 3; v += p.uvs[i * 2 + 1] / 3; y += (p.positions[i * 3 + 1] - gy) / 3; }
        const rgb = texel(u, v);
        name2 = paletteSlot(rgb, y); linear = rgb.map(srgbToLinear);
      } else {
        name2 = cfg.materials[p.material];
        if (!name2) throw new Error(`${name}: 재질 ${p.material} 의 자리가 없어요`);
        linear = factor(p.material);
      }
      const s = slot(name2);
      s.color = s.color.map((c, j) => c + linear[j]); s.n++;
      for (const i of tri) {
        const key = `${pi}:${i}`;
        let j = s.remap.get(key);
        if (j === undefined) {
          j = s.positions.length / 3; s.remap.set(key, j);
          s.positions.push(...place(p.positions[i * 3], p.positions[i * 3 + 1], p.positions[i * 3 + 2]));
          // 늘린 만큼 법선은 반대로 (역전치) 후 정규화
          const nx = p.normals[i * 3] / S[0], ny = p.normals[i * 3 + 1] / S[1], nz = p.normals[i * 3 + 2] / S[2], nl = Math.hypot(nx, ny, nz) || 1;
          s.normals.push(nx / nl, ny / nl, nz / nl);
        }
        s.indices.push(j);
      }
    }
  });
  if (!slots.has('body')) throw new Error(`${name}: 차체색 자리(body)가 없어요`);

  // ---- 4. 쓰기 ----
  const order = ORDER.filter((n) => slots.has(n));
  const materials = order.map((n) => ({ name: n, color: slots.get(n).color.map((c) => r3(c / slots.get(n).n)) }));
  const meshes = order.map((n, i) => {
    const s = slots.get(n), big = s.positions.length / 3 > 65535;
    return { name: n, material: i, positions: new Float32Array(s.positions), normals: new Float32Array(s.normals), indices: big ? new Uint32Array(s.indices) : new Uint16Array(s.indices) };
  });
  const all = boxOf(meshes.flatMap((m) => [...m.positions]));
  const look = { length: r3(all.max[2] - all.min[2]), width: r3(Math.max(all.max[0] - all.min[0], 2 * (wheelX + TIRE_WIDTH / 2))), height: r3(all.max[1]) };
  const chassis = { look, wheelRadius, wheelX, wheelZ };
  const glb = writeGlb({ meshes, materials, extras: { seoulislandVehicle: { wheels: 'template', source: cfg.source, chassis } } });
  const out = path.join(OUT, `${name}.glb`);
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(out, glb);
  console.log(`${path.relative(ROOT, out)}: ${glb.length} bytes · ${meshes.map((m) => `${m.name} ${m.indices.length / 3}`).join(' · ')} tris`);
  console.log(`  chassis ${JSON.stringify(chassis)}`);
}

const only = process.argv[2];
for (const [name, cfg] of Object.entries(MODELS)) if (!only || only === name) build(name, cfg);

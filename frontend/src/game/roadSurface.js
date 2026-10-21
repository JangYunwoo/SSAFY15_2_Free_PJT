import * as THREE from 'three';
import { toonMat, soft } from './toon.js';
import { rng } from './rng.js';
import { NX, NZ, HX, HZ } from './mapConst.js';
import { LANE_COLORS } from './roadMarkings.js';

// ============================================================
//  시멘트 차도 겉면: 땅 그림(1칸 8px)에 픽셀로 칠하지 않고, 땅 위에 따로 그리는 판 하나
//   - 차도 경계: 칸마다 매끈한 차도 값(softField)을 텍스처로 올려 셰이더에서 경계까지 거리를 계산
//     → 어느 거리에서 봐도 가장자리가 계단 없이 매끈하고 선명함 (fwidth 로 1px 안티에일리어싱)
//   - 연석: 경계에서 일정한 폭의 밝은 돌 띠 + 안쪽 배수 홈 그늘
//   - 아스팔트: 세계 좌표로 반복하는 촘촘한 알갱이 무늬 (가까이 가도 흐려지지 않음)
//   - 차선: 땅 그림 해상도로 찾은 차선 자리까지의 거리를 텍스처로 올려 셰이더에서 선을 그음
//     2차선 길 가운데 = 흰 점선 · 큰길 가운데 = 노란 실선 · 큰길 차선 = 흰 점선
//     점선은 선을 따라 잰 길이로 끊어서 굽은 길에서도 일정한 간격
// ============================================================
export const ROAD_THR = 0.45; // 차도 경계 (roadField 값)
const CURB_W = 0.16;      // 연석 폭 (칸)
const GUTTER_W = 0.06;    // 연석 안쪽 배수 홈 그늘 폭 (칸)
const MK_SCALE = 50;      // 차선 거리 텍스처: 값 = 거리(px) × 50 (최대 약 5px)
const MK_R = 3;           // 차선 거리를 재는 반경 (px)
const DASH = 8, GAP = 6;  // 점선: 칠한 길이 · 빈 길이 (px, 1칸 = 8px)

// 그리기용 차도 값: 차도 칸(1)을 가우스로 넓게 흐림
//  대각선 길의 한 칸짜리 계단(칸 경계를 따라 꺾이는 들쭉날쭉)이 곧은 선으로 펴지고, 진짜 굽은 길은 그대로 커브로 남음
//  흐린 값 0.45 선이 곧은 길에서는 칸 경계와 거의 같은 자리 (2칸 폭 길도 가운데 값이 0.6 정도라 끊기지 않음)
export function roadField(isRoad, sigma = 1.2) {
  const R = Math.ceil(sigma * 2.5), w = [];
  for (let i = -R; i <= R; i++) w.push(Math.exp(-(i * i) / (2 * sigma * sigma)));
  const sum = w.reduce((a, b) => a + b, 0);
  const raw = new Float32Array(NX * NZ), tmp = new Float32Array(NX * NZ), out = new Float32Array(NX * NZ);
  for (let k = 0; k < raw.length; k++) raw[k] = isRoad(k) ? 1 : 0;
  for (let z = 0; z < NZ; z++) for (let x = 0; x < NX; x++) {
    let v = 0;
    for (let i = -R; i <= R; i++) v += w[i + R] * raw[z * NX + Math.min(NX - 1, Math.max(0, x + i))];
    tmp[z * NX + x] = v / sum;
  }
  for (let z = 0; z < NZ; z++) for (let x = 0; x < NX; x++) {
    let v = 0;
    for (let i = -R; i <= R; i++) v += w[i + R] * tmp[Math.min(NZ - 1, Math.max(0, z + i)) * NX + x];
    out[z * NX + x] = v / sum;
  }
  return out;
}

// 아스팔트 알갱이 (128 = 그대로, 셰이더에서 ×2)
let SPECK = null;
function speckleTexture() {
  if (SPECK) return SPECK;
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), r = rng(91);
  g.fillStyle = 'rgb(128,128,128)'; g.fillRect(0, 0, S, S);
  const wrap = (fn) => { for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) fn(ox, oy); };
  for (let i = 0; i < 14; i++) { // 아주 옅은 큰 얼룩 (군데군데 색이 살짝 다른 포장)
    const x = r() * S, y = r() * S, rw = 30 + r() * 50, rh = 20 + r() * 30, v = 120 + r() * 16;
    g.fillStyle = `rgba(${v},${v},${v},0.5)`;
    wrap((ox, oy) => { g.beginPath(); g.ellipse(x + ox, y + oy, rw, rh, r() * 3, 0, Math.PI * 2); g.fill(); });
  }
  for (let i = 0; i < 2600; i++) { // 촘촘한 알갱이
    const x = Math.floor(r() * S), y = Math.floor(r() * S), v = r() < 0.5 ? 100 + r() * 18 : 146 + r() * 22;
    g.fillStyle = `rgb(${v | 0},${v | 0},${v | 0})`; g.fillRect(x, y, 1 + (r() < 0.2 ? 1 : 0), 1);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return (SPECK = t);
}

// 차선 픽셀 다듬기: 1~2px 끊긴 틈을 메우고(양쪽 반대편에 차선 픽셀이 있으면 채움), 아주 짧은 조각은 지움
function tidyLine(on, road, W, H, minLen = 10) {
  const out = on.slice();
  const dirs = [[1, 0], [0, 1], [1, 1], [1, -1]];
  for (let pass = 0; pass < 2; pass++) {
    const src = out.slice();
    for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) {
      const i = y * W + x;
      if (src[i] || !road[i]) continue;
      for (const [dx, dy] of dirs) {
        const a = src[i + dy * W + dx] || src[i + 2 * dy * W + 2 * dx], b = src[i - dy * W - dx] || src[i - 2 * dy * W - 2 * dx];
        if (a && b) { out[i] = 1; break; }
      }
    }
  }
  // 조각 크기 세기 (8방향으로 이어진 덩어리)
  const seen = new Uint8Array(W * H);
  for (let s = 0; s < out.length; s++) {
    if (!out[s] || seen[s]) continue;
    const q = [s]; seen[s] = 1;
    for (let h = 0; h < q.length; h++) {
      const i = q[h], x = i % W, y = (i / W) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy, j = Y * W + X;
        if (X >= 0 && Y >= 0 && X < W && Y < H && out[j] && !seen[j]) { seen[j] = 1; q.push(j); }
      }
    }
    if (q.length < minLen) for (const i of q) out[i] = 0;
  }
  return out;
}

// 차선 픽셀 → 선을 따라 잰 길이로 점선 끊기 (끝점에서 출발하는 너비 우선 탐색, 갈림길도 이어서)
function dashPixels(on, W, H) {
  const keep = new Uint8Array(W * H), seen = new Uint8Array(W * H), dist = new Float32Array(W * H);
  const nbr = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [-1, 1, 1.414], [1, -1, 1.414], [-1, -1, 1.414]];
  const neighbors = (i, fn) => { const x = i % W, y = (i / W) | 0; for (const [dx, dy, w] of nbr) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < W && Y < H && on[Y * W + X]) fn(Y * W + X, w); } };
  const flood = (start) => { // 한 덩어리를 훑어 가장 먼 픽셀과 방문 목록
    const q = [start], mark = new Map([[start, 0]]);
    let far = start;
    for (let h = 0; h < q.length; h++) { const i = q[h], d = mark.get(i); if (d > mark.get(far)) far = i; neighbors(i, (j, w) => { if (!mark.has(j)) { mark.set(j, d + w); q.push(j); } }); }
    return { far, mark };
  };
  for (let s = 0; s < on.length; s++) {
    if (!on[s] || seen[s]) continue;
    const { far } = flood(s), { mark } = flood(far); // 한쪽 끝에서 다시 재면 선을 따라 잰 길이
    for (const [i, d] of mark) { seen[i] = 1; dist[i] = d; if (d % (DASH + GAP) < DASH) keep[i] = 1; }
  }
  return keep;
}

// (W×H 땅 그림 픽셀) 차도 픽셀 근처마다 가장 가까운 흰선·노란선 픽셀까지 거리 → RGBA 텍스처 (R 흰선, G 노란선)
function markTexture(white, yellow, road, W, H) {
  const data = new Uint8Array(W * H * 4).fill(255);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    data[i * 4 + 2] = 0; data[i * 4 + 3] = 255;
    if (!road[i]) continue;
    let bw = 1e9, by = 1e9;
    for (let dy = -MK_R; dy <= MK_R; dy++) {
      const Y = y + dy; if (Y < 0 || Y >= H) continue;
      for (let dx = -MK_R; dx <= MK_R; dx++) {
        const X = x + dx; if (X < 0 || X >= W) continue;
        const j = Y * W + X, d2 = dx * dx + dy * dy;
        if (white[j] && d2 < bw) bw = d2;
        if (yellow[j] && d2 < by) by = d2;
      }
    }
    data[i * 4] = Math.min(255, Math.sqrt(bw) * MK_SCALE);
    data[i * 4 + 1] = Math.min(255, Math.sqrt(by) * MK_SCALE);
  }
  const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
  t.magFilter = t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; t.needsUpdate = true;
  return t;
}

// roadField: 칸마다 차도 값 (softField) · marks: 차선을 칠한 땅 그림 픽셀(RGBA) · road: 차도 픽셀 · lanesAt(px, py): 2 또는 4
export function buildRoadSurface(scene, { roadField, marks, road, W, H, lanesAt }) {
  // 차선 픽셀 나누기: 2차선 가운데·큰길 차선 = 흰 점선 / 큰길 가운데 = 노란 실선
  const white = new Uint8Array(W * H), yellow = new Uint8Array(W * H);
  const is = (i, c) => marks[i * 4] === c[0] && marks[i * 4 + 1] === c[1] && marks[i * 4 + 2] === c[2] && marks[i * 4 + 3] === 255;
  for (let i = 0; i < W * H; i++) {
    if (!road[i]) continue;
    if (is(i, LANE_COLORS.center)) { if (lanesAt(i % W, (i / W) | 0) === 4) yellow[i] = 1; else white[i] = 1; }
    else if (is(i, LANE_COLORS.lane)) white[i] = 1;
  }
  const mk = markTexture(dashPixels(tidyLine(white, road, W, H), W, H), tidyLine(yellow, road, W, H), road, W, H);
  // 칸마다 차도 값 텍스처 (텍셀 가운데 = 칸 가운데 → World.sample 과 같은 보간)
  const fd = new Uint8Array(NX * NZ);
  for (let k = 0; k < fd.length; k++) fd[k] = Math.round(Math.min(1, roadField[k]) * 255);
  const ft = new THREE.DataTexture(fd, NX, NZ, THREE.RedFormat);
  ft.magFilter = ft.minFilter = THREE.LinearFilter; ft.generateMipmaps = false; ft.needsUpdate = true;

  const m = toonMat({ color: '#ffffff', transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const base = m.onBeforeCompile;
  m.onBeforeCompile = (sh) => {
    base(sh);
    Object.assign(sh.uniforms, {
      rField: { value: ft }, rMarks: { value: mk }, rSpeck: { value: speckleTexture() },
      rAsph: { value: soft('#6b6f78') }, rCurb: { value: soft('#e3ded3') }, rWhite: { value: soft('#f6f3ec') }, rYellow: { value: soft('#f2c14e') },
    });
    const f = (v) => v.toFixed(4);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D rField; uniform sampler2D rMarks; uniform sampler2D rSpeck; uniform vec3 rAsph; uniform vec3 rCurb; uniform vec3 rWhite; uniform vec3 rYellow;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          vec2 wp = vStW.xz + vec2(${f(HX)}, ${f(HZ)});            // 지도 모서리 기준 칸 좌표
          vec2 uv = wp / vec2(${f(NX)}, ${f(NZ)});
          vec2 ox = vec2(0.5 / ${f(NX)}, 0.0), oz = vec2(0.0, 0.5 / ${f(NZ)});
          float v = texture2D(rField, uv).r;
          vec2 gr = vec2(texture2D(rField, uv + ox).r - texture2D(rField, uv - ox).r, texture2D(rField, uv + oz).r - texture2D(rField, uv - oz).r);
          float d = (v - ${f(ROAD_THR)}) / max(length(gr), 0.08);       // 차도 경계까지 거리 (칸, 안쪽 +)
          float aa = max(fwidth(d), 1e-4);
          float a = smoothstep(-aa, aa, d);
          if (a < 0.003) discard;
          vec3 col = rAsph * texture2D(rSpeck, wp / 3.0).r * 2.0;
          float gutter = smoothstep(${f(CURB_W)} - aa, ${f(CURB_W)} + aa, d) * (1.0 - smoothstep(${f(CURB_W + GUTTER_W)} - aa, ${f(CURB_W + GUTTER_W)} + aa, d));
          col *= 1.0 - 0.18 * gutter;
          float curb = 1.0 - smoothstep(${f(CURB_W)} - aa, ${f(CURB_W)} + aa, d);
          col = mix(col, rCurb * (0.94 + 0.06 * smoothstep(0.0, ${f(CURB_W)}, d)), curb);
          vec2 md = texture2D(rMarks, uv).rg * (255.0 / ${f(MK_SCALE)}); // 차선까지 거리 (px)
          vec2 mw = max(fwidth(md), vec2(1e-3));
          float wl = 1.0 - smoothstep(0.8 - mw.x, 0.8 + mw.x, md.x);
          float yl = 1.0 - smoothstep(0.9 - mw.y, 0.9 + mw.y, md.y);
          col = mix(col, rWhite, wl * (1.0 - curb));
          col = mix(col, rYellow, yl * (1.0 - curb));
          diffuseColor = vec4(col, a);
        }`);
  };
  m.customProgramCacheKey = () => 'seoulisland-road';
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(NX, NZ, NX / 2, NZ / 2), m);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(NX / 2 - HX, 0.004, NZ / 2 - HZ);
  mesh.renderOrder = 1;
  scene.add(mesh);
  return mesh;
}

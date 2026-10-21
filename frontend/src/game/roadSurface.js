import * as THREE from 'three';
import { toonMat, soft } from './toon.js';
import { rng } from './rng.js';
import { NX, NZ, HX, HZ } from './mapConst.js';
import { LANE_OFFSET } from './roadNetwork.js';

// ============================================================
//  시멘트 차도 겉면: 땅 그림에 픽셀로 칠하지 않고, 땅 위에 따로 그리는 판 하나
//   - roads.json 중심선을 곡선화해 굽은 값(roadNetwork.bakeRoads)을 텍스처 두 장으로 올리고 셰이더가 거리로 선을 그음
//     → 곧은 길은 곧게, 굽은 길은 일정한 곡률로, 어느 거리에서 봐도 선명 (fwidth 로 1px 안티에일리어싱)
//   - 연석: 경계에서 일정한 폭의 밝은 돌 띠 + 안쪽 배수 홈 그늘
//   - 아스팔트: 세계 좌표로 반복하는 촘촘한 알갱이 무늬 (가까이 가도 흐려지지 않음)
//   - 차선: 그 길 중심선에서 떨어진 거리로 긋고, 점선은 선을 따라 잰 길이로 끊음 (굽은 길에서도 같은 간격)
//     2차선 = 가운데 흰 점선 · 4차선 큰길·한강 다리 = 가운데 노란 겹실선 + 양쪽 흰 점선 · 1칸 길 = 차선 없음
//     교차로 원(roadNetwork.junctions) 안에서는 차선을 끊음
// ============================================================
const CURB_W = 0.16;      // 연석 폭 (칸)
const GUTTER_W = 0.06;    // 연석 안쪽 배수 홈 그늘 폭 (칸)
const LINE_HW = 0.06;     // 흰 차선 반폭 (칸)
const YELLOW = [0.045, 0.125]; // 노란 겹실선: 가운데에서 이 사이 (칸)
// 텍스처 값 = 128 + 거리(칸) × 배율
const E_SCALE = 64, C_SCALE = 40, D_SCALE = 200, LANE_STEP = 120;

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

const dataTex = (data, W, H, format) => {
  const t = new THREE.DataTexture(data, W, H, format);
  t.magFilter = t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; t.needsUpdate = true;
  return t;
};
const byte = (v) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));

// baked: bakeRoads 결과 ({ e, c, dash, lane }, W×H, 1칸 = Q px) · block: 막는 정도 0~1 (물·다리 상판·강변도로)
// junctions: 차선을 끊을 원 [x, z, r] (세계 좌표)
export function buildRoadSurface(scene, { baked, block, junctions, W, H, Q }) {
  const N = W * H, A = new Uint8Array(N * 4), B = new Uint8Array(N * 2);
  for (let i = 0; i < N; i++) {
    A[i * 4] = byte(128 + baked.e[i] * E_SCALE);
    A[i * 4 + 1] = byte(128 + baked.c[i] * C_SCALE);
    A[i * 4 + 2] = byte(128 + baked.dash[i] * D_SCALE);
    A[i * 4 + 3] = byte(block[i] * 255);
    B[i * 2] = baked.lane[i] * LANE_STEP;
    B[i * 2 + 1] = baked.seam[i] ? 255 : 0; // 도로가 바뀌는 이음매도 차선 끊기
  }
  for (const [x, z, r] of junctions) { // 교차로 원 → G = 255 (차선 끊기)
    const cx = (x + HX) * Q, cz = (z + HZ) * Q, R = r * Q;
    for (let y = Math.max(0, Math.floor(cz - R)); y <= Math.min(H - 1, Math.ceil(cz + R)); y++)
      for (let px = Math.max(0, Math.floor(cx - R)); px <= Math.min(W - 1, Math.ceil(cx + R)); px++)
        if ((px + 0.5 - cx) ** 2 + (y + 0.5 - cz) ** 2 <= R * R) B[(y * W + px) * 2 + 1] = 255;
  }
  const tA = dataTex(A, W, H, THREE.RGBAFormat), tB = dataTex(B, W, H, THREE.RGFormat);

  const m = toonMat({ color: '#ffffff', transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const base = m.onBeforeCompile;
  m.onBeforeCompile = (sh) => {
    base(sh);
    Object.assign(sh.uniforms, {
      rA: { value: tA }, rB: { value: tB }, rSpeck: { value: speckleTexture() },
      rAsph: { value: soft('#6b6f78') }, rCurb: { value: soft('#e3ded3') }, rWhite: { value: soft('#f6f3ec') }, rYellow: { value: soft('#f2c14e') },
    });
    const f = (v) => v.toFixed(4);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D rA; uniform sampler2D rB; uniform sampler2D rSpeck; uniform vec3 rAsph; uniform vec3 rCurb; uniform vec3 rWhite; uniform vec3 rYellow;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          vec2 wp = vStW.xz + vec2(${f(HX)}, ${f(HZ)});            // 지도 모서리 기준 칸 좌표
          vec2 uv = wp / vec2(${f(NX)}, ${f(NZ)});
          vec4 ta = texture2D(rA, uv);
          vec2 tb = texture2D(rB, uv).rg;
          float d = (128.0 - ta.r * 255.0) / ${f(E_SCALE)};           // 차도 경계까지 거리 (칸, 안쪽 +)
          float aa = max(fwidth(d), 1e-4);
          float a = smoothstep(-aa, aa, d) * (1.0 - smoothstep(0.35, 0.65, ta.a)); // 물·다리 상판·강변도로는 막음
          if (a < 0.003) discard;
          vec3 col = rAsph * texture2D(rSpeck, wp / 3.0).r * 2.0;
          float gutter = smoothstep(${f(CURB_W)} - aa, ${f(CURB_W)} + aa, d) * (1.0 - smoothstep(${f(CURB_W + GUTTER_W)} - aa, ${f(CURB_W + GUTTER_W)} + aa, d));
          col *= 1.0 - 0.18 * gutter;
          float curb = 1.0 - smoothstep(${f(CURB_W)} - aa, ${f(CURB_W)} + aa, d);
          col = mix(col, rCurb * (0.94 + 0.06 * smoothstep(0.0, ${f(CURB_W)}, d)), curb);
          // 차선: 연석·배수 홈 안쪽에서만, 교차로 원 밖에서만
          float inner = smoothstep(${f(CURB_W + GUTTER_W + 0.04)}, ${f(CURB_W + GUTTER_W + 0.1)}, d) * (1.0 - smoothstep(0.4, 0.6, tb.g));
          float lane = tb.r * 255.0 / ${f(LANE_STEP)};
          float two = step(0.5, lane) * (1.0 - step(1.5, lane)), four = step(1.5, lane);
          float c = abs((ta.g * 255.0 - 128.0) / ${f(C_SCALE)});    // 그 길 중심선에서 떨어진 거리 (칸)
          float dd = (ta.b * 255.0 - 128.0) / ${f(D_SCALE)};         // 점선 경계까지 거리 (칸, 점선 안쪽 +)
          float cw = max(fwidth(c), 1e-4), dw = max(fwidth(dd), 1e-4);
          float dashOn = smoothstep(-dw, dw, dd);
          float centerW = (1.0 - smoothstep(${f(LINE_HW)} - cw, ${f(LINE_HW)} + cw, c)) * dashOn * two;
          float laneW = (1.0 - smoothstep(${f(LINE_HW)} - cw, ${f(LINE_HW)} + cw, abs(c - ${f(LANE_OFFSET)}))) * dashOn * four;
          float yellow = smoothstep(${f(YELLOW[0])} - cw, ${f(YELLOW[0])} + cw, c) * (1.0 - smoothstep(${f(YELLOW[1])} - cw, ${f(YELLOW[1])} + cw, c)) * four;
          col = mix(col, rWhite, max(centerW, laneW) * inner);
          col = mix(col, rYellow, yellow * inner);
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

// ============================================================
//  DDP (동대문디자인플라자) 건물 — 몽환적인 펄빛 곡면 외피
//  모양 (위에서 본 모습): 남서→북동으로 비스듬히 누운 통통한 타원 하나 · 옆면은 비행접시처럼 불룩 (배가 안으로 말림)
//   → 서쪽 끝 북서쪽 · 동쪽 끝 남동쪽 두 자리에 LED 장미밭 (landmarkDetails.js ddpGarden · DDP_ROSE_BEDS)
//  외피: 등뼈 곡선을 따라 단면(아래가 안으로 말려 들어간 타원)을 이어 붙인 한 장
//   · 펄빛 패널 (흰빛 · 연보라 · 연하늘 · 연분홍이 섞인 알루미늄 판) + 밤엔 군데군데 LED 타일 · 밑단 하늘빛이 켜짐
//  좌표는 랜드마크 가운데 기준 (배율 전 · 부지 x ±4.33 · z ±2)
// ============================================================
import * as THREE from 'three';
import { toonMat, U } from './toon.js';

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// 등뼈: 타원의 긴 축 (가운데 C · 남서→북동으로 ANG 만큼 기울어짐 · 반지름 RA) · 짧은 축 반지름 RB · 가운데 높이 H
const C = [-0.9, -0.9], ANG = -0.4, RA = 3.6, RB = 1.4, H = 1.45;
const AX = [Math.cos(ANG), Math.sin(ANG)];
const SPINE = new THREE.LineCurve3(new THREE.Vector3(C[0] - AX[0] * RA, 0, C[1] - AX[1] * RA), new THREE.Vector3(C[0] + AX[0] * RA, 0, C[1] + AX[1] * RA));
// 긴 축을 따라 타원으로 (끝은 둥글게) · 높이도 끝으로 갈수록 둥글게 내려옴
const ell = (t) => Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2));
const LEN = SPINE.getLength();

// 단면 (UFO 원반): 적도(가장 넓은 테)는 높이의 YC · 위는 어깨가 꽉 찬 납작한 돔 (초타원 SE)
//  적도 아래는 배가 둥글게 안으로 깊이 말려 들어가 땅에 닿음 (밑단은 반폭의 1-TUCK) → 떠 있는 비행접시 옆모습
//  각도 a: 0 꼭대기 · ±π/2 적도 · ±A_MAX 땅
const YC = 0.42, SE = 2.0, TUCK = 0.5, A_MAX = Math.PI / 2 + 0.8;

function frame(t) {
  const p = SPINE.getPointAt(t), d = SPINE.getTangentAt(t);
  const n = new THREE.Vector3(-d.z, 0, d.x).normalize(); // 남쪽(+z)으로 향하는 옆 방향
  const e = ell(t);
  return { p, n, wN: RB * e, wS: RB * e, h: H * Math.pow(e, 0.45) };
}
function shellPoint(f, a, lift = 0) {
  const side = Math.sign(a) || 1, w = (side > 0 ? f.wS : f.wN) + lift, b = Math.abs(a);
  let r, y;
  if (b <= Math.PI / 2) { // 위 돔: 초타원
    r = Math.pow(Math.sin(b), 2 / SE); y = f.h * (YC + (1 - YC) * Math.pow(Math.cos(b), 2 / SE)) + lift * Math.cos(b);
  } else { // 배: 적도에서 땅까지 사분 타원으로 안쪽으로 말림
    const q = ((b - Math.PI / 2) / (A_MAX - Math.PI / 2)) * (Math.PI / 2);
    r = 1 - TUCK + TUCK * Math.cos(q); y = f.h * YC * (1 - Math.sin(q)) - lift * 0.3;
  }
  return new THREE.Vector3(f.p.x + f.n.x * w * r * side, Math.max(0, y), f.p.z + f.n.z * w * r * side);
}

// 외피 한 장: a0 ~ a1 (단면 각도) 범위 · u = 등뼈 길이 (판 한 장 단위) · v = 0..1 (단면 둘레)
// 펄빛 무지개 결: 날개 끝 연하늘 → 가운데 연분홍 → 동쪽 몸통 연보라 · 밑단으로 갈수록 푸른빛
const PEARL = [new THREE.Color('#cfeaff'), new THREE.Color('#ffe0f0'), new THREE.Color('#d9d2ff')];
function pearl(t, low, out) {
  const k = t * 2, a = PEARL[Math.min(1, Math.floor(k))], b = PEARL[Math.min(2, Math.floor(k) + 1)];
  out.copy(a).lerp(b, k - Math.floor(k)).lerp(new THREE.Color('#ffffff'), 0.35 * (1 - low)).lerp(new THREE.Color('#b9c8ff'), 0.25 * low);
  return out;
}
function shellGeometry(a0, a1, NT = 140, NA = 40) {
  const pos = [], uv = [], idx = [], col = [], c = new THREE.Color();
  for (let i = 0; i <= NT; i++) {
    const t = i / NT, f = frame(t);
    for (let j = 0; j <= NA; j++) {
      const a = a0 + (a1 - a0) * (j / NA), p = shellPoint(f, a);
      pos.push(p.x, p.y, p.z);
      pearl(t, Math.min(1, Math.abs(a) / (Math.PI / 2)) ** 2, c); col.push(c.r, c.g, c.b);
      uv.push((t * LEN) / 0.2 / 12, j / NA);
    }
  }
  for (let i = 0; i < NT; i++) for (let j = 0; j < NA; j++) {
    const a = i * (NA + 1) + j, b = a + NA + 1;
    idx.push(a, a + 1, b, b, a + 1, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

const rnd = (i, k) => { const v = Math.sin(i * 91.17 + k * 47.31) * 43758.5453; return v - Math.floor(v); };

// 펄빛 패널 텍스처: 가로 8장 (등뼈 방향, 반복) × 세로 ROWS 장 (단면 둘레 전체)
//  map: 판마다 살짝 다른 펄빛 + 이음선 · 아래(적도 근처)로 갈수록 연보라·하늘빛
//  emissiveMap: 밤에 켜지는 LED 타일 (꼭대기 쪽 띠에 몰려 흩어짐) + 밑단 하늘빛 번짐
const ROWS = 28;
function panelTextures() {
  const NC = 12, W = 768, H = 1792, cw = W / NC, rh = H / ROWS;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const e = document.createElement('canvas'); e.width = W; e.height = H;
  const x = c.getContext('2d'), y = e.getContext('2d');
  y.fillStyle = '#000'; y.fillRect(0, 0, W, H);
  const tints = [[246, 247, 255], [232, 226, 252], [222, 236, 255], [250, 232, 246], [232, 246, 252], [240, 236, 255]];
  for (let r = 0; r < ROWS; r++) {
    const v = (r + 0.5) / ROWS, fromTop = Math.abs(v - 0.5) * 2; // 0 꼭대기 · 1 밑단
    for (let k = 0; k < NC; k++) {
      const n = r * NC + k, tint = tints[Math.floor(rnd(n, 1) * tints.length)];
      const lift = 0.97 + rnd(n, 2) * 0.05, cool = smooth(0.35, 1, fromTop);
      const col = tint.map((ch, i) => Math.round(Math.min(255, ch * lift * (1 - cool * 0.32) + cool * [176, 196, 250][i] * 0.32)));
      x.fillStyle = `rgb(${col})`; x.fillRect(k * cw, r * rh, cw, rh);
      // 판 안쪽 은은한 광택 (위가 밝음)
      const gr = x.createLinearGradient(0, r * rh, 0, (r + 1) * rh);
      gr.addColorStop(0, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(200,205,230,0.15)');
      x.fillStyle = gr; x.fillRect(k * cw + 3, r * rh + 3, cw - 6, rh - 6);
      // LED 타일: 꼭대기~중턱 띠에 몰려서, 한 줄에 몇 장씩
      const band = Math.exp(-(((fromTop - 0.45) / 0.3) ** 2));
      // 판마다 아주 옅은 빛 (펄이 은은하게 떠 보임) · 몇 장은 또렷한 LED 타일
      y.fillStyle = `rgba(${150 + cool * 40},${170 + cool * 50},255,${0.08 + rnd(n, 6) * 0.08})`; y.fillRect(k * cw + 3, r * rh + 3, cw - 6, rh - 6);
      if (rnd(n, 3) < 0.03 + 0.17 * band) {
        const warm = rnd(n, 4) < 0.45, a = 0.3 + rnd(n, 5) * 0.35, m = cw * 0.24;
        y.fillStyle = warm ? `rgba(255,232,196,${a})` : `rgba(214,236,255,${a})`; y.fillRect(k * cw + m, r * rh + m * (rh / cw), cw - 2 * m, rh - 2 * m * (rh / cw));
      }
    }
  }
  // 이음선
  x.strokeStyle = 'rgba(120,130,160,0.55)'; x.lineWidth = 2;
  for (let k = 0; k <= NC; k++) { x.beginPath(); x.moveTo(k * cw, 0); x.lineTo(k * cw, H); x.stroke(); }
  for (let r = 0; r <= ROWS; r++) { x.beginPath(); x.moveTo(0, r * rh); x.lineTo(W, r * rh); x.stroke(); }
  // 밑단 하늘빛 번짐 (적도 바로 위 · 위아래 양 끝)
  for (const [y0, y1] of [[0, H * 0.12], [H, H * 0.88]]) {
    const g3 = y.createLinearGradient(0, y0, 0, y1);
    g3.addColorStop(0, 'rgba(110,190,255,0.5)'); g3.addColorStop(1, 'rgba(110,200,255,0)');
    y.globalCompositeOperation = 'lighter'; y.fillStyle = g3; y.fillRect(0, Math.min(y0, y1), W, Math.abs(y1 - y0)); y.globalCompositeOperation = 'source-over';
  }
  const mk = (cv) => { const t = new THREE.CanvasTexture(cv); t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
  return { map: mk(c), emissiveMap: mk(e) };
}

// 위에서 본 외피 가장자리 (적도 = 가장 넓은 곳) 다각형 · 밑단 다각형
function outline(a) {
  const pts = [];
  for (let i = 0; i <= 80; i++) { const f = frame(i / 80); const p = shellPoint(f, a); pts.push([p.x, p.z]); }
  for (let i = 80; i >= 0; i--) { const f = frame(i / 80); const p = shellPoint(f, -a); pts.push([p.x, p.z]); }
  return pts;
}
function inPoly(pts, x, z) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, zi] = pts[i], [xj, zj] = pts[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
function polyDist(pts, x, z) {
  let best = Infinity;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [ax, az] = pts[j], [bx, bz] = pts[i], dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}
export const DDP_EDGE = outline(Math.PI / 2);
// 외피 바깥 (적도 가장자리에서 m 이상 떨어진 곳) — 장미밭 · 바닥 LED 자리 고를 때
export const ddpClear = (x, z, m = 0) => !inPoly(DDP_EDGE, x, z) && polyDist(DDP_EDGE, x, z) >= m;
// 남동쪽 품 (꼬리가 감싸는 빈 자리) 경계
// LED 장미밭 두 자리: 서쪽 끝을 감싸는 북서쪽 (부지 밖 잔디까지) · 동쪽 끝 남동쪽
export const DDP_ROSE_BEDS = [{ x0: -4.7, x1: -1.7, z0: -2.95, z1: 0.3 }, { x0: 2.2, x1: 4.5, z0: -1.4, z1: 0.9 }];

export function buildDdp({ add, world, colC, l, s }) {
  // 펄빛 외피
  const { map, emissiveMap } = panelTextures();
  const skinMat = toonMat({ map, emissiveMap, vertexColors: true, emissive: '#ffffff', emissiveIntensity: 0.06 });
  const skin = new THREE.Mesh(shellGeometry(-A_MAX, A_MAX, 140, 56), skinMat); // 배까지 같은 패널로 매끄럽게 (밑은 하늘빛 번짐)
  skin.castShadow = true; skin.receiveShadow = true; add(skin);
  // 밑단 하늘빛 · 연보라 조명 (바닥에서 외피를 비춤)
  for (let i = 0; i < 5; i++) {
    const t = [0.15, 0.32, 0.5, 0.68, 0.85][i], f = frame(t);
    for (const side of [1]) {
      const p = shellPoint(f, side * (Math.PI / 2 + 0.2), 0.15);
      const gx = l.x + p.x * s, gz = l.z + p.z * s;
      world.glowSpots?.push([gx, 0.25 * s, gz, 1.0, i % 2 ? '#9fd8ff' : '#c9b6ff', [gx, gz]]);
    }
  }

  // 충돌: 밑단 안쪽을 등뼈 따라 원으로 채움 (날개가 비스듬해서 상자보다 잘 맞음)
  for (let i = 1; i < 40; i++) {
    const f = frame(i / 40);
    for (let u = -f.wN * 0.8; u <= f.wS * 0.8 + 1e-6; u += 0.42) colC(f.p.x + f.n.x * u, f.p.z + f.n.z * u, 0.3);
  }

  world.landmarkTicks ||= [];
  world.landmarkTicks.push(() => {
    const k = THREE.MathUtils.smoothstep(U.uDusk.value, 0.25, 0.85);
    skinMat.emissiveIntensity = 0.06 + 0.75 * k;
  });
}

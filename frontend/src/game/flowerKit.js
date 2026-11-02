// ============================================================
//  꽃 키트: 광화문광장 꽃밭 꽃 (아네모네 · 흰 장미 · 히아신스 · 튤립 · 백합 · 코스모스) 을 어디서나 피움
//  광화문광장 · 청계광장 꽃밭 · 청계광장 돌 화분 · 거리 꽃 화분 · 가게 창턱 꽃 상자 · 문 앞 나무 화분 · 물뿌리개 · 담쟁이
//  F = Merger (city.js) · 꽃은 F 에 바로 합쳐짐 (정점색 한 덩어리) · y0 = 꽃이 서는 높이 (화분 흙 위 등)
// ============================================================
import * as THREE from 'three';

export const LEAF = '#4f9a3a', LEAF_DK = '#3f8530';
//  창포원 꽃(changpowonScene.flower)처럼 꽃잎은 납작한 팔면체 · 꽃마다 줄기 + 바닥 잎 · 크기는 창포원 꽃의 1.5배 (사람 무릎 높이)
export const PETAL = new THREE.OctahedronGeometry(1, 0).toNonIndexed();
// 꽃잎은 둥글게: ROUND = 8각 렌즈 (납작하게 눌러 쓰면 둥근 꽃잎 · 팔면체는 마름모라 뾰족했음) · BUD = 둥근 공 (튤립 컵 · 히아신스 송이) · 잎은 PETAL 그대로 (뾰족해도 됨)
export const ROUND = new THREE.SphereGeometry(1, 8, 2).toNonIndexed();
export const BUD = new THREE.SphereGeometry(1, 6, 3).toNonIndexed(); // 6각 · 3단 (송이가 많은 히아신스라 가볍게)
export const KINDS = ['anemone', 'rose', 'hyacinth', 'tulip', 'lily', 'cosmos']; // 광화문광장 꽃밭 (팬지 'pansy' 는 거리 꽃 화분용)
const ANEMONE = [['#ffffff', '#6a3fa0'], ['#e9d8f5', '#5a2f8a'], ['#f7cfe0', '#d6417f']]; // [꽃잎, 가운데]
const ROSE = ['#ffffff', '#fff3d6', '#f6c8d8'];
const HYACINTH = [['#ffffff', '#f1ecf7'], ['#f8c6d8', '#f2a9c4']];
const TULIP = ['#d81b60', '#c2185b', '#fff1c9'];
const COSMOS = ['#e04fb5', '#f07ac8', '#f5a3d6'];
// 팬지: [위 꽃잎, 옆 · 아래 꽃잎, 가운데 무늬, 눈] — 노랑 (보라 무늬) · 보라 (진보라 무늬)
const PANSY = [['#ffcf33', '#ffe066', '#5b2a6e', '#ff9f1c'], ['#ffd23f', '#ffe680', '#6a3b8c', '#ff9f1c'], ['#7046b8', '#9a6fe0', '#2e1450', '#ffd84a'], ['#5d3aa8', '#8b62d6', '#2b1247', '#ffe066']];
const _m = new THREE.Matrix4(), _eu = new THREE.Euler(), _bx = new THREE.Vector3(), _by = new THREE.Vector3(), _bz = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
// 팬지 꽃 얼굴: 위 두 장 · 옆 두 장 · 아래 큰 한 장 (얼굴 판 위에 겹쳐 놓음) + 가운데 진한 무늬 + 노란 눈
//  얼굴은 하늘에서 비스듬히 (tilt) 옆을 봄 · 방향은 송이마다 다르게 → 화분을 어느 쪽에서 봐도 얼굴이 보임
function pansyFace(F, x, y, z, k, r, [top, side, blotch, eye]) {
  const yaw = r() * Math.PI * 2, tilt = 0.55 + r() * 0.35;
  _by.set(Math.sin(tilt) * Math.sin(yaw), Math.cos(tilt), Math.sin(tilt) * Math.cos(yaw));   // 얼굴이 보는 쪽 (판의 법선 = 지역 y)
  _bz.copy(_up).addScaledVector(_by, -_by.y).normalize().negate();                              // 지역 +z = 얼굴 아래쪽 (위 꽃잎은 -z)
  _bx.crossVectors(_by, _bz);
  _m.makeBasis(_bx, _by, _bz); _eu.setFromRotationMatrix(_m, 'XYZ');
  const at = (u, w, v) => [x + _bx.x * u + _by.x * w + _bz.x * v, y + _bx.y * u + _by.y * w + _bz.y * v, z + _bx.z * u + _by.z * w + _bz.z * v];
  const petal = (c, u, w, v, a, b) => F.geom(ROUND, c, ...at(u * k, w * k, v * k), _eu.y, a * k, 0.012, b * k, _eu.x, _eu.z);
  for (const s of [-1, 1]) petal(top, s * 0.026, 0, -0.032, 0.042, 0.046);    // 위 두 장 (뒤)
  for (const s of [-1, 1]) petal(side, s * 0.042, 0.004, 0.004, 0.036, 0.034); // 옆 두 장
  petal(side, 0, 0.008, 0.036, 0.046, 0.04);                                    // 아래 큰 한 장 (앞)
  petal(blotch, 0, 0.013, 0.008, 0.026, 0.024);                                  // 가운데 진한 무늬
  for (const s of [-1, 1]) petal(blotch, s * 0.024, 0.011, 0.006, 0.014, 0.01); // 옆 꽃잎 위 줄무늬
  petal(eye, 0, 0.017, 0.002, 0.009, 0.009);                                     // 노란 눈
}
function petals(F, x, y, z, n, off, sx, sz, tilt, color, a0 = 0) {
  for (let i = 0; i < n; i++) { const a = a0 + (i / n) * Math.PI * 2; F.geom(ROUND, color, x + Math.cos(a) * off, y, z - Math.sin(a) * off, a, sx, 0.016, sz, 0, tilt); }
}
// 한 송이: kind · 자리 (x, z) · 크기 k (광화문 꽃밭 1.5 = 무릎 높이 · 화분은 0.6 ~ 0.8) · r = 난수 · y0 = 서는 높이
//  hk = 줄기 길이 배율 (화분 · 꽃 상자는 0.55 쯤: 꽃송이는 그대로 크고 줄기만 짧아 소복하게)
//  lean = 앞(+z)으로 기울이는 각 (창턱 꽃 상자: 꽃 얼굴이 위가 아니라 길 쪽 사람을 봄 · 줄기 밑동 기준으로 통째로 돌림)
export function bloom(F, kind, x, z, k, r, y0 = 0, hk = 1, lean = 0) {
  if (lean) F = leanForward(F, x, y0, z, lean);
  else if (y0) F = lift(F, y0);
  const h = (0.3 + r() * 0.14) * k * hk, pick = (arr) => arr[(r() * arr.length) | 0];
  const stem = (hh) => F.box(0.025 * k, hh, 0.025 * k, LEAF_DK, x, hh / 2, z);
  const leaves = (n, len) => { for (let i = 0; i < n; i++) { const a = i * 2.4 + r(); F.geom(PETAL, i % 2 ? LEAF : LEAF_DK, x + Math.cos(a) * len * 0.6, 0.06 * k, z - Math.sin(a) * len * 0.6, a, len, 0.015, len * 0.35, 0, 0.25); } };
  if (kind === 'anemone') {
    const [pc, mid] = pick(ANEMONE), y = h + 0.02, a0 = r();
    leaves(3, 0.13 * k); stem(h);
    petals(F, x, y, z, 6, 0.11 * k, 0.12 * k, 0.085 * k, 0.32, pc, a0);
    F.geom(ROUND, mid, x, y + 0.02, z, 0, 0.055 * k, 0.03, 0.055 * k);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; F.box(0.015 * k, 0.015 * k, 0.015 * k, '#2e1f3c', x + Math.cos(a) * 0.065 * k, y + 0.034, z - Math.sin(a) * 0.065 * k); }
  } else if (kind === 'rose') {
    const c = pick(ROSE);
    leaves(4, 0.12 * k); stem(h * 0.9);
    F.sphere(0.075 * k, c, x, h * 0.9 + 0.05 * k, z, 1, 0.8, 1); // 꽃 가운데 봉오리
    petals(F, x, h * 0.9 + 0.05 * k, z, 5, 0.06 * k, 0.07 * k, 0.05 * k, -0.6, c, r());       // 안쪽 꽃잎 (오므림)
    petals(F, x, h * 0.9 + 0.03 * k, z, 6, 0.09 * k, 0.08 * k, 0.06 * k, -0.25, c, r() + 0.4); // 바깥 꽃잎
  } else if (kind === 'hyacinth') {
    const c = pick(HYACINTH);
    leaves(3, 0.11 * k); stem(h * 0.65);
    for (let q = 0; q < 7; q++) { const y = h * 0.6 + q * 0.04 * k, rr = (0.05 - q * 0.004) * k; for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2 + q * 0.6; F.geom(BUD, c[(i + q) % 2], x + Math.cos(a) * rr, y, z - Math.sin(a) * rr, a, 0.026 * k, 0.026 * k, 0.026 * k); } }
  } else if (kind === 'tulip') {
    const c = pick(TULIP);
    leaves(2, 0.14 * k); stem(h);
    for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; F.geom(BUD, c, x + Math.cos(a) * 0.03 * k, h + 0.05 * k, z - Math.sin(a) * 0.03 * k, a, 0.04 * k, 0.07 * k, 0.034 * k, 0, -0.18); }
    F.geom(BUD, c, x, h + 0.04 * k, z, 0, 0.034 * k, 0.055 * k, 0.034 * k);
  } else if (kind === 'lily') {
    leaves(4, 0.12 * k); stem(h);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + r(); F.geom(ROUND, i % 2 ? '#ffffff' : '#fbf6e6', x + Math.cos(a) * 0.07 * k, h + 0.04 * k, z - Math.sin(a) * 0.07 * k, a, 0.1 * k, 0.018, 0.035 * k, 0, 0.45); } // 뒤로 젖힌 별 모양 꽃잎
    for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2; F.box(0.008, 0.06 * k, 0.008, '#e0b23a', x + Math.cos(a) * 0.015 * k, h + 0.07 * k, z - Math.sin(a) * 0.015 * k); } // 수술
  } else if (kind === 'pansy') {
    leaves(4, 0.11 * k); stem(h * 0.75);
    pansyFace(F, x, h * 0.75 + 0.02 * k, z, k, r, pick(PANSY));
  } else {
    const c = pick(COSMOS);
    leaves(3, 0.1 * k); stem(h * 1.05);
    petals(F, x, h * 1.05, z, 8, 0.075 * k, 0.065 * k, 0.034 * k, 0.15, c, r());
    F.sphere(0.03 * k, '#ffc53d', x, h * 1.05 + 0.01, z, 1, 0.5, 1);
  }
}
// F 의 모든 조각을 y0 만큼 올려 놓는 얇은 덮개 (bloom 은 땅 기준으로 그림)
function lift(F, y0) {
  return {
    box: (w, h, d, c, x, y, z, ...rest) => F.box(w, h, d, c, x, y + y0, z, ...rest),
    geom: (g, c, x, y, z, ...rest) => F.geom(g, c, x, y + y0, z, ...rest),
    sphere: (r, c, x, y, z, ...rest) => F.sphere(r, c, x, y + y0, z, ...rest),
  };
}
// 꽃 한 송이를 밑동 (px, y0, pz) 기준으로 x 축으로 lean 만큼 돌려 앞(+z)으로 기울임 (+ y0 만큼 올림)
//  조각 위치는 밑동 기준으로 돌리고, 조각 자체의 돌림은 rx 에 lean 을 더함 (Merger 오일러 XYZ 는 Rx 가 맨 바깥 = 월드 x 축 돌림)
//  공(sphere)은 돌림 인자가 없어 같은 모양의 구 조각(geom)으로 바꿔 함께 기울임
const SPHERE = new THREE.SphereGeometry(1, 10, 8).toNonIndexed();
function leanForward(F, px, y0, pz, t) {
  const c = Math.cos(t), s = Math.sin(t);
  const at = (x, y, z) => { const dy = y, dz = z - pz; return [x, y0 + dy * c - dz * s, pz + dy * s + dz * c]; };
  return {
    box: (w, h, d, col, x, y, z, ry = 0, rx = 0, rz = 0, ...rest) => F.box(w, h, d, col, ...at(x, y, z), ry, rx + t, rz, ...rest),
    geom: (g, col, x, y, z, ry = 0, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0) => F.geom(g, col, ...at(x, y, z), ry, sx, sy, sz, rx + t, rz),
    sphere: (r, col, x, y, z, sx = 1, sy = 1, sz = 1) => F.geom(SPHERE, col, ...at(x, y, z), 0, r * sx, r * sy, r * sz, t, 0),
  };
}
export const rng = (seed) => { let s = (seed * 9301 + 49297) % 233280; return () => { s = (s * 9301 + 49297) % 233280; return s / 233280; }; };

// 흙 위 잎 한 무더기 (꽃 사이 · 화분 가장자리를 덮는 납작한 잎 여러 장)
export function leafTuft(F, x, y, z, k, r, n = 5) {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + r(), len = (0.07 + r() * 0.04) * k;
    F.geom(PETAL, i % 2 ? LEAF : LEAF_DK, x + Math.cos(a) * len * 0.55, y + 0.01 + r() * 0.02, z - Math.sin(a) * len * 0.55, a, len, 0.012, len * 0.42, 0, 0.35 + r() * 0.2);
  }
}

// 화분 · 꽃 상자 한 칸을 꽃으로 채움: 직사각형 (x0..x1, z0..z1) · 흙 높이 y · n 송이 (앞뒤 엇갈려 줄) · kinds 중에서 · 사이사이 잎
//  같은 seed 면 같은 모습 (가게마다 · 화분마다 다르게 하려면 seed 를 바꿈)
export function flowerPot(F, { x0, x1, z0, z1, y, n, k = 0.7, hk = 0.55, seed = 1, kinds = KINDS, lean = 0 }) {
  const r = rng(seed), kind = (i) => kinds[(i + Math.floor(seed)) % kinds.length], dz = z1 - z0;
  for (let i = 0; i < n; i++) {
    const x = x0 + (i + 0.5) * ((x1 - x0) / n) + (r() - 0.5) * 0.03, z = z0 + dz * (i % 2 ? 0.68 : 0.32) + (r() - 0.5) * dz * 0.15;
    bloom(F, kind(i), x, z, k * (0.9 + r() * 0.2), r, y, hk * (0.85 + r() * 0.3), lean ? lean * (0.85 + r() * 0.3) : 0);
  }
  for (let i = 0; i <= n; i++) leafTuft(F, x0 + (i / n) * (x1 - x0), y, z0 + dz * (i % 2 ? 0.3 : 0.7), k * 1.2, r, 5);
}

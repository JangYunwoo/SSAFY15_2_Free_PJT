import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { soft } from './toon.js';

// ============================================================
//  둥글둥글한 3D 동물 모양 (정점색 한 덩어리 → vcMat 으로 그림)
//   duckBoatGeometry: 오리배. 머리가 -z, 물에 뜨는 선(y 0) 위로 배 테두리, 가운데 좌석(z 0.3)은 비어 있음
//   giraffeGeometry:  기린. 머리가 +z, 바닥 y 0, 머리 꼭대기 약 2.9
// ============================================================
const V = THREE.Vector3;
const prep = (g) => { g = g.index ? g.toNonIndexed() : g; if (g.attributes.uv) g.deleteAttribute('uv'); if (!g.attributes.normal) g.computeVertexNormals(); return g; };
// 조각 하나에 색 입히기: color 는 색 또는 (c, x, y, z) => 색을 정하는 함수
function piece(parts, g, color, m) {
  g = prep(g.clone());
  if (m) g.applyMatrix4(m);
  const pos = g.attributes.position, col = new Float32Array(pos.count * 3), c = new THREE.Color(), base = typeof color === 'string' ? soft(color) : null;
  for (let i = 0; i < pos.count; i++) {
    if (base) c.copy(base); else color(c, pos.getX(i), pos.getY(i), pos.getZ(i));
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  parts.push(g);
}
// 뒤집은 뒷면 (안쪽에서도 보이게)
function backFace(g) {
  g = prep(g.clone());
  const p = g.attributes.position, n = g.attributes.normal;
  for (let i = 0; i < p.count; i += 3) for (const a of [p, n]) {
    const x = a.getX(i + 1), y = a.getY(i + 1), z = a.getZ(i + 1);
    a.setXYZ(i + 1, a.getX(i + 2), a.getY(i + 2), a.getZ(i + 2)); a.setXYZ(i + 2, x, y, z);
  }
  for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
  return g;
}
const M = (x, y, z, sx = 1, sy = sx, sz = sx, rx = 0, ry = 0, rz = 0) => new THREE.Matrix4().compose(new V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new V(sx, sy, sz));
// 면이 n 쪽을 보게 눕힌 납작한 조각 (무늬·볼터치)
const onSurface = (p, n, w, h, t) => new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromUnitVectors(new V(0, 0, 1), n.clone().normalize()), new V(w, h, t));
const SPH = new THREE.SphereGeometry(1, 20, 14), SPH_S = new THREE.SphereGeometry(1, 12, 8);

const boatCache = new Map();
export function duckBoatGeometry(body = '#fff8ec', dark = '#d8cfbf') {
  const key = body + dark;
  if (boatCache.has(key)) return boatCache.get(key);
  const parts = [], cb = soft(body), cd = soft(dark);
  // 배: 위가 열린 둥근 그릇 (물 아래쪽은 짙은 색 띠) + 안쪽 면
  const hull = new THREE.SphereGeometry(1, 28, 14, 0, Math.PI * 2, Math.PI * 0.4, Math.PI * 0.6);
  const hullM = M(0, 0.2, 0.05, 0.72, 0.55, 1.08);
  piece(parts, hull, (c, x, y) => c.copy(y < 0.02 ? cd : cb).multiplyScalar(y < 0.02 ? 1 : 0.92 + 0.1 * Math.min(1, (y + 0.2) / 0.5)), hullM);
  piece(parts, backFace(hull), '#e9e1d2', hullM);
  // 테두리 (배 가장자리를 둥글게 감싸는 고리)
  piece(parts, new THREE.TorusGeometry(1, 0.075, 8, 40).rotateX(Math.PI / 2), dark, M(0, 0.37, 0.05, 0.71, 1, 1.06));
  // 바닥 + 나무 좌석 · 바닥은 물(y -0.12) 위 — 배가 출렁이고 앞으로 기울어도 물이 배 안으로 비치지 않게
  piece(parts, new THREE.CircleGeometry(1, 28).rotateX(-Math.PI / 2), '#cfc4b0', M(0, 0.06, 0.05, 0.68, 1, 1.01));
  piece(parts, new THREE.BoxGeometry(1, 1, 1), '#8a5a3a', M(0, 0.12, 0.42, 1.05, 0.1, 0.36));
  piece(parts, new THREE.BoxGeometry(1, 1, 1), '#7a4c30', M(0, 0.32, 0.62, 1.0, 0.36, 0.08, -0.2));
  // 날개: 배 양옆에 깃털 결이 보이는 납작한 덩어리
  for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) piece(parts, SPH, body, M(sx * 0.7, 0.2 + i * 0.05, 0.25 - i * 0.28, 0.12, 0.2 - i * 0.03, 0.4 - i * 0.06, 0, 0, sx * 0.25));
  // 꼬리: 뒤쪽에 위로 들린 깃털 세 장
  for (let i = -1; i <= 1; i++) piece(parts, SPH, body, M(i * 0.16, 0.46 + (1 - Math.abs(i)) * 0.06, 1.12, 0.12, 0.2, 0.26, -0.7, 0, i * 0.3));
  // 목: 앞에서 S 자로 올라감
  const neck = new THREE.CatmullRomCurve3([new V(0, 0.2, -0.82), new V(0, 0.6, -1.0), new V(0, 0.95, -0.92), new V(0, 1.12, -1.0)]);
  piece(parts, new THREE.TubeGeometry(neck, 20, 0.17, 12), body);
  // 머리 + 볼 + 눈 + 부리
  piece(parts, SPH, body, M(0, 1.2, -1.04, 0.3, 0.29, 0.3));
  for (const sx of [-1, 1]) {
    piece(parts, SPH_S, '#ffb3c1', onSurface(new V(sx * 0.24, 1.12, -1.18), new V(sx, -0.2, -0.6), 0.07, 0.05, 0.02));
    piece(parts, SPH_S, '#2b1d14', M(sx * 0.15, 1.27, -1.27, 0.05, 0.065, 0.04));
    piece(parts, SPH_S, '#ffffff', M(sx * 0.15 + 0.015, 1.295, -1.305, 0.018));
  }
  piece(parts, SPH, '#ff9f43', M(0, 1.15, -1.36, 0.15, 0.06, 0.17));  // 윗부리
  piece(parts, SPH, '#f28c28', M(0, 1.09, -1.33, 0.12, 0.04, 0.13)); // 아랫부리
  piece(parts, SPH_S, body, M(0, 1.47, -1.0, 0.07, 0.1, 0.07, 0.4));  // 머리 위 깃털
  const g = mergeGeometries(parts);
  boatCache.set(key, g);
  return g;
}

let GIRAFFE = null;
// 기린: 말랑한 장난감 느낌 (매끈한 굵은 다리 · 둥근 발굽 캡 · 큰 머리 · 이어진 갈기 · 크고 둥근 무늬)
export function giraffeGeometry() {
  if (GIRAFFE) return GIRAFFE;
  const parts = [], C = '#f4bf55', SPOT = '#a9733f', DARK = '#6e4426', SNOUT = '#cf9e68';
  const S = new THREE.SphereGeometry(1, 32, 24), SS = new THREE.SphereGeometry(1, 16, 12);
  // 몸통 + 목: 엉덩이에서 머리 속까지 이어진 등뼈 곡선을 따라 굵기가 바뀌는 단면을 쓸어 만든 한 덩어리
  //  (구를 이어 붙이지 않아 목 밑동·턱 밑에 이음매가 없음) · 등은 조금 평평, 배는 조금 둥글게 처짐
  //  단면 틀: 옆 = x, 등 쪽 = 곡선 접선 × x (몸통에선 위, 목에선 뒤) → 비틀림 없음
  const SPINE = [[1.30, -0.62], [1.33, -0.45], [1.35, -0.1], [1.37, 0.2], [1.55, 0.42], [1.95, 0.5], [2.35, 0.57], [2.6, 0.64]];
  const RAD = [0, 0.31, 0.36, 0.33, 0.21, 0.155, 0.125, 0.11];
  const spine = new THREE.CatmullRomCurve3(SPINE.map(([y, z]) => new V(0, y, z)));
  const X = new V(1, 0, 0);
  const radAt = (t) => {
    const f = t * (RAD.length - 1), i = Math.min(RAD.length - 2, Math.floor(f)), u = f - i;
    if (i === 0) return RAD[1] * Math.sqrt(1 - (1 - u) ** 2);          // 엉덩이 끝은 둥글게 닫힘
    return RAD[i] + (RAD[i + 1] - RAD[i]) * (u * u * (3 - 2 * u));
  };
  const bodyness = (t) => 1 - THREE.MathUtils.smoothstep(t, 0.45, 0.6); // 1 몸통 ~ 0 목
  // 곡선 자리 t, 둘레 각도 a (π/2 = 등) → 표면 점과 바깥 방향
  const surf = (t, a) => {
    const c = spine.getPoint(t), T = spine.getTangent(t).normalize(), N = new V().crossVectors(T, X).normalize();
    const r = radAt(t), b = bodyness(t), sa = Math.sin(a);
    const up = sa > 0 ? 1 - 0.08 * b : 1 + 0.06 * b;                   // 등 평평 · 배 둥글게
    const p = c.clone().addScaledVector(X, Math.cos(a) * r * (1 + 0.04 * b)).addScaledVector(N, sa * r * up);
    return { p, n: X.clone().multiplyScalar(Math.cos(a)).addScaledVector(N, sa).normalize() };
  };
  {
    const SEG = 64, RS = 28, pos = [], idx = [];
    for (let i = 0; i <= SEG; i++) for (let j = 0; j <= RS; j++) { const q = surf(i / SEG, (j / RS) * Math.PI * 2).p; pos.push(q.x, q.y, q.z); }
    for (let i = 0; i < SEG; i++) for (let j = 0; j < RS; j++) { const a = i * (RS + 1) + j, b = a + RS + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); } // 바깥을 보는 면
    let g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    g = mergeVertices(g, 1e-5); g.computeVertexNormals();
    piece(parts, g, C);
  }
  // 다리: 위가 몸통에 묻힌 굵은 기둥 (관절 없음) + 아래가 둥근 발굽 캡
  const legGeo = new THREE.CylinderGeometry(0.095, 0.085, 1.15, 16);
  const hoofGeo = new THREE.LatheGeometry([[0, 0], [0.085, 0], [0.1, 0.02], [0.102, 0.1], [0.094, 0.14], [0, 0.14]].map(([x, y]) => new THREE.Vector2(x, y)), 16);
  for (const [x, z] of [[-0.19, -0.3], [0.19, -0.3], [-0.19, 0.3], [0.19, 0.3]]) {
    piece(parts, legGeo, C, M(x, 0.72, z));
    piece(parts, hoofGeo, DARK, M(x, 0.0, z));
  }
  // 갈기: 목 뒤(등 쪽) 표면을 따라 겹쳐 이어지는 털 뭉치, 어깨에서 뒤통수까지
  let seed = 5; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 16; i++) {
    const t = 0.52 + (i / 15) * 0.47, q = surf(t, Math.PI / 2), T = spine.getTangent(t).normalize();
    const k = 1 - 0.3 * (i / 15);
    piece(parts, SS, DARK, new THREE.Matrix4().compose(q.p.addScaledVector(q.n, -0.012), new THREE.Quaternion().setFromUnitVectors(new V(0, 1, 0), T), new V(0.05 * k, 0.07, (0.07 + 0.01 * Math.sin(i * 2.3)) * k)));
  }
  piece(parts, SS, DARK, M(0, 2.76, 0.52, 0.04, 0.06, 0.06, 0.6)); // 뒤통수까지 이어진 갈기 끝
  // 머리: 크고 둥근 머리 + 앞으로 나온 주둥이 (조금 짙은 황토색) + 콧구멍
  piece(parts, S, C, M(0, 2.62, 0.7, 0.2, 0.19, 0.24, 0.12));
  piece(parts, S, SNOUT, M(0, 2.55, 0.9, 0.15, 0.125, 0.13));
  for (const sx of [-1, 1]) {
    piece(parts, SS, DARK, M(sx * 0.055, 2.57, 1.025, 0.02, 0.016, 0.01));                         // 콧구멍
    piece(parts, SS, '#2b1d14', M(sx * 0.13, 2.68, 0.84, 0.04, 0.05, 0.03));                      // 눈
    piece(parts, SS, '#ffffff', M(sx * 0.135, 2.70, 0.865, 0.012));                               // 반사광
    // 귀: 옆으로 뻗은 오목한 컵 (바깥 몸통 색 + 안쪽 밝은 색)
    piece(parts, SS, C, M(sx * 0.23, 2.74, 0.6, 0.11, 0.05, 0.065, 0, sx * 0.3, sx * 0.55));
    piece(parts, SS, '#fbe2b0', M(sx * 0.235, 2.745, 0.635, 0.075, 0.03, 0.04, 0, sx * 0.3, sx * 0.55));
    // 뿔: 굵은 기둥 + 끝에 큰 갈색 공
    piece(parts, new THREE.CylinderGeometry(0.035, 0.04, 0.17, 12), C, M(sx * 0.075, 2.84, 0.62, 1, 1, 1, -0.15, 0, -sx * 0.12));
    piece(parts, SS, DARK, M(sx * 0.087, 2.94, 0.607, 0.06));
  }
  // 무늬: 자리·크기·모양이 제각각인 황갈색 무늬 (둥근 덩어리 2~3개를 겹쳐 테두리가 울퉁불퉁), 서로 겹치지 않게 간격을 둠
  //  몸통·목 곡면 위 (t, a) 자리에 납작하게 붙임 · 배 아래·갈기 자리·다리는 비움
  const spots = [];
  const blob = (q, w, h, rot) => {
    const qt = new THREE.Quaternion().setFromUnitVectors(new V(0, 0, 1), q.n).multiply(new THREE.Quaternion().setFromAxisAngle(new V(0, 0, 1), rot));
    piece(parts, SS, SPOT, new THREE.Matrix4().compose(q.p, qt, new V(w, h, 0.01)));
  };
  const place = (count, t0, t1, ok, size0, size1) => {
    for (let tries = 0, n = 0; tries < 500 && n < count; tries++) {
      const t = t0 + rnd() * (t1 - t0), a = rnd() * Math.PI * 2;
      if (!ok(t, a)) continue;
      const size = size0 + rnd() * (size1 - size0), q = surf(t, a);
      if (!spots.every((sp) => sp.p.distanceTo(q.p) > sp.r + size * 1.5)) continue;
      blob(q, size * (0.85 + rnd() * 0.3), size * (0.7 + rnd() * 0.3), rnd() * Math.PI);
      const len = spine.getLength(), r = Math.max(0.05, radAt(t));
      for (let j = 0, extra = 1 + (rnd() < 0.6 ? 1 : 0); j < extra; j++) {
        const ang = rnd() * Math.PI * 2, off = size * (0.45 + rnd() * 0.25);
        blob(surf(t + (Math.cos(ang) * off) / len, a + (Math.sin(ang) * off) / r), size * (0.5 + rnd() * 0.25), size * (0.45 + rnd() * 0.2), rnd() * Math.PI);
      }
      spots.push({ p: q.p, r: size * 1.5 }); n++;
    }
  };
  place(17, 0.1, 0.5, (t, a) => Math.sin(a) > -0.45, 0.055, 0.105);                                   // 몸통 (배 아래 비움)
  place(9, 0.58, 0.93, (t, a) => Math.abs(Math.atan2(Math.sin(a - Math.PI / 2), Math.cos(a - Math.PI / 2))) > 0.8, 0.035, 0.06); // 목 (갈기 자리 비움)
  // 꼬리: 엉덩이에서 아래로 늘어진 굵은 꼬리 + 나뭇잎 모양 갈색 술
  piece(parts, new THREE.CylinderGeometry(0.025, 0.035, 0.5, 10), C, M(0, 1.2, -0.62, 1, 1, 1, 0.35));
  piece(parts, SS, DARK, M(0, 0.95, -0.71, 0.055, 0.11, 0.035, 0.35));
  GIRAFFE = mergeGeometries(parts);
  return GIRAFFE;
}

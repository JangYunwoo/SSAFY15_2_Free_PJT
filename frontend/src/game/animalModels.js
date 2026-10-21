import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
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
  // 바닥 + 나무 좌석
  piece(parts, new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2), '#cfc4b0', M(0, -0.12, 0.05, 0.6, 1, 0.92));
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
export function giraffeGeometry() {
  if (GIRAFFE) return GIRAFFE;
  const parts = [], C = '#f6c45e', SPOT = '#b8702f', CREAM = '#fbe6c0', HOOF = '#6b4a33';
  // 몸통 (배 쪽은 크림색)
  const bodyM = M(0, 1.32, 0, 0.36, 0.34, 0.55);
  piece(parts, SPH, (c, x, y) => c.copy(soft(y < 1.12 ? CREAM : C)), bodyM);
  // 다리: 아래로 가늘어지는 기둥 + 무릎 혹 + 발굽
  for (const [x, z] of [[-0.19, -0.32], [0.19, -0.32], [-0.19, 0.32], [0.19, 0.32]]) {
    piece(parts, new THREE.CylinderGeometry(0.085, 0.065, 1.12, 10), C, M(x, 0.62, z));
    piece(parts, SPH_S, C, M(x, 0.62, z, 0.09));
    piece(parts, new THREE.CylinderGeometry(0.075, 0.085, 0.12, 10), HOOF, M(x, 0.06, z));
  }
  // 목: 몸통 앞에서 비스듬히 위로
  const neckA = new V(0, 1.45, 0.36), neckB = new V(0, 2.42, 0.62), mid = neckA.clone().add(neckB).multiplyScalar(0.5), len = neckA.distanceTo(neckB);
  const neckQ = new THREE.Quaternion().setFromUnitVectors(new V(0, 1, 0), neckB.clone().sub(neckA).normalize());
  piece(parts, new THREE.CylinderGeometry(0.1, 0.16, len, 14), C, new THREE.Matrix4().compose(mid, neckQ, new V(1, 1, 1)));
  // 머리 + 주둥이 + 귀 + 뿔 + 눈
  piece(parts, SPH, C, M(0, 2.6, 0.72, 0.17, 0.16, 0.25, 0.15));
  piece(parts, SPH, CREAM, M(0, 2.54, 0.92, 0.135, 0.11, 0.12));
  for (const sx of [-1, 1]) {
    piece(parts, SPH_S, '#5a3a24', M(sx * 0.05, 2.55, 1.03, 0.018, 0.012, 0.01)); // 콧구멍
    piece(parts, SPH_S, C, M(sx * 0.2, 2.72, 0.62, 0.11, 0.04, 0.05, 0, sx * 0.4, sx * 0.5)); // 귀
    piece(parts, new THREE.CylinderGeometry(0.025, 0.03, 0.16, 8), C, M(sx * 0.07, 2.8, 0.64, 1, 1, 1, -0.2, 0, -sx * 0.15)); // 뿔
    piece(parts, SPH_S, SPOT, M(sx * 0.082, 2.88, 0.62, 0.042));
    piece(parts, SPH_S, '#2b1d14', M(sx * 0.12, 2.66, 0.86, 0.03, 0.04, 0.025));
    piece(parts, SPH_S, '#ffffff', M(sx * 0.125, 2.675, 0.88, 0.011));
    piece(parts, SPH_S, '#ffb3a0', onSurface(new V(sx * 0.13, 2.56, 0.88), new V(sx, -0.1, 0.6), 0.04, 0.025, 0.01)); // 볼터치
  }
  // 무늬: 몸통 위쪽·옆과 목에 둥근 무늬를 드문드문 고르게 (표면에 납작하게 붙여 튀어나오지 않게, 몸통 색에 가까운 부드러운 갈색)
  const PATCH = '#d98f3e', gold = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < 14; i++) {
    const y = 0.75 - (i / 13) * 1.05, r = Math.sqrt(Math.max(0, 1 - y * y)), a = i * gold;
    const d = new V(r * Math.cos(a), y, r * Math.sin(a));
    if (Math.abs(d.x) < 0.25 && d.y > 0.55) continue; // 등 한가운데는 비움
    const p = new V(d.x * 0.36, 1.32 + d.y * 0.34, d.z * 0.55), n = new V(d.x / 0.36, d.y / 0.34, d.z / 0.55).normalize();
    piece(parts, SPH_S, PATCH, onSurface(p.addScaledVector(n, -0.004), n, 0.085, 0.075, 0.008));
  }
  for (let i = 0; i < 6; i++) {
    const t = 0.15 + (i / 6) * 0.7, side = i % 2 ? 1 : -1, p = neckA.clone().lerp(neckB, t), r = 0.16 - t * 0.06;
    const n = new V(side, 0, 0); // 목은 y-z 평면에 기울어 있어서 x 방향이 목 옆면에 수직
    piece(parts, SPH_S, PATCH, onSurface(p.addScaledVector(n, r * 0.98), n, 0.05, 0.06, 0.008));
  }
  // 꼬리 + 끝 술
  piece(parts, new THREE.CylinderGeometry(0.02, 0.025, 0.5, 6), C, M(0, 1.22, -0.58, 1, 1, 1, 0.35));
  piece(parts, SPH_S, '#5a3a24', M(0, 0.98, -0.66, 0.05, 0.09, 0.05));
  GIRAFFE = mergeGeometries(parts);
  return GIRAFFE;
}

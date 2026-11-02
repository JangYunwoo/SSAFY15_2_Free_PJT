// ============================================================
//  💕 남산서울타워 사랑의 자물쇠 (landmarks.js namsan 이 부름 · 좌표는 남산 부지 가운데 기준)
//  - 타워 남쪽 금속 난간 (기둥 · 가로대 셋 · 세로 살) 에 자물쇠 수백 개가 빽빽하게 (네모 · 하트 · 여러 색)
//  - 양 끝: 자물쇠가 주렁주렁 달린 자물쇠 나무 두 그루 (멀리서도 알록달록한 덩어리로 보임)
//  - 가운데 앞: 전구 두른 분홍 하트 포토존 · 기둥 머리 하트 · 난간 위 분홍 전구줄 (밤에 빛 번짐)
//  - 자물쇠는 모양마다 InstancedMesh 하나 (색은 instanceColor) · 나머지는 랜드마크 Merger 로 합침
// ============================================================
import * as THREE from 'three';
import { basic, toonMat } from './toon.js';
import { rng } from './rng.js';

const Z = 2.0, X0 = -2.5, X1 = 2.5;               // 난간 줄 (타워 남쪽)
const RAILS = [0.24, 0.44, 0.64];                  // 가로대 높이
const METAL = '#4a5560', RAIL = '#5d6873', PINK = '#ff6b8f';
const LOCK_COLORS = ['#ff5d8f', '#ff8fab', '#ffd23f', '#ff7a45', '#9b5de5', '#3fb8e8', '#57cc99', '#e8413a', '#ffffff', '#f7a8d8', '#ffb347'];
const HEART_AT = { x: 1.15, z: Z + 0.32, w: 1.15 };  // 하트 포토존 (난간 바로 앞 · 자물쇠 찾기 입구 x −1.2 와 떨어짐)
const TREES = [[X0 - 0.5, Z], [X1 + 0.5, Z]];      // 자물쇠 나무

function heartShape(w, hole = 0) {
  const s = new THREE.Shape(), k = w / 2;
  const path = (p, r) => {
    p.moveTo(0, -r * 0.95);
    p.bezierCurveTo(r * 0.55, -r * 0.45, r * 1.05, -r * 0.1, r * 1.0, r * 0.35);
    p.bezierCurveTo(r * 0.95, r * 0.85, r * 0.3, r * 1.0, 0, r * 0.55);
    p.bezierCurveTo(-r * 0.3, r * 1.0, -r * 0.95, r * 0.85, -r * 1.0, r * 0.35);
    p.bezierCurveTo(-r * 1.05, -r * 0.1, -r * 0.55, -r * 0.45, 0, -r * 0.95);
  };
  path(s, k);
  if (hole) { const h = new THREE.Path(); path(h, k - hole); s.holes.push(h); }
  return s;
}
// 하트 둘레 점 (전구 · 자물쇠 자리): 위 ShapePath 를 따라 고르게
function heartRim(w, n, inset = 0) {
  const pts = heartShape(w - inset * 2).getSpacedPoints(n);
  return pts.slice(0, n);
}

export function buildLoveLocks({ M, add, col, colC, world, l, s = 1 }) {
  const R = rng(20261102);
  // 바닥: 난간 앞뒤 연한 돌판 + 하트 무늬 (자물쇠 마당이 따로 보이게)
  M.box(X1 - X0 + 1.6, 0.03, 1.5, '#efe3d3', 0, 0.015, Z + 0.25);
  M.box(X1 - X0 + 1.7, 0.035, 0.06, '#d9c4ae', 0, 0.018, Z + 1.0);
  for (const x of [-1.9, -0.2, 2.2]) M.geom(new THREE.ShapeGeometry(heartShape(0.32)), '#ffb3c6', x, 0.034, Z + 0.62, 0, 1, 1, 1, -Math.PI / 2);

  // 난간: 기둥 (머리에 작은 하트) · 가로대 셋 · 세로 살
  const posts = [];
  for (let i = 0; i <= 8; i++) {
    const x = X0 + (i / 8) * (X1 - X0); posts.push(x);
    M.box(0.07, 0.78, 0.07, METAL, x, 0.39, Z);
    M.geom(new THREE.ExtrudeGeometry(heartShape(0.13), { depth: 0.04, bevelEnabled: false }).translate(0, 0, -0.02), PINK, x, 0.86, Z);
  }
  for (const y of RAILS) M.box(X1 - X0, 0.035, 0.035, RAIL, 0, y, Z);
  for (let x = X0 + 0.11; x < X1 - 0.05; x += 0.11) M.box(0.015, 0.5, 0.015, RAIL, x, 0.44, Z);
  col(X0 - 0.1, X1 + 0.1, Z - 0.1, Z + 0.1);

  // 자물쇠: 고리를 가로대에 걸고 몸통이 아래로 매달림 (앞뒤 양면 · 조금씩 기울어짐)
  const locks = [];
  for (const y of RAILS) for (const side of [1, -1]) for (let x = X0 + 0.05; x < X1 - 0.04; x += 0.05 + R() * 0.03) {
    if (posts.some((p) => Math.abs(p - x) < 0.05) || R() < 0.12) continue;
    locks.push({ x, y, z: Z + side * 0.035, yaw: (side > 0 ? 0 : Math.PI) + (R() - 0.5) * 0.5, roll: (R() - 0.5) * 0.5, sc: 0.85 + R() * 0.35 });
  }
  // 자물쇠 나무: 금속 줄기 + 가지 다섯 · 가지 끝마다 자물쇠 덩어리
  for (const [tx, tz] of TREES) {
    M.cyl(0.05, 0.08, 1.15, METAL, tx, 0.575, tz, 8);
    M.cyl(0.22, 0.26, 0.12, '#8a8f96', tx, 0.06, tz, 12);
    for (let b = 0; b < 5; b++) {
      const a = (b / 5) * Math.PI * 2 + 0.3, y0 = 0.75 + (b % 3) * 0.12, len = 0.42;
      const tip = { x: tx + Math.cos(a) * len * 0.8, y: y0 + len * 0.55, z: tz + Math.sin(a) * len * 0.8 };
      const g = new THREE.CylinderGeometry(0.022, 0.032, len, 6).translate(0, len / 2, 0);
      M.geom(g, METAL, tx, y0, tz, -a, 1, 1, 1, 0, -0.95); // Z 축으로 눕힌 뒤(+Y → +X) Y 축으로 a 방향
      for (let k = 0; k < 44; k++) { // 끝 둘레 공 모양으로 빽빽하게
        const u = R() * Math.PI * 2, v = Math.acos(2 * R() - 1), r = 0.08 + Math.sqrt(R()) * 0.17;
        locks.push({ x: tip.x + Math.sin(v) * Math.cos(u) * r, y: tip.y + Math.cos(v) * r * 0.8, z: tip.z + Math.sin(v) * Math.sin(u) * r, yaw: u, roll: (R() - 0.5) * 0.8, sc: 0.85 + R() * 0.3 });
      }
    }
    colC(tx, tz, 0.3);
  }

  // 하트 포토존: 두꺼운 분홍 하트 테두리 (구멍으로 사진) + 두 다리 + 둘레 전구 · 테두리에도 자물쇠
  const H = HEART_AT, hy = 0.95;
  M.geom(new THREE.ExtrudeGeometry(heartShape(H.w, 0.13), { depth: 0.09, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 1, curveSegments: 18 }).translate(0, 0, -0.045), PINK, H.x, hy, H.z);
  for (const dx of [-0.16, 0.16]) M.box(0.06, hy - 0.45, 0.06, '#e8e2ea', H.x + dx, (hy - 0.45) / 2, H.z);
  M.box(0.6, 0.05, 0.25, '#e8e2ea', H.x, 0.025, H.z);
  const bulbs = heartRim(H.w, 22, 0.065);
  {
    const im = new THREE.InstancedMesh(new THREE.SphereGeometry(0.028, 8, 6), basic({ color: '#fff3c4' }), bulbs.length), o = new THREE.Object3D();
    bulbs.forEach((p, i) => { o.position.set(H.x + p.x, hy + p.y, H.z + 0.06); o.updateMatrix(); im.setMatrixAt(i, o.matrix); });
    add(im);
  }
  heartRim(H.w, 16, 0.065).forEach((p, i) => { if (i % 2) locks.push({ x: H.x + p.x, y: hy + p.y - 0.03, z: H.z - 0.07, yaw: Math.PI + (R() - 0.5) * 0.4, roll: (R() - 0.5) * 0.6, sc: 1 }); });
  colC(H.x, H.z, 0.25);

  // 난간 위 전구줄: 기둥 사이로 살짝 처진 줄 + 분홍 · 노랑 전구
  {
    const pts = [], wire = [];
    for (let i = 0; i < posts.length - 1; i++) {
      const a = posts[i], b = posts[i + 1];
      for (let k = 0; k <= 6; k++) { const t = k / 6, x = a + (b - a) * t, y = 0.82 - Math.sin(Math.PI * t) * 0.07; wire.push(new THREE.Vector3(x, y, Z)); if (k && k < 6 && k % 2 === 1) pts.push([x, y - 0.03]); }
    }
    M.geom(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(wire), 120, 0.006, 4, false), '#3a3f46');
    const im = new THREE.InstancedMesh(new THREE.SphereGeometry(0.03, 8, 6), basic({ color: '#ffffff' }), pts.length), o = new THREE.Object3D(), c = new THREE.Color();
    pts.forEach(([x, y], i) => { o.position.set(x, y, Z); o.updateMatrix(); im.setMatrixAt(i, o.matrix); im.setColorAt(i, c.set(i % 2 ? '#ffd6e4' : '#fff1b8')); });
    add(im);
    for (const x of [-1.6, 0, 1.6]) world.glowSpots?.push([l.x + x * s, (world.groundY?.(l.x, l.z) || 0) + 0.3, l.z + Z * s, 1.6, '#ff9ec0', [l.x, l.z]]);
  }

  // 자물쇠 그리기: 네모 몸통 · 하트 몸통 · 은색 고리 (모양마다 InstancedMesh 하나)
  const bodyGeo = new THREE.BoxGeometry(0.075, 0.07, 0.026).translate(0, -0.075, 0);
  const heartGeo = new THREE.ExtrudeGeometry(heartShape(0.1), { depth: 0.024, bevelEnabled: false, curveSegments: 6 }).translate(0, -0.08, -0.012);
  const shackleGeo = new THREE.TorusGeometry(0.026, 0.0075, 5, 10, Math.PI).translate(0, -0.035, 0);
  const kinds = locks.map(() => (R() < 0.3 ? 1 : 0)), counts = [kinds.filter((k) => !k).length, kinds.filter((k) => k).length];
  const ims = [bodyGeo, heartGeo].map((g, k) => new THREE.InstancedMesh(g, toonMat({ color: '#ffffff' }), counts[k]));
  const shackles = new THREE.InstancedMesh(shackleGeo, toonMat({ color: '#cfd5dd' }), locks.length);
  const o = new THREE.Object3D(), c = new THREE.Color(), n = [0, 0];
  locks.forEach((L, i) => {
    o.position.set(L.x, L.y, L.z); o.rotation.set(0, L.yaw, L.roll); o.scale.setScalar(L.sc); o.updateMatrix();
    shackles.setMatrixAt(i, o.matrix);
    const k = kinds[i], im = ims[k];
    im.setMatrixAt(n[k], o.matrix); im.setColorAt(n[k], c.set(LOCK_COLORS[Math.floor(R() * LOCK_COLORS.length)])); n[k]++;
  });
  for (const im of [...ims, shackles]) { im.castShadow = true; im.computeBoundingSphere(); add(im); }
  return { locks: locks.length };
}

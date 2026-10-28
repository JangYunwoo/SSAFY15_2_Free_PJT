// ============================================================
//  가구 모형 (가구점 진열 · 내 집 배치) — 동글스울 동글동글 그림체
//  item: shared/items.json 의 가구 { style, colors, size:[가로, 세로] }
// ============================================================
import * as THREE from 'three';
import { box } from './world.js';
import { toonMat } from './toon.js';

const GC = {};
const sphere = (r, color, x, y, z, parent, sx = 1, sy = 1, sz = 1) => {
  const m = new THREE.Mesh(GC.s ||= new THREE.SphereGeometry(1, 16, 12), toonMat(color));
  m.position.set(x, y, z); m.scale.set(r * sx, r * sy, r * sz); parent.add(m); return m;
};
const cylinder = (rt, rb, h, color, x, y, z, parent, seg = 16) => {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), toonMat(color));
  m.position.set(x, y, z); parent.add(m); return m;
};

export function makeFurniture(item) {
  const g = new THREE.Group();
  const c = item.colors[0], wood = '#c99468', dark = '#a8743f';
  switch (item.style) {
    case 'sofa':
      box(2.2, 0.45, 0.9, c, 0, 0.32, 0, g);
      box(2.2, 0.7, 0.25, c, 0, 0.75, -0.35, g);
      for (const sx of [-1, 1]) box(0.25, 0.6, 0.9, c, sx * 1.0, 0.55, 0, g);
      for (const sx of [-0.5, 0.5]) box(0.95, 0.15, 0.7, '#ffffff', sx, 0.6, 0.05, g);
      break;
    case 'table':
      cylinder(0.6, 0.6, 0.1, c, 0, 0.72, 0, g, 24);
      cylinder(0.07, 0.1, 0.7, dark, 0, 0.36, 0, g, 10);
      cylinder(0.3, 0.32, 0.06, dark, 0, 0.03, 0, g, 16);
      break;
    case 'chair':
      box(0.62, 0.1, 0.62, c, 0, 0.48, 0, g);
      box(0.62, 0.62, 0.1, c, 0, 0.82, -0.26, g);
      for (const [dx, dz] of [[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]]) box(0.08, 0.46, 0.08, dark, dx, 0.23, dz, g);
      break;
    case 'bed':
      box(1.6, 0.4, 2.4, wood, 0, 0.25, 0, g);
      box(1.5, 0.22, 2.2, '#ffffff', 0, 0.55, 0.05, g);
      box(1.52, 0.18, 1.5, c, 0, 0.62, 0.4, g);
      box(0.9, 0.2, 0.45, '#ffffff', 0, 0.72, -0.75, g);
      box(1.6, 0.9, 0.15, wood, 0, 0.6, -1.15, g);
      break;
    case 'lamp':
      cylinder(0.25, 0.28, 0.06, dark, 0, 0.03, 0, g);
      cylinder(0.04, 0.04, 1.5, dark, 0, 0.78, 0, g, 8);
      cylinder(0.18, 0.32, 0.38, c, 0, 1.6, 0, g);
      g.userData.light = sphere(0.12, '#fff4d0', 0, 1.48, 0, g);
      break;
    case 'shelf':
      box(1.6, 1.8, 0.45, c, 0, 0.9, 0, g);
      for (const y of [0.45, 0.95, 1.45]) {
        box(1.45, 0.06, 0.38, '#8a5e44', 0, y - 0.2, 0.03, g);
        for (let i = 0; i < 6; i++) box(0.14, 0.32 + (i % 3) * 0.05, 0.26, ['#ff8fa3', '#7bc8f6', '#ffd166', '#7fcb98'][(i + y * 3) % 4 | 0], -0.55 + i * 0.2, y, 0.05, g);
      }
      break;
    case 'plant':
      cylinder(0.24, 0.18, 0.4, c, 0, 0.2, 0, g);
      sphere(0.35, '#55b86e', 0, 0.7, 0, g); sphere(0.25, '#46a35e', 0.2, 0.9, 0.1, g); sphere(0.22, '#6acb80', -0.18, 0.95, -0.05, g);
      break;
    case 'rug': {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 0.04, 32), toonMat(c));
      m.position.y = 0.03; g.add(m);
      const r2 = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.045, 32), toonMat('#ffffff'));
      r2.position.y = 0.035; g.add(r2);
      break;
    }
    case 'tv':
      box(0.95, 0.55, 0.6, '#c99468', 0, 0.28, 0, g);
      box(0.9, 0.7, 0.6, c, 0, 0.9, 0, g);
      box(0.62, 0.48, 0.05, '#3a3150', -0.08, 0.9, 0.3, g);
      sphere(0.05, '#ff8fa3', 0.34, 1.05, 0.31, g); sphere(0.05, '#7bc8f6', 0.34, 0.88, 0.31, g);
      break;
    case 'piano':
      box(1.6, 1.0, 0.6, c, 0, 0.75, -0.1, g);
      box(1.5, 0.08, 0.3, '#ffffff', 0, 0.85, 0.32, g);
      for (let i = 0; i < 7; i++) box(0.1, 0.05, 0.18, '#3b3b44', -0.6 + i * 0.2, 0.9, 0.26, g);
      for (const sx of [-0.7, 0.7]) box(0.08, 0.45, 0.08, c, sx, 0.22, 0.3, g);
      break;
    case 'fridge':
      box(0.85, 1.7, 0.75, c, 0, 0.85, 0, g);
      box(0.84, 0.03, 0.02, '#8fb8d0', 0, 1.15, 0.38, g);
      for (const y of [0.6, 1.4]) box(0.05, 0.3, 0.05, '#ffffff', 0.3, y, 0.4, g);
      break;
    case 'trophy': {
      // 레이싱 리그 트로피: 받침 + 손잡이 컵 + 꼭대기에 작은 차 모형
      const c2 = item.colors?.[1] || '#3b3b44';
      box(0.6, 0.25, 0.6, c2, 0, 0.13, 0, g);
      cylinder(0.08, 0.12, 0.35, c, 0, 0.42, 0, g);
      cylinder(0.3, 0.14, 0.4, c, 0, 0.8, 0, g);
      for (const sx of [-1, 1]) sphere(0.1, c, sx * 0.32, 0.85, 0, g, 0.6, 1.2, 0.6);
      box(0.42, 0.1, 0.2, '#ff6b6b', 0, 1.06, 0, g);
      box(0.2, 0.08, 0.16, '#1f2a44', -0.02, 1.14, 0, g);
      for (const sx of [-0.14, 0.14]) for (const sz of [-0.1, 0.1]) cylinder(0.04, 0.04, 0.04, '#222222', sx, 1.02, sz, g, 8).rotation.x = Math.PI / 2;
      break;
    }
    case 'cushion':
      sphere(0.4, c, 0, 0.12, 0, g, 1, 0.3, 1);
      sphere(0.07, '#ffffff', 0, 0.24, 0, g);
      break;
    default:
      box(0.8, 0.8, 0.8, c, 0, 0.4, 0, g);
  }
  g.userData.item = item;
  return g;
}

// 놓을 자리 미리보기 (반투명)
export function ghostOf(group) {
  const g = group.clone(true);
  const shadows = [];
  g.traverse((o) => {
    if (!o.isMesh) return;
    if (o.userData.blobShadow) { shadows.push(o); return; }
    const translucent = (material) => {
      const copy = material.clone();
      copy.transparent = true;
      copy.opacity = 0.72;
      copy.depthWrite = false;
      return copy;
    };
    o.material = Array.isArray(o.material) ? o.material.map(translucent) : translucent(o.material);
  });
  for (const shadow of shadows) shadow.parent.remove(shadow);
  return g;
}

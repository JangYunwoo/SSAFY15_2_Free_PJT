import * as THREE from 'three';
import { charMat } from './toon.js';

// 경동시장 과일 심부름에서 바닥에 떨어진 과일 (사과 · 포도 · 망고)
//  말랑한 3D 아이콘 느낌: 회전체 몸통 + 휜 꼭지 + 잎, 주민과 같은 부드러운 그늘(charMat)
//  모양·재질은 모든 과일이 같이 씀 → 지울 때 dispose 하지 않음 (userData.shared)
export const FRUIT_KINDS = ['apple', 'grape', 'mango'];

let G = null;
function shared() {
  if (G) return G;
  // 사과: 위가 조금 더 넓고 위아래가 쏙 들어간 회전체
  const R = 0.22, pts = [];
  for (let k = 0; k <= 24; k++) {
    const a = -Math.PI / 2 + (Math.PI * k) / 24, s = Math.sin(a);
    const r = R * Math.cos(a) * (1 + 0.1 * s);
    const edge = 1 - r / R;
    const y = R * 0.9 * s - (s > 0 ? 0.07 : -0.03) * edge ** 4; // 위·아래 꼭지 자리가 안쪽으로 오목
    pts.push(new THREE.Vector2(Math.max(r, 0.0001), y));
  }
  const apple = new THREE.LatheGeometry(pts, 28);
  // 잎: 가운데가 볼록한 납작한 방추형 (y 축으로 뻗음)
  const leafPts = [];
  for (let k = 0; k <= 12; k++) { const t = k / 12; leafPts.push(new THREE.Vector2(Math.max(0.055 * Math.sin(Math.PI * t) ** 0.85, 0.0001), 0.17 * t)); }
  const leaf = new THREE.LatheGeometry(leafPts, 14); leaf.scale(1, 1, 0.28);
  // 휜 꼭지 + 둥근 끝
  const stemCurve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(-0.015, 0.08, 0), new THREE.Vector3(0.03, 0.14, 0));
  const stem = new THREE.TubeGeometry(stemCurve, 8, 0.022, 8, false);
  const stemCap = new THREE.SphereGeometry(0.022, 8, 6); stemCap.translate(0.03, 0.14, 0);
  const grape = new THREE.SphereGeometry(0.078, 16, 12);
  // 망고: 길쭉한 콩팥 모양 + 아래 노랑 → 위 주황빛 그라데이션 (정점 색)
  const mango = new THREE.SphereGeometry(1, 28, 20), pos = mango.attributes.position, col = [], c = new THREE.Color();
  const yellow = new THREE.Color('#e6c548'), orange = new THREE.Color('#ee7a3c');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const bx = x * 0.17 + 0.05 * (1 - y * y) * (x < 0 ? 0.4 : 1) - 0.03 * y * y, by = y * 0.25, bz = z * 0.15;
    pos.setXYZ(i, bx, by, bz);
    c.copy(yellow).lerp(orange, THREE.MathUtils.smoothstep(y * 0.8 + x * 0.35, -0.6, 0.9)); col.push(c.r, c.g, c.b);
  }
  mango.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); mango.rotateZ(-0.35); mango.computeVertexNormals();
  G = {
    apple, leaf, stem, stemCap, grape, mango,
    appleMat: charMat('#86bf4a'), grapeMat: charMat('#8e6bc4'), stemMat: charMat('#8a5a2b'), leafMat: charMat('#6aa83a'),
    mangoMat: charMat({ color: '#ffffff', vertexColors: true }),
  };
  return G;
}

function mesh(geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.userData.shared = true; return m;
}
// 꼭지 + 잎 (꼭지 밑동이 (x, y, z), lean: 잎이 기우는 정도)
function topper(g, s, x, y, z, lean = 1) {
  g.add(mesh(s.stem, s.stemMat, x, y, z), mesh(s.stemCap, s.stemMat, x, y, z));
  const leaf = mesh(s.leaf, s.leafMat, x + 0.02, y + 0.08, z);
  leaf.rotation.set(0.25, 0, -1.05 * lean);
  g.add(leaf);
}

// 과일 하나 (가운데가 원점, 높이 0.45 안팎)
export function makeFruitModel(kind) {
  const s = shared(), g = new THREE.Group();
  if (kind === 'grape') {
    // 위가 넓고 아래로 갈수록 좁아지는 송이: 층마다 둥글게 몇 알씩
    const rows = [[0.12, 0.085, 4, 0], [0.13, 0, 1, 0], [0.01, 0.075, 4, 0.8], [0.01, 0, 1, 0], [-0.1, 0.06, 3, 0.3], [-0.19, 0, 1, 0]];
    for (const [y, rr, n, off] of rows) {
      for (let k = 0; k < n; k++) { const a = off + (Math.PI * 2 * k) / n; g.add(mesh(s.grape, s.grapeMat, Math.cos(a) * rr, y, Math.sin(a) * rr)); }
    }
    topper(g, s, 0, 0.17, 0);
  } else if (kind === 'mango') {
    g.add(mesh(s.mango, s.mangoMat));
    const stem = mesh(s.stem, s.stemMat, 0.06, 0.2, 0); stem.scale.setScalar(0.5);
    const leaf = mesh(s.leaf, s.leafMat, 0.04, 0.22, 0); leaf.rotation.set(0.2, 0, 1.15);
    g.add(stem, leaf);
  } else {
    g.add(mesh(s.apple, s.appleMat));
    topper(g, s, 0, 0.13, 0);
  }
  return g;
}

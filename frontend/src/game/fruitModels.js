import * as THREE from 'three';
import { charMat } from './toon.js';

// 농부의마켓 과일 (과일 심부름 바닥 과일 · 가판대 진열)
//  말랑한 3D 아이콘 느낌: 회전체 몸통 + 휜 꼭지 + 잎, 주민과 같은 부드러운 그늘(charMat)
//  모양·재질은 모든 과일이 같이 씀 → 지울 때 dispose 하지 않음 (userData.shared)
export const FRUIT_KINDS = ['apple', 'grape', 'mango', 'banana', 'orange', 'peach'];

const lathe = (pts, seg) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(Math.max(r, 0.0001), y)), seg);
// 정점마다 색 (fn(x, y, z) → THREE.Color)
function paint(geo, fn) {
  const pos = geo.attributes.position, col = [];
  for (let i = 0; i < pos.count; i++) { const c = fn(pos.getX(i), pos.getY(i), pos.getZ(i)); col.push(c.r, c.g, c.b); }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return geo;
}

let G = null;
function shared() {
  if (G) return G;
  const c = new THREE.Color(), mix = (a, b, t) => c.copy(a).lerp(b, THREE.MathUtils.clamp(t, 0, 1));
  // 사과: 위가 조금 더 넓고 위아래가 쏙 들어간 회전체
  const R = 0.22, applePts = [];
  for (let k = 0; k <= 24; k++) {
    const a = -Math.PI / 2 + (Math.PI * k) / 24, s = Math.sin(a);
    const r = R * Math.cos(a) * (1 + 0.1 * s);
    const edge = 1 - r / R;
    applePts.push([r, R * 0.9 * s - (s > 0 ? 0.07 : -0.03) * edge ** 4]); // 위·아래 꼭지 자리가 안쪽으로 오목
  }
  const apple = lathe(applePts, 28);
  // 잎: 가운데가 볼록한 납작한 방추형 (y 축으로 뻗음)
  const leafPts = [];
  for (let k = 0; k <= 12; k++) { const t = k / 12; leafPts.push([0.055 * Math.sin(Math.PI * t) ** 0.85, 0.17 * t]); }
  const leaf = lathe(leafPts, 14); leaf.scale(1, 1, 0.28);
  // 휜 꼭지 + 둥근 끝
  const stemCurve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(-0.015, 0.08, 0), new THREE.Vector3(0.03, 0.14, 0));
  const stem = new THREE.TubeGeometry(stemCurve, 8, 0.022, 8, false);
  const stemCap = new THREE.SphereGeometry(0.022, 8, 6); stemCap.translate(0.03, 0.14, 0);
  const grape = new THREE.SphereGeometry(0.078, 16, 12);

  // 망고: 길쭉한 콩팥 모양 + 아래 노랑 → 위 주황빛
  const mango = new THREE.SphereGeometry(1, 28, 20);
  {
    const pos = mango.attributes.position, yellow = new THREE.Color('#e6c548'), orange = new THREE.Color('#ee7a3c');
    paint(mango, (x, y) => mix(yellow, orange, THREE.MathUtils.smoothstep(y * 0.8 + x * 0.35, -0.6, 0.9)));
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      pos.setXYZ(i, x * 0.17 + 0.05 * (1 - y * y) * (x < 0 ? 0.4 : 1) - 0.03 * y * y, y * 0.25, z * 0.15);
    }
    mango.rotateZ(-0.35); mango.computeVertexNormals();
  }

  // 바나나 한 개: 가는 방추형을 활처럼 휨, 양 끝은 갈색 · 꼭지 쪽은 연두빛 (꼭지 끝이 원점, 아래로 늘어짐)
  const L = 0.36, bend = 1.1, BR = L / bend;
  const banana = lathe(Array.from({ length: 17 }, (_, k) => { const t = k / 16; return [0.012 + 0.048 * Math.sin(Math.PI * t) ** 0.55, L * t]; }), 7);
  {
    const yellow = new THREE.Color('#f5d34a'), green = new THREE.Color('#b9c94a'), brown = new THREE.Color('#6b4a26');
    paint(banana, (x, y) => { const t = y / L; return t < 0.05 || t > 0.95 ? brown : mix(yellow, green, (t - 0.7) * 2.5); });
    const pos = banana.attributes.position, top = new THREE.Vector2(BR * (1 - Math.cos(bend / 2)), BR * Math.sin(bend / 2));
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), a = (y / L - 0.5) * bend;
      pos.setXYZ(i, BR * (1 - Math.cos(a)) - x * Math.cos(a) - top.x, BR * Math.sin(a) + x * Math.sin(a) - top.y, z);
    }
    banana.computeVertexNormals();
  }

  // 오렌지: 살짝 납작한 구
  const orange = new THREE.SphereGeometry(0.2, 24, 18); orange.scale(1, 0.92, 1);
  const nub = new THREE.CylinderGeometry(0.03, 0.035, 0.03, 8); nub.translate(0, 0.19, 0);

  // 복숭아: 한쪽에 골이 진 구 + 위쪽 분홍 → 아래 노랑
  const peach = new THREE.SphereGeometry(0.2, 26, 20);
  {
    const pos = peach.attributes.position, pink = new THREE.Color('#f4877c'), cream = new THREE.Color('#f7cf7a');
    paint(peach, (x, y, z) => mix(cream, pink, 0.55 + y * 2.2 + z * 1.5));
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), k = 1 - (z > 0 ? 0.08 * Math.exp(-((x / 0.035) ** 2)) : 0);
      pos.setXYZ(i, x * k, y * 0.95 * (y > 0.17 ? 0.97 : 1), z * k);
    }
    peach.computeVertexNormals();
  }

  // 수박: 가로로 긴 타원체 + 구불구불한 진초록 줄무늬
  const melon = new THREE.SphereGeometry(1, 48, 32);
  {
    const light = new THREE.Color('#79b84a'), dark = new THREE.Color('#2f6b2c');
    paint(melon, (x, y, z) => mix(light, dark, THREE.MathUtils.smoothstep(Math.sin(Math.atan2(z, y) * 9 + Math.sin(x * 9) * 0.7), -0.1, 0.4)));
    melon.scale(0.3, 0.24, 0.24);
  }

  G = {
    apple, leaf, stem, stemCap, grape, mango, banana, orange, nub, peach, melon,
    appleMat: charMat('#86bf4a'), redAppleMat: charMat('#e2483d'), grapeMat: charMat('#8e6bc4'), stemMat: charMat('#8a5a2b'), leafMat: charMat('#6aa83a'),
    orangeMat: charMat('#f59a2c'),
    paintMat: charMat({ color: '#ffffff', vertexColors: true }),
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

// 과일 하나 (가운데가 원점, 높이 0.45 안팎 · 수박은 더 큼)
//  kind: apple · redApple · grape · mango · banana · orange · peach · watermelon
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
    g.add(mesh(s.mango, s.paintMat));
    const stem = mesh(s.stem, s.stemMat, 0.06, 0.2, 0); stem.scale.setScalar(0.5);
    const leaf = mesh(s.leaf, s.leafMat, 0.04, 0.22, 0); leaf.rotation.set(0.2, 0, 1.15);
    g.add(stem, leaf);
  } else if (kind === 'banana') {
    // 꼭지(왼쪽 끝)에서 부채꼴로 벌어진 세 개, 웃는 입 모양으로 누움
    const bunch = new THREE.Group();
    [-0.5, 0, 0.5].forEach((a, i) => { const b = mesh(s.banana, s.paintMat, 0, i === 1 ? 0.04 : 0, 0); b.rotation.x = a; bunch.add(b); });
    const tip = mesh(s.stemCap, s.stemMat, -0.054, -0.252, 0); tip.scale.setScalar(1.8); bunch.add(tip); // stemCap 은 (0.03, 0.14) 에 있어서 키운 만큼 되돌림
    bunch.rotation.z = Math.PI / 2; bunch.scale.setScalar(1.25); bunch.position.x = -0.22;
    g.add(bunch);
  } else if (kind === 'orange') {
    g.add(mesh(s.orange, s.orangeMat), mesh(s.nub, s.stemMat));
    const leaf = mesh(s.leaf, s.leafMat, 0.02, 0.19, 0); leaf.rotation.set(0.2, 0, -1.2); leaf.scale.setScalar(0.85); g.add(leaf);
  } else if (kind === 'peach') {
    g.add(mesh(s.peach, s.paintMat));
    const leaf = mesh(s.leaf, s.leafMat, 0.01, 0.18, 0); leaf.rotation.set(0.3, 0, -1.1); g.add(leaf);
    const st = mesh(s.stem, s.stemMat, 0, 0.16, 0); st.scale.setScalar(0.4); g.add(st);
  } else if (kind === 'watermelon') {
    g.add(mesh(s.melon, s.paintMat));
    const st = mesh(s.stem, s.stemMat, 0, 0.22, 0); st.scale.setScalar(0.5); g.add(st);
  } else {
    g.add(mesh(s.apple, kind === 'redApple' ? s.redAppleMat : s.appleMat));
    topper(g, s, 0, 0.13, 0);
  }
  return g;
}

// 바닥(y = 0)에 닿게 내려놓은 과일 (가판대 진열용)
//  tilt: 옆으로 눕히는 각도 (포도 송이·망고처럼 서 있기 어려운 과일은 중력에 넘어진 듯 눕힘)
export function placeFruitModel(kind, scale = 1, tilt = 0) {
  const g = makeFruitModel(kind);
  g.scale.multiplyScalar(scale); g.rotation.z = tilt;
  g.position.y = -new THREE.Box3().setFromObject(g).min.y;
  const wrap = new THREE.Group(); wrap.add(g);
  return wrap;
}

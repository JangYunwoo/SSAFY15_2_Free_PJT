// 논현 가구 [식물·장식] 7종 모형: 백합 스탠드 · 벚꽃 화병 · 버섯 그루터기 · 마크라메 화분(천장) · 라탄 바구니 · 유리 테라리움 · 행잉 테라리움(벽)
//  유리는 반투명(glass) · 속 물건을 먼저 붙이고 유리를 나중에 붙임 (투명 순서)
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { THREE, box, sphere, cylinder, toonMat, glass, CEILING_Y } from './kit.js';

const UP = new THREE.Vector3(0, 1, 0);
const V = (p) => (p.isVector3 ? p : new THREE.Vector3(...p));
// 결정적 난수 (매번 같은 모양)
const rnd = (i, k = 0) => { const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
const dbl = (c) => toonMat({ color: c, side: THREE.DoubleSide });

// 두 점 사이 막대 (틀 · 다리 · 끈)
function bar(a, b, r, color, parent, seg = 8) {
  const A = V(a), B = V(b), d = B.clone().sub(A);
  const m = cylinder(r, r, d.length(), color, 0, 0, 0, parent, seg);
  m.position.copy(A).add(B).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(UP, d.normalize());
  return m;
}
// 곡선 관 (가지 · 끈 · 덩굴): 곡선도 돌려줌 (잎 · 꽃 붙일 자리)
function tube(pts, r, color, parent, seg = 20, rseg = 6) {
  const curve = new THREE.CatmullRomCurve3(pts.map(V));
  parent.add(new THREE.Mesh(new THREE.TubeGeometry(curve, seg, r, rseg, false), toonMat(color)));
  return curve;
}
// 잎: 납작한 타원 · base 에서 dir 쪽으로 len · 잎 면은 되도록 위(nrm)를 봄
function leaf(base, dir, len, wid, color, parent, nrm = [0, 1, 0]) {
  const y = V(dir).clone().normalize(), n = V(nrm).clone().normalize();
  let z = n.clone().sub(y.clone().multiplyScalar(n.dot(y)));
  if (z.lengthSq() < 1e-4) z = new THREE.Vector3(0, 0, 1).sub(y.clone().multiplyScalar(y.z));
  z.normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  const m = sphere(1, color, 0, 0, 0, parent);
  m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  m.scale.set(wid, len / 2, wid * 0.22);
  m.position.copy(V(base)).addScaledVector(y, len / 2);
  return m;
}
// 점 목록으로 면 (유리 벽 · 지붕): 삼각형 [a, b, c] 목록
function faces(tris, mat, parent) {
  const pos = [];
  for (const t of tris) for (const p of t) pos.push(...V(p).toArray());
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, mat); parent.add(m); return m;
}

// 작은 구 여러 개를 한 덩어리로 (꽃송이: 메시 수 줄임)
const BALL = new THREE.SphereGeometry(1, 8, 6);
function balls(list, color, parent) {
  const m4 = new THREE.Matrix4(), geos = list.map(([x, y, z, r, sy = 1]) => BALL.clone().applyMatrix4(m4.makeScale(r, r * sy, r).setPosition(x, y, z)));
  const m = new THREE.Mesh(mergeGeometries(geos), toonMat(color)); parent.add(m); return m;
}

// ---------- 백합 꽃: 여섯 갈래 나팔 (한 번만 만듦) ----------
let LILY = null;
function lilyGeo() {
  if (LILY) return LILY;
  const prof = [[0.012, 0], [0.026, 0.035], [0.05, 0.07], [0.09, 0.1], [0.13, 0.115], [0.15, 0.108]].map(([r, y]) => new THREE.Vector2(r, y));
  const geo = new THREE.LatheGeometry(prof, 36);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(z, x), t = y / 0.115;
    const k = 1 - t * 0.6 * (1 - Math.abs(Math.cos(3 * a)) ** 1.5); // 꽃잎 끝은 뾰족 · 사이는 오목
    p.setXYZ(i, x * k, y, z * k);
  }
  geo.computeVertexNormals();
  return (LILY = geo);
}
function lily(pos, dir, s, color, stamen, parent) {
  const d = V(dir).clone().normalize();
  const m = new THREE.Mesh(lilyGeo(), dbl(color));
  m.position.copy(V(pos)); m.quaternion.setFromUnitVectors(UP, d); m.scale.setScalar(s); parent.add(m);
  sphere(0.024 * s, stamen, 0, 0, 0, parent).position.copy(V(pos)).addScaledVector(d, 0.075 * s);
}

// ---------- 버섯 (그루터기 옆구리): 줄기 + 납작 갓 + 갓 밑면 ----------
function mushroom(a, y, s, R, cap, stem, parent) {
  const out = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
  const base = out.clone().multiplyScalar(R).setY(y);
  const tip = base.clone().addScaledVector(out, 0.045).add(new THREE.Vector3(0, s * 0.55, 0)); // 줄기가 갓 밑으로 보이게 위로 휨
  bar(base, tip, 0.022 * s / 0.07, stem, parent);
  const c = sphere(s, cap, tip.x, tip.y + 0.014, tip.z, parent, 1, 0.62, 1);
  c.rotation.set(out.z * 0.18, 0, -out.x * 0.18); // 바깥으로 살짝 기울임
  const gill = sphere(s * 0.98, stem, tip.x, tip.y - 0.002, tip.z, parent, 1, 0.24, 1); // 갓 밑 밝은 테가 보이게
  gill.rotation.copy(c.rotation);
}

// 라탄 바구니 몸 (㉒ 라탄 바구니 · 3차 담요 라탄 바구니 같이 씀): 가로로 긴 타원 바구니 (테 0.3) · 감아 올린 줄 · 양쪽 고리 손잡이 (0.42)
//  RT 줄 색 · RT2 짙은 줄 · 안쪽 색
export function rattanBasketBody(g, RT, RT2) {
  const bk = new THREE.Group(); bk.scale.x = 1.32; g.add(bk); // 가로로 긴 타원
  const prof = [[0, 0.01], [0.22, 0.01], [0.25, 0.06], [0.28, 0.29], [0.26, 0.29], [0.235, 0.06], [0, 0.04]];
  bk.add(new THREE.Mesh(new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 32), dbl(RT2)));
  // 감아 올린 굵은 줄 (층마다 색 번갈아)
  for (let i = 0; i < 6; i++) {
    const y = 0.04 + i * 0.047, r = 0.235 + (y - 0.04) / 0.25 * 0.045;
    const m = new THREE.Mesh(new THREE.TorusGeometry(r, 0.026, 6, 36), toonMat(i % 2 ? RT2 : RT)); m.rotation.x = Math.PI / 2; m.position.y = y; bk.add(m);
  }
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.285, 0.03, 8, 36), toonMat(RT)); rim.rotation.x = Math.PI / 2; rim.position.y = 0.3; bk.add(rim);
  // 양쪽 고리 손잡이 (꼰 줄: 두 가닥)
  for (const sx of [-1, 1]) {
    const hg = new THREE.Group(); hg.position.set(sx * 0.35, 0.29, 0); hg.rotation.z = -sx * 0.3; g.add(hg);
    for (const [c, rr, ry] of [[RT, 0.026, 0], [RT2, 0.014, 0.2]]) {
      const h = new THREE.Mesh(new THREE.TorusGeometry(0.12, rr, 6, 18, Math.PI), toonMat(c));
      h.rotation.y = Math.PI / 2; h.rotation.x = ry; h.position.x = ry ? sx * 0.01 : 0; hg.add(h);
    }
  }
}

export const PLANT_MODELS = {
  // ⑤ 백합 플라워 스탠드: 흰 세발 받침 (0.55) 위 백합 · 잎 꽃다발 · 높이 ≈ 1.42
  lily_flower_stand: (g) => {
    const [F, F2, ST, L, L2, SD] = ['#fafaf2', '#dde3cf', '#e8c04a', '#5e8c4a', '#3f6b33', '#ede6d8'];
    // 받침: 세 다리가 아래로 벌어짐 · 가운데 기둥 · 위 감싼 띠 · 중간 고리
    for (let i = 0; i < 3; i++) {
      const a = i * Math.PI * 2 / 3 + Math.PI / 6;
      bar([Math.cos(a) * 0.05, 0.58, Math.sin(a) * 0.05], [Math.cos(a) * 0.24, 0.02, Math.sin(a) * 0.24], 0.022, SD, g);
      sphere(0.03, SD, Math.cos(a) * 0.24, 0.025, Math.sin(a) * 0.24, g, 1, 0.6, 1);
    }
    cylinder(0.02, 0.02, 0.58, SD, 0, 0.3, 0, g);
    cylinder(0.085, 0.06, 0.12, SD, 0, 0.56, 0, g); // 감싼 띠
    cylinder(0.075, 0.075, 0.025, F2, 0, 0.53, 0, g);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.012, 6, 20), toonMat(SD)); ring.rotation.x = Math.PI / 2; ring.position.y = 0.3; g.add(ring);
    // 꽃다발 속 (초록 덩어리) · 줄기 묶음
    cylinder(0.05, 0.04, 0.16, L2, 0, 0.66, 0, g);
    sphere(0.27, L2, 0, 0.92, -0.02, g, 1.1, 0.75, 1);
    const C = new THREE.Vector3(0, 0.88, 0);
    // 뒤 · 옆으로 뻗은 긴 잎
    for (let i = 0; i < 16; i++) {
      const a = i / 16 * Math.PI * 2 + rnd(i) * 0.3, up = 0.35 + rnd(i, 1) * 0.9 + (Math.sin(a) < 0 ? 0.5 : 0);
      const dir = new THREE.Vector3(Math.cos(a), up, Math.sin(a) * 0.9);
      const len = 0.24 + rnd(i, 2) * 0.12;
      leaf(C.clone().addScaledVector(dir.clone().normalize(), 0.15), dir, len, 0.06, i % 2 ? L : L2, g);
    }
    // 위로 솟은 뾰족 잎 (뒤쪽)
    for (let i = 0; i < 7; i++) {
      const x = -0.24 + i * 0.08, dir = [x * 0.9, 1, -0.25 - rnd(i, 3) * 0.2];
      leaf([x * 0.6, 1.0, -0.12], dir, 0.32 + rnd(i, 4) * 0.12, 0.045, i % 2 ? L : L2, g, [0, 0, 1]);
    }
    // 백합: 둥근 돔 위에 바깥을 보며 핌
    for (let i = 0; i < 15; i++) {
      const t = (i + 0.5) / 15, phi = Math.acos(1 - t * 1.25), th = i * 2.39996 + 0.4;
      const dir = new THREE.Vector3(Math.sin(phi) * Math.cos(th), Math.cos(phi), Math.sin(phi) * Math.sin(th));
      if (dir.z < -0.3) dir.z *= 0.5; // 뒤보다 앞 · 옆으로
      dir.normalize();
      const p = new THREE.Vector3(0, 0.95, 0.02).add(new THREE.Vector3(dir.x * 0.25, dir.y * 0.2, dir.z * 0.22));
      lily(p, dir.clone().add(new THREE.Vector3(0, 0.25, 0.15)), 0.8 + rnd(i, 5) * 0.35, i % 4 === 3 ? F2 : F, ST, g);
    }
    // 봉오리
    for (let i = 0; i < 5; i++) {
      const a = 0.4 + i * 1.2, p = [Math.cos(a) * 0.22, 1.1 + rnd(i, 6) * 0.1, Math.sin(a) * 0.18];
      leaf(p, [Math.cos(a) * 0.4, 1, Math.sin(a) * 0.4], 0.13, 0.03, F2, g, [0, 0, 1]);
    }
  },

  // ⑬ 벚꽃 가지 화병: 검은 항아리 (0.36) + 가지 넷 · 꽃 송이 · 높이 ≈ 1.18
  cherry_blossom_vase: (g) => {
    const [P, P2, BR, VS] = ['#f4d6e0', '#e8b4c8', '#5a4636', '#3a3a40'];
    const prof = [[0, 0], [0.1, 0], [0.14, 0.035], [0.165, 0.13], [0.152, 0.22], [0.105, 0.285], [0.072, 0.315], [0.074, 0.34], [0.09, 0.365], [0.076, 0.37], [0.06, 0.34]];
    g.add(new THREE.Mesh(new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 28), dbl(VS)));
    cylinder(0.062, 0.062, 0.01, '#2a2a2e', 0, 0.335, 0, g);
    const branches = [
      [[0, 0.3, 0], [-0.02, 0.5, 0.01], [-0.1, 0.75, 0.03], [-0.18, 0.95, 0.03], [-0.22, 1.1, 0.01]],
      [[0.01, 0.3, 0], [0.03, 0.58, -0.01], [0.05, 0.86, -0.03], [0.03, 1.16, -0.04]],
      [[0, 0.3, 0.01], [0.07, 0.48, 0.03], [0.18, 0.68, 0.05], [0.27, 0.86, 0.04], [0.31, 0.98, 0.02]],
      [[0, 0.3, -0.01], [-0.05, 0.48, -0.03], [-0.17, 0.62, -0.06], [-0.3, 0.74, -0.05]],
      // 잔가지
      [[-0.1, 0.75, 0.03], [-0.04, 0.88, 0.06], [-0.02, 1.0, 0.08]],
      [[0.18, 0.68, 0.05], [0.16, 0.82, 0.12], [0.12, 0.92, 0.15]],
      [[0.04, 0.8, -0.03], [0.14, 0.95, -0.06], [0.2, 1.06, -0.05]],
    ];
    const pink = [], pink2 = [];
    let n = 0;
    branches.forEach((pts, bi) => {
      const main = bi < 4, curve = tube(pts, main ? 0.016 : 0.01, BR, g, 16, 6);
      const cnt = main ? 16 : 8;
      for (let i = 0; i < cnt; i++) {
        const t = (main ? 0.3 : 0.15) + (i / (cnt - 1)) * (main ? 0.7 : 0.85), p = curve.getPoint(t);
        for (let k = 0; k < 4; k++, n++) {
          const r = 0.018 + rnd(n) * 0.014;
          (n % 3 === 0 ? pink2 : pink).push([p.x + (rnd(n, 1) - 0.5) * 0.11, p.y + (rnd(n, 2) - 0.5) * 0.07, p.z + (rnd(n, 3) - 0.5) * 0.1, r, 0.8]);
        }
      }
    });
    balls(pink, P, g); balls(pink2, P2, g);
  },

  // ⑰ 버섯 그루터기: 짙은 껍질 원통 (0.45) · 위 나이테 · 옆에 갈색 버섯
  mushroom_stump: (g) => {
    const [TOP, RING, BARK, CAP, STEM] = ['#e9d9a6', '#cdb57a', '#4a3a2c', '#9a7458', '#eadfc8'];
    // 껍질: 세로 골이 진 원통 (반지름 흔들기) · 아래 살짝 퍼짐
    const geo = new THREE.CylinderGeometry(0.33, 0.35, 0.42, 48, 4, true), p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), y = p.getY(i), a = Math.atan2(z, x);
      const k = 1 + 0.035 * Math.sin(a * 17 + Math.sin(a * 5) * 2) * (0.6 + 0.4 * Math.sin(y * 20 + a * 3)) + (y < -0.15 ? (-0.15 - y) * 0.5 : 0);
      p.setXYZ(i, x * k, y, z * k);
    }
    geo.computeVertexNormals();
    const bark = new THREE.Mesh(geo, dbl(BARK)); bark.position.y = 0.21; g.add(bark);
    // 위: 밝은 나무 면 · 껍질 테 · 나이테
    cylinder(0.325, 0.325, 0.03, TOP, 0, 0.42, 0, g, 40);
    const torus = (r, t, c, y) => { const m = new THREE.Mesh(new THREE.TorusGeometry(r, t, 6, 40), toonMat(c)); m.rotation.x = Math.PI / 2; m.position.y = y; m.scale.z = 0.5; g.add(m); return m; };
    torus(0.335, 0.022, BARK, 0.43);
    for (const [r, i] of [[0.07, 0], [0.14, 1], [0.21, 2], [0.27, 3]]) { const m = torus(r, 0.007, RING, 0.436); m.position.x = 0.012 * i; }
    cylinder(0.025, 0.025, 0.005, RING, 0.01, 0.437, 0.01, g, 12);
    // 갈라진 틈
    box(0.008, 0.004, 0.14, RING, -0.06, 0.437, 0.12, g).rotation.y = 0.5;
    // 옆 버섯 (앞 · 옆) · 윗가장자리 버섯
    const R = 0.31;
    for (const [a, y, s] of [[-0.25, 0.13, 0.07], [0.15, 0.08, 0.055], [0.55, 0.18, 0.08], [0.8, 0.07, 0.05], [-0.9, 0.24, 0.075], [-1.35, 0.1, 0.06], [1.4, 0.3, 0.065], [0.35, 0.3, 0.045], [-0.6, 0.06, 0.045]]) mushroom(a, y, Math.min(0.09, s * 1.25), R, CAP, STEM, g);
    for (const [a, s] of [[2.2, 0.075], [-2.3, 0.06]]) {
      const x = Math.sin(a) * 0.3, z = Math.cos(a) * 0.3;
      cylinder(0.02, 0.024, 0.06, STEM, x, 0.46, z, g, 10);
      sphere(s, CAP, x, 0.5, z, g, 1, 0.5, 1);
    }
  },

  // ⑱ 행잉 마크라메 화분 (천장): 고리 윗끝 = 천장 3.4 · 끈 넷 · 둥근 화분 · 술 끝 1.84 · 잎 아래끝 ≥ 1.86
  hanging_macrame_planter: (g) => {
    const [CORD, POT, L, L2, HOOK] = ['#e8dcc0', '#d9b26a', '#6fa84a', '#4c8536', '#3a3a3e'];
    const T = CEILING_Y;
    cylinder(0.05, 0.05, 0.02, HOOK, 0, T - 0.01, 0, g, 16); // 천장 받침
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.011, 8, 20), toonMat(HOOK)); ring.position.y = T - 0.02 - 0.04; g.add(ring);
    // 위 매듭 (감은 끈)
    cylinder(0.022, 0.022, 0.04, CORD, 0, T - 0.1, 0, g, 10);
    cylinder(0.028, 0.028, 0.07, CORD, 0, T - 0.17, 0, g, 12);
    // 화분: 둥근 사발 (2.06 ~ 2.32)
    const PB = 2.06, prof = [[0, 0], [0.09, 0], [0.16, 0.04], [0.2, 0.12], [0.205, 0.24], [0.215, 0.26], [0.19, 0.26], [0.185, 0.2]];
    const pot = new THREE.Mesh(new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 28), dbl(POT)); pot.position.y = PB; g.add(pot);
    cylinder(0.186, 0.186, 0.02, L2, 0, PB + 0.22, 0, g, 24); // 흙 위 이끼
    // 끈 넷: 위 매듭 → 반쯤에서 매듭 → 화분 테 → 화분 옆 → 밑 매듭
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + i * Math.PI / 2, c = Math.cos(a), s = Math.sin(a);
      tube([[c * 0.02, T - 0.2, s * 0.02], [c * 0.11, 2.75, s * 0.11], [c * 0.19, 2.45, s * 0.19], [c * 0.225, PB + 0.25, s * 0.225], [c * 0.215, PB + 0.1, s * 0.215], [c * 0.09, PB - 0.02, s * 0.09], [c * 0.02, 2.0, s * 0.02]], 0.008, CORD, g, 40, 5);
      sphere(0.02, CORD, c * 0.11, 2.75, s * 0.11, g);
      sphere(0.02, CORD, c * 0.2, 2.42, s * 0.2, g);
      sphere(0.017, CORD, c * 0.215, PB + 0.1, s * 0.215, g);
    }
    // 밑 매듭 · 술
    cylinder(0.03, 0.03, 0.05, CORD, 0, 1.99, 0, g, 12);
    cylinder(0.022, 0.045, 0.12, CORD, 0, 1.9, 0, g, 12);
    // 잎: 위로 솟은 줄기 (대나무 잎) + 화분 밖으로 늘어진 덩굴
    const S0 = PB + 0.23;
    for (let i = 0; i < 7; i++) {
      const a = i * 2.4 + 0.3, r = 0.05 + rnd(i) * 0.08, h = 0.3 + rnd(i, 1) * 0.22;
      const x0 = Math.cos(a) * r, z0 = Math.sin(a) * r, x1 = Math.cos(a) * (r + 0.12), z1 = Math.sin(a) * (r + 0.12);
      const curve = tube([[x0, S0, z0], [(x0 + x1) / 2, S0 + h * 0.6, (z0 + z1) / 2], [x1, S0 + h, z1]], 0.007, L2, g, 10, 5);
      for (let k = 0; k < 4; k++) {
        const t = 0.35 + k * 0.2, p = curve.getPoint(t), side = k % 2 ? 1 : -1;
        const out = new THREE.Vector3(-Math.sin(a) * side, 0.6, Math.cos(a) * side);
        leaf(p, out.add(new THREE.Vector3(Math.cos(a) * 0.4, 0, Math.sin(a) * 0.4)), 0.12, 0.028, (i + k) % 2 ? L : L2, g);
      }
      leaf(curve.getPoint(1), [Math.cos(a) * 0.3, 1, Math.sin(a) * 0.3], 0.1, 0.025, L, g);
    }
    for (let i = 0; i < 5; i++) {
      const a = i * 1.26 + 0.6, c = Math.cos(a), s = Math.sin(a);
      const curve = tube([[c * 0.12, S0, s * 0.12], [c * 0.24, S0 + 0.04, s * 0.24], [c * 0.29, PB + 0.05, s * 0.29], [c * 0.27, 1.92 + rnd(i) * 0.06, s * 0.27]], 0.006, L2, g, 14, 5);
      for (let k = 0; k < 4; k++) {
        const p = curve.getPoint(0.3 + k * 0.22);
        leaf(p, [c * 0.5 + (k % 2 ? s : -s) * 0.6, -0.4, s * 0.5 + (k % 2 ? -c : c) * 0.6], 0.09, 0.03, k % 2 ? L : L2, g);
      }
    }
  },

  // ㉒ 라탄 바구니: 타원 바구니 (0.3) · 양쪽 고리 손잡이 (0.42) · 접은 수건 · 초록 잎 가지
  rattan_basket: (g) => {
    const [RT, RT2, TW, L] = ['#a87a3e', '#7e5a2a', '#f6f4ee', '#6fa84a'];
    rattanBasketBody(g, RT, RT2);
    // 접은 수건 두 장 (가운데 · 살짝 비뚤게)
    const tw = new THREE.Group(); tw.rotation.y = -0.12; g.add(tw);
    box(0.4, 0.07, 0.26, TW, 0.02, 0.27, 0, tw);
    box(0.38, 0.07, 0.25, TW, 0, 0.335, -0.01, tw);
    cylinder(0.035, 0.035, 0.38, TW, 0, 0.335, 0.115, tw, 12).rotation.z = Math.PI / 2;
    box(0.36, 0.006, 0.006, '#dfdbd0', 0, 0.302, 0.126, tw);
    // 잎 가지 (둥근 잎): 안에서 테 너머로 늘어짐
    for (const [pts, n] of [
      [[[-0.18, 0.25, -0.05], [-0.3, 0.42, 0.02], [-0.38, 0.36, 0.14]], 6],
      [[[0.12, 0.28, -0.1], [0.22, 0.45, -0.05], [0.32, 0.38, 0.06]], 5],
      [[[-0.05, 0.3, -0.12], [0.02, 0.48, -0.16], [0.1, 0.52, -0.2]], 4],
    ]) {
      const curve = tube(pts, 0.007, '#4c8536', g, 10, 5);
      for (let k = 0; k < n; k++) {
        const p = curve.getPoint(0.15 + k / n * 0.85), tg = curve.getTangent(0.15 + k / n * 0.85), sd = k % 2 ? 1 : -1;
        const out = new THREE.Vector3(-tg.z * sd, 0.4, tg.x * sd);
        leaf(p, out, 0.075, 0.035, k % 3 === 2 ? '#4c8536' : L, g);
      }
    }
  },

  // ㉔ 유리 테라리움: 검은 철틀 육각 기둥 + 뾰족 지붕 · 흙 · 돌 · 다육 · 붉은 잎 · 높이 0.7
  glass_terrarium: (g) => {
    const [FR, GL, SOIL, PL, PL2, ST] = ['#2a2a2e', '#e6f0f0', '#6a4a32', '#6fa84a', '#a85a6a', '#9a9aa0'];
    const R = 0.3, Y0 = 0.05, Y1 = 0.43, TOP = 0.7;
    const hexAt = (r, y) => Array.from({ length: 6 }, (_, i) => [Math.cos(i * Math.PI / 3) * r, y, Math.sin(i * Math.PI / 3) * r]);
    // 받침 (철판)
    const base = cylinder(R + 0.02, R + 0.03, Y0, FR, 0, Y0 / 2, 0, g, 6); base.rotation.y = Math.PI / 6;
    // 흙 (두 겹) · 돌
    const soil = cylinder(R - 0.015, R - 0.015, 0.09, SOIL, 0, Y0 + 0.045, 0, g, 6); soil.rotation.y = Math.PI / 6;
    for (const [x, z, s] of [[-0.16, 0.12, 0.045], [-0.1, 0.17, 0.03], [0.18, -0.02, 0.04], [0.05, 0.18, 0.035], [0.14, 0.15, 0.03], [-0.2, -0.05, 0.035]]) sphere(s, ST, x, Y0 + 0.09, z, g, 1.2, 0.6, 1);
    // 붉은 잎 풀 (뒤 가운데 · 위로 뾰족)
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * Math.PI * 2, d = [Math.cos(a) * 0.35, 1, Math.sin(a) * 0.3];
      leaf([0.03, Y0 + 0.09, -0.1], d, 0.26 + rnd(i) * 0.1, 0.03, PL2, g, [0, 0, 1]);
    }
    // 초록 뾰족 풀 (왼쪽 뒤)
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * Math.PI * 2 + 0.3;
      leaf([-0.13, Y0 + 0.09, -0.08], [Math.cos(a) * 0.3, 1, Math.sin(a) * 0.3], 0.17 + rnd(i, 2) * 0.06, 0.022, PL, g, [0, 0, 1]);
    }
    // 다육 (둥근 잎이 겹친 로제트) 둘
    for (const [x, z, s] of [[0.1, 0.06, 1], [-0.05, 0.1, 0.75]]) {
      sphere(0.03 * s, PL, x, Y0 + 0.13 * s + 0.01, z, g);
      for (let k = 0; k < 7; k++) {
        const a = k / 7 * Math.PI * 2;
        leaf([x, Y0 + 0.1, z], [Math.cos(a), 0.7, Math.sin(a)], 0.08 * s, 0.035 * s, k % 2 ? PL : '#4c8536', g);
      }
    }
    // 작은 붉은 다육 (앞 오른쪽)
    for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2; leaf([0.2, Y0 + 0.09, 0.08], [Math.cos(a), 1, Math.sin(a)], 0.06, 0.025, PL2, g); }
    // 유리 (속 물건 다음)
    const lo = hexAt(R, Y0), hi = hexAt(R, Y1), apex = [0, TOP, 0], gm = glass(GL, 0.3), tris = [];
    for (let i = 0; i < 6; i++) {
      const j = (i + 1) % 6;
      tris.push([lo[i], lo[j], hi[j]], [lo[i], hi[j], hi[i]], [hi[i], hi[j], apex]);
    }
    faces(tris, gm, g);
    // 철틀: 세로 · 아래 · 위 테 · 지붕 모서리
    const r = 0.009;
    for (let i = 0; i < 6; i++) {
      const j = (i + 1) % 6;
      bar(lo[i], hi[i], r, FR, g); bar(lo[i], lo[j], r, FR, g); bar(hi[i], hi[j], r, FR, g); bar(hi[i], apex, r, FR, g);
      sphere(0.014, FR, ...hi[i], g);
    }
    sphere(0.02, FR, ...apex, g);
  },

  // ㉕ 행잉 테라리움 (벽): 벽판 · 팔 y 2.17 · 사슬 · 위아래 사각뿔 유리 (1.93 ~ 1.5) · 덩굴 아래끝 ≈ 1.33
  hanging_terrarium: (g) => {
    const [FR, GL, SOIL, PL, PL2, ST] = ['#2a2a2e', '#e6f0f0', '#6a4a32', '#6fa84a', '#a85a6a', '#9a9aa0'];
    const Z = -0.25, TOPY = 1.93, MID = 1.72, BOT = 1.5, A = 0.15;
    // 벽 받침판 (뒤 = z -0.5) · 앞으로 뻗은 팔 · 끝 고리
    box(0.07, 0.2, 0.024, FR, 0, 2.12, -0.488, g);
    for (const y of [2.06, 2.18]) cylinder(0.012, 0.012, 0.01, '#6a6a72', 0, y, -0.474, g, 8).rotation.x = Math.PI / 2;
    bar([0, 2.17, -0.48], [0, 2.17, Z], 0.013, FR, g);
    sphere(0.018, FR, 0, 2.17, Z, g);
    // 사슬 (고리 번갈아 돌림)
    for (let i = 0; i < 6; i++) {
      const y = 2.13 - i * 0.036, m = new THREE.Mesh(new THREE.TorusGeometry(0.014, 0.005, 6, 12), toonMat(FR));
      m.position.set(0, y, Z); m.scale.y = 1.4; m.rotation.y = i % 2 ? Math.PI / 2 : 0; g.add(m);
    }
    // 속: 흙 (거꾸로 사각뿔) · 돌 · 잎
    const sy = MID - 0.04, sh = sy - (BOT + 0.02), sw = A * (sy - BOT) / (MID - BOT) - 0.008;
    const soil = new THREE.Mesh(new THREE.ConeGeometry(sw * Math.SQRT2, sh, 4), toonMat(SOIL));
    soil.rotation.set(Math.PI, Math.PI / 4, 0); soil.position.set(0, sy - sh / 2, Z); g.add(soil);
    sphere(0.025, ST, 0.05, sy + 0.005, Z + 0.04, g, 1.2, 0.6, 1);
    sphere(0.02, ST, -0.06, sy + 0.005, Z - 0.03, g, 1.2, 0.6, 1);
    for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; leaf([0.02, sy, Z - 0.02], [Math.cos(a) * 0.4, 1, Math.sin(a) * 0.4], 0.11, 0.022, i % 2 ? PL : '#4c8536', g, [0, 0, 1]); }
    for (let i = 0; i < 4; i++) { const a = i / 4 * Math.PI * 2 + 0.5; leaf([-0.06, sy, Z + 0.04], [Math.cos(a), 0.8, Math.sin(a)], 0.05, 0.022, PL2, g); }
    // 늘어진 덩굴 (앞 · 옆 가장자리 밖으로)
    for (const [x0, z0, x1, z1, y1] of [[0.08, 0.06, 0.16, 0.12, 1.35], [-0.09, 0.05, -0.17, 0.1, 1.42], [0.1, -0.04, 0.2, -0.02, 1.47]]) {
      const curve = tube([[x0, sy, Z + z0], [x1, MID + 0.01, Z + z1], [x1 * 1.05, (MID + y1) / 2, Z + z1 * 1.05], [x1 * 0.9, y1, Z + z1]], 0.005, '#4c8536', g, 14, 5);
      for (let k = 0; k < 5; k++) {
        const p = curve.getPoint(0.2 + k * 0.19), sd = k % 2 ? 1 : -1;
        leaf(p, [sd * 0.8, -0.5, 0.6], 0.06, 0.03, k % 2 ? PL : '#4c8536', g);
      }
    }
    // 유리: 위 · 아래 사각뿔 (속 물건 다음)
    const C = [[A, MID, Z + A], [-A, MID, Z + A], [-A, MID, Z - A], [A, MID, Z - A]], tp = [0, TOPY, Z], bt = [0, BOT, Z], tris = [];
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; tris.push([C[i], C[j], tp], [C[j], C[i], bt]); }
    faces(tris, glass(GL, 0.3), g);
    // 철틀
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; bar(C[i], C[j], 0.008, FR, g); bar(C[i], tp, 0.007, FR, g); bar(C[i], bt, 0.007, FR, g); sphere(0.012, FR, ...C[i], g); }
    sphere(0.016, FR, ...tp, g); sphere(0.014, FR, ...bt, g);
  },
};

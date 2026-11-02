// 논현 가구 [식물] 4종 모형: 분재 진열대 · 소나무 분재 · 벚꽃 분재 · 밀싹 화분
//  솔잎 덩어리 · 꽃 덩어리 · 밀싹은 작은 조각을 한 메시로 합침 (메시 수 줄임)
//  소나무 모양은 진열대 · 소나무 분재가 같은 도구(pineTree)를 씀
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { THREE, box, sphere, cylinder, toonMat } from './kit.js';

const UP = new THREE.Vector3(0, 1, 0);
const V = (p) => (p.isVector3 ? p : new THREE.Vector3(...p));
// 결정적 난수 (매번 같은 모양)
const rnd = (i, k = 0) => { const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
const dbl = (c) => toonMat({ color: c, side: THREE.DoubleSide });
const lathe = (prof, color, parent, seg = 28) => { const m = new THREE.Mesh(new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), seg), dbl(color)); parent.add(m); return m; };

// 두 점 사이 막대 (가는 가지)
function bar(a, b, r, color, parent, seg = 8) {
  const A = V(a), B = V(b), d = B.clone().sub(A);
  const m = cylinder(r, r, d.length(), color, 0, 0, 0, parent, seg);
  m.position.copy(A).add(B).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(UP, d.normalize());
  return m;
}
// 끝으로 갈수록 가늘어지는 곡선 줄기 (r0 → r1) · 곡선을 돌려줌 (가지 · 잎 붙일 자리)
function trunk(pts, r0, r1, color, parent, seg = 24, rseg = 10) {
  const curve = new THREE.CatmullRomCurve3(pts.map(V));
  const geo = new THREE.TubeGeometry(curve, seg, 1, rseg, false), p = geo.attributes.position, c = new THREE.Vector3();
  for (let i = 0; i <= seg; i++) {
    curve.getPointAt(i / seg, c);
    const r = r0 + (r1 - r0) * (i / seg) ** 0.8;
    for (let j = 0; j <= rseg; j++) { const k = i * (rseg + 1) + j; p.setXYZ(k, c.x + (p.getX(k) - c.x) * r, c.y + (p.getY(k) - c.y) * r, c.z + (p.getZ(k) - c.z) * r); }
  }
  geo.computeVertexNormals();
  parent.add(new THREE.Mesh(geo, toonMat(color)));
  sphere(r1, color, ...curve.getPoint(1).toArray(), parent); // 끝 막음
  return curve;
}
// 작은 구 여러 개를 한 덩어리로 ([x, y, z, r, sy])
const BALL = new THREE.SphereGeometry(1, 10, 7);
function balls(list, color, parent) {
  if (!list.length) return null;
  const m4 = new THREE.Matrix4(), geos = list.map(([x, y, z, r, sy = 1]) => BALL.clone().applyMatrix4(m4.makeScale(r, r * sy, r).setPosition(x, y, z)));
  const m = new THREE.Mesh(mergeGeometries(geos), toonMat(color)); parent.add(m); return m;
}

// ---------- 소나무: 비튼 줄기 + 층층 둥근 솔잎 덩어리 (아래 짙음 · 위 밝음) ----------
//  (x, y, z) = 흙 위 줄기 밑동 · s = 크기 (1 이면 키 ≈ 0.5)
function pineTree(g, x, y, z, s, BR, L, L2, seed = 0) {
  const P = (px, py, pz) => [x + px * s, y + py * s, z + pz * s];
  // 줄기: 밑동 굵게 · 오른쪽으로 휘었다 왼쪽 위로
  const c = trunk([P(0.02, -0.02, 0), P(0.1, 0.1, 0.02), P(0.06, 0.2, 0.01), P(-0.05, 0.29, -0.01), P(-0.02, 0.38, 0), P(0.05, 0.45, 0)], 0.055 * s, 0.018 * s, BR, g);
  sphere(0.07 * s, BR, ...P(0.02, 0, 0), g, 1, 0.45, 0.85); // 뿌리 퍼짐
  // 덩어리 자리 [x, y, z, 가로 반지름, 세로 반지름, 줄기에서 갈라지는 t]
  const pads = [
    [0.02, 0.5, 0, 0.17, 0.08, 1],
    [-0.27, 0.33, 0.03, 0.15, 0.065, 0.7],
    [0.24, 0.29, 0.02, 0.15, 0.065, 0.45],
    [-0.16, 0.2, 0.07, 0.11, 0.055, 0.45],
    [0.17, 0.42, -0.06, 0.12, 0.055, 0.82],
  ];
  const dark = [], light = [];
  pads.forEach(([px, py, pz, rx, ry, t], pi) => {
    const from = c.getPoint(t), to = new THREE.Vector3(...P(px, py - 0.02, pz));
    if (t < 1) bar(from, to, 0.012 * s, BR, g);
    // 아래 짙은 덩어리: 타원 둘레 + 가운데
    const n = 7;
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2 + rnd(pi + seed, i) * 0.4, rr = 0.55 + rnd(pi, i + 3) * 0.2;
      dark.push([...P(px + Math.cos(a) * rx * rr, py, pz + Math.sin(a) * rx * rr * 0.75), ry * s * (0.95 + rnd(pi, i + 7) * 0.3), 0.75]);
    }
    dark.push([...P(px, py, pz), rx * 0.6 * s, 0.6]);
    // 위 밝은 혹
    for (let i = 0; i < 5; i++) {
      const a = i / 5 * Math.PI * 2 + 0.5, rr = i === 4 ? 0 : 0.42;
      light.push([...P(px + Math.cos(a) * rx * rr, py + ry * 0.45, pz + Math.sin(a) * rx * rr * 0.7), ry * s * 0.85, 0.7]);
    }
  });
  balls(dark, L, g); balls(light, L2, g);
}
// 이끼 낀 흙: 낮은 혹 여러 개를 겹쳐 흙을 덮음 (밝은 이끼 · 짙은 이끼 두 색)
function moss(g, list, color) {
  const a = [], b = [], dk = '#' + new THREE.Color(color).multiplyScalar(0.78).getHexString();
  list.forEach(([x, y, z, r], i) => {
    a.push([x, y - 0.004, z, r, 0.22]);
    for (let k = 0; k < 3; k++) { const t = k * 2.1 + i; (k % 2 ? a : b).push([x + Math.cos(t) * r * 0.6, y - 0.002, z + Math.sin(t) * r * 0.5, r * 0.55, 0.26]); }
  });
  balls(a, color, g); balls(b, dk, g);
}

export const GREENERY_MODELS = {
  // ⑥ 분재 진열대: 나무 탁자 (0.45 · 1.8×0.66) 위 소나무 (갈색 화분) · 둥근잎 나무 (남색 화분) · 다육 (흰 네모 화분) · 높이 ≈ 1.0 (소나무 끝)
  bonsai_display_table: (g, item) => {
    const [TOP, SH, NAVY, WH, BRN, L, L2] = item?.colors ?? ['#8a6a48', '#6a4e34', '#2e3e6a', '#f2f0ec', '#8a6a48', '#4e7a3a', '#6e9a4a'];
    const W = 1.8, D = 0.66, H = 0.45, T = 0.06, BR = '#6a5040';
    // 탁자: 상판 · 앞뒤 테 · 다리 넷 · 옆 가로대 · 뒤 긴 가로대
    box(W, T, D, TOP, 0, H - T / 2, 0, g);
    box(W - 0.2, 0.06, 0.04, SH, 0, H - T - 0.03, D / 2 - 0.08, g);
    box(W - 0.2, 0.06, 0.04, SH, 0, H - T - 0.03, -D / 2 + 0.08, g);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) box(0.07, H - T, 0.07, SH, sx * (W / 2 - 0.12), (H - T) / 2, sz * (D / 2 - 0.08), g);
      box(0.045, 0.05, D - 0.16, SH, sx * (W / 2 - 0.12), 0.12, 0, g);
    }
    box(W - 0.24, 0.05, 0.04, SH, 0, 0.12, -D / 2 + 0.08, g);
    // 왼쪽: 소나무 · 둥근 갈색 사발
    const px = -0.55;
    lathe([[0, 0], [0.12, 0], [0.16, 0.03], [0.175, 0.09], [0.185, 0.1], [0.16, 0.1], [0.155, 0.07]], BRN, g).position.set(px, H, 0);
    cylinder(0.185, 0.185, 0.015, SH, px, H + 0.095, 0, g, 24); // 화분 테 (짙게)
    cylinder(0.156, 0.156, 0.01, '#5a4a36', px, H + 0.085, 0, g, 24);
    moss(g, [[px - 0.06, H + 0.09, 0.05, 0.06], [px + 0.07, H + 0.09, -0.03, 0.07], [px, H + 0.092, 0.02, 0.08]], L2);
    pineTree(g, px + 0.02, H + 0.09, 0, 0.78, BR, L, L2, 3);
    // 가운데: 둥근잎 나무 · 남색 둥근 화분
    const mx = 0.02;
    lathe([[0, 0], [0.07, 0], [0.11, 0.04], [0.115, 0.1], [0.1, 0.13], [0.105, 0.145], [0.09, 0.145], [0.085, 0.13]], NAVY, g).position.set(mx, H, 0.02);
    cylinder(0.086, 0.086, 0.01, '#5a4a36', mx, H + 0.13, 0.02, g, 20);
    const mc = trunk([[mx, H + 0.13, 0.02], [mx + 0.03, H + 0.22, 0.02], [mx - 0.03, H + 0.31, 0.02], [mx + 0.01, H + 0.39, 0.02]], 0.022, 0.009, BR, g, 12, 6);
    const lv = [], lv2 = [];
    for (const [t, dx, dy, r] of [[1, 0, 0.04, 0.075], [0.75, -0.1, 0.0, 0.06], [0.6, 0.1, -0.02, 0.06], [0.9, 0.08, 0.02, 0.055], [0.45, -0.08, -0.05, 0.05]]) {
      const p = mc.getPoint(t), q = [p.x + dx, p.y + dy, p.z];
      if (t < 1) bar(p, q, 0.006, BR, g);
      for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; (i % 2 ? lv : lv2).push([q[0] + Math.cos(a) * r * 0.6, q[1] + (rnd(i, t * 9) - 0.5) * r * 0.6, q[2] + Math.sin(a) * r * 0.6, r * 0.45, 0.8]); }
      lv.push([...q, r * 0.6, 0.8]);
    }
    balls(lv, L, g); balls(lv2, L2, g);
    // 오른쪽: 다육 · 흰 네모 화분
    const rx = 0.52;
    box(0.4, 0.1, 0.24, WH, rx, H + 0.05, 0.02, g);
    box(0.42, 0.02, 0.26, WH, rx, H + 0.1, 0.02, g);
    box(0.36, 0.01, 0.2, '#5a4a36', rx, H + 0.1, 0.02, g);
    const sd = [], sd2 = [];
    for (const [x, z, s] of [[-0.12, -0.03, 1], [0.0, 0.03, 1.2], [0.12, -0.02, 0.95], [-0.05, -0.06, 0.8], [0.08, 0.06, 0.75]]) {
      for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2 + s; sd.push([rx + x + Math.cos(a) * 0.035 * s, H + 0.12 + 0.012 * s, 0.02 + z + Math.sin(a) * 0.03 * s, 0.032 * s, 0.6]); }
      sd2.push([rx + x, H + 0.14 + 0.02 * s, 0.02 + z, 0.03 * s, 0.9]);
    }
    balls(sd, L, g); balls(sd2, L2, g);
  },

  // ⑦ 소나무 분재: 남색 네모 화분 (발 넷 · 0.18) · 이끼 흙 · 비튼 줄기 · 층층 솔잎 · 높이 ≈ 0.69
  pine_bonsai: (g, item) => {
    const [POT, BR, L, L2, MS] = item?.colors ?? ['#2e3e6a', '#6a5040', '#4e7a3a', '#6e9a4a', '#8ab84a'];
    const W = 0.7, D = 0.46, PY = 0.04, PH = 0.13;
    // 발 넷 · 몸통 (아래로 좁아짐) · 위 테 · 흙
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.08, PY, 0.06, POT, sx * (W / 2 - 0.08), PY / 2, sz * (D / 2 - 0.07), g);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(Math.SQRT1_2, Math.SQRT1_2 * 0.88, PH, 4, 1).rotateY(Math.PI / 4), toonMat(POT));
    body.scale.set(W - 0.02, 1, D - 0.02); body.position.y = PY + PH / 2; g.add(body);
    box(W, 0.035, D, POT, 0, PY + PH - 0.005, 0, g);
    box(W - 0.06, 0.01, D - 0.06, '#4a3a2c', 0, PY + PH + 0.012, 0, g);
    // 이끼 · 드러난 뿌리
    const Y = PY + PH + 0.015;
    moss(g, Array.from({ length: 12 }, (_, i) => [-0.25 + (i % 4) * 0.165 + (rnd(i, 1) - 0.5) * 0.04, Y, -0.13 + Math.floor(i / 4) * 0.13 + (rnd(i, 2) - 0.5) * 0.03, 0.075 + rnd(i, 3) * 0.02]), MS);
    for (const [dx, dz] of [[-0.1, 0.05], [0.12, 0.04], [0.05, -0.08]]) bar([0.02, Y + 0.03, 0], [0.02 + dx, Y, dz], 0.012, BR, g);
    pineTree(g, 0.02, Y, 0, 0.86, BR, L, L2);
  },

  // ⑧ 벚꽃 분재: 흰 둥근 화분 (발 셋 · 0.17) · 굵은 S자 줄기 · 위로 퍼진 분홍 꽃 덩어리 · 높이 ≈ 0.68
  cherry_blossom_bonsai: (g0, item) => {
    const [POT, BR, P, P2] = item?.colors ?? ['#f2f0ec', '#5a4636', '#f4c6d6', '#e2a2b8'];
    const g = new THREE.Group(); g.scale.setScalar(0.9); g0.add(g); // 전체를 줄여 높이 ≈ 0.68 (소나무와 맞춤)
    const PY = 0.025, R = 0.17;
    for (let i = 0; i < 3; i++) { const a = i * Math.PI * 2 / 3 + Math.PI / 2; sphere(0.035, POT, Math.cos(a) * 0.11, 0.025, Math.sin(a) * 0.11, g, 1, 0.75, 1); }
    lathe([[0, 0], [0.1, 0], [0.15, 0.03], [R, 0.08], [R - 0.005, 0.13], [R + 0.01, 0.145], [R - 0.012, 0.145], [R - 0.02, 0.12]], POT, g).position.y = PY;
    const Y = PY + 0.13;
    cylinder(R - 0.02, R - 0.02, 0.01, '#4a3a2c', 0, Y, 0, g, 24);
    moss(g, [[-0.07, Y, 0.05, 0.08], [0.07, Y, -0.04, 0.08], [0.02, Y, 0.08, 0.07], [-0.06, Y, -0.07, 0.07], [0.09, Y, 0.06, 0.06]], '#8ab84a');
    // 줄기: 밑동 굵고 S자로 휘어 왼쪽 위로 · 오른쪽으로 갈라진 가지
    const c = trunk([[0.03, Y - 0.01, 0], [-0.05, Y + 0.1, 0.01], [0.06, Y + 0.2, 0], [0.01, Y + 0.3, -0.01], [-0.1, Y + 0.38, 0]], 0.055, 0.02, BR, g);
    sphere(0.07, BR, 0.03, Y, 0, g, 1, 0.4, 0.9);
    const b1 = trunk([c.getPoint(0.7).toArray(), [0.1, Y + 0.33, 0.02], [0.2, Y + 0.37, 0.03], [0.27, Y + 0.38, 0.02]], 0.022, 0.01, BR, g, 12, 6);
    const b2 = trunk([c.getPoint(0.85).toArray(), [-0.12, Y + 0.42, 0.05], [-0.2, Y + 0.44, 0.08]], 0.018, 0.009, BR, g, 10, 6);
    // 꽃 덩어리: 둥근 구름 여럿 (속은 짙게 · 겉은 꽃송이)
    const clouds = [[-0.12, Y + 0.44, 0, 0.17], [-0.26, Y + 0.38, 0.02, 0.12], [0.03, Y + 0.48, -0.02, 0.13], [0.2, Y + 0.41, 0.02, 0.12], [-0.2, Y + 0.48, 0.08, 0.1], [0.1, Y + 0.38, 0.1, 0.1], [-0.05, Y + 0.38, 0.1, 0.1]];
    const core = [], fl = [], fl2 = [];
    let n = 0;
    clouds.forEach(([x, y, z, r]) => {
      core.push([x, y, z, r * 0.85, 0.72]);
      const k = Math.round(r * 150);
      for (let i = 0; i < k; i++, n++) {
        const u = rnd(n, 1) * 2 - 1, th = rnd(n, 2) * Math.PI * 2, sq = Math.sqrt(1 - u * u);
        if (u < -0.55) continue; // 아래쪽은 성기게
        const fr = 0.022 + rnd(n, 3) * 0.014;
        (n % 3 === 0 ? fl2 : fl).push([x + sq * Math.cos(th) * r, y + u * r * 0.72, z + sq * Math.sin(th) * r * 0.85, fr, 0.8]);
      }
    });
    // 가지 끝 작은 송이
    for (const curve of [b1, b2]) for (let i = 0; i < 4; i++, n++) { const p = curve.getPoint(0.4 + i * 0.2); fl.push([p.x, p.y + 0.02, p.z + 0.01, 0.025, 0.8]); }
    balls(core, P2, g); balls(fl, P, g); balls(fl2, P2, g);
  },

  // ⑨ 밀싹 화분: 주황 받침 (0.035) · 흰 화분 (말린 테 · 0.24) · 촘촘한 가는 싹 · 높이 ≈ 0.52
  wheatgrass_pot: (g, item) => {
    const [L, L2, POT, SC] = item?.colors ?? ['#7ab84a', '#5a9a36', '#f2f0ec', '#d98a4a'];
    // 받침 접시 · 테
    lathe([[0, 0], [0.2, 0], [0.24, 0.01], [0.255, 0.04], [0.24, 0.04], [0.22, 0.018], [0, 0.018]], SC, g, 32);
    // 화분 몸통 (위로 넓어짐) · 말린 테 · 흙
    const B = 0.02, H = 0.22;
    lathe([[0, 0], [0.14, 0], [0.15, 0.02], [0.18, H - 0.04], [0.17, H - 0.04]], POT, g).position.y = B;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.183, 0.03, 10, 32), toonMat(POT)); rim.rotation.x = Math.PI / 2; rim.position.y = B + H - 0.03; g.add(rim);
    cylinder(0.175, 0.175, 0.03, POT, 0, B + H - 0.055, 0, g, 32);
    cylinder(0.165, 0.165, 0.01, '#4a3a2c', 0, B + H - 0.03, 0, g, 32);
    // 싹: 납작 뾰족 잎을 촘촘히 · 두 색으로 합침
    const blades = [[], []], m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    const Y0 = B + H - 0.035;
    for (let i = 0; i < 150; i++) {
      const a = i * 2.39996, r = 0.155 * Math.sqrt((i + 0.5) / 150), x = Math.cos(a) * r, z = Math.sin(a) * r;
      const len = 0.24 + rnd(i, 1) * 0.08 - r * 0.25, lean = 0.12 + rnd(i, 2) * 0.12;
      const geo = new THREE.ConeGeometry(0.009, len, 3, 1);
      geo.translate(0, len / 2, 0);
      e.set(Math.sin(a) * lean * (r / 0.155) + (rnd(i, 3) - 0.5) * 0.12, 0, -Math.cos(a) * lean * (r / 0.155) + (rnd(i, 5) - 0.5) * 0.12);
      q.setFromEuler(e);
      m4.compose(new THREE.Vector3(x, Y0, z), q, new THREE.Vector3(1, 1, 0.45));
      blades[i % 3 === 0 ? 1 : 0].push(geo.applyMatrix4(m4));
    }
    blades.forEach((list, k) => g.add(new THREE.Mesh(mergeGeometries(list), toonMat(k ? L2 : L))));
  },
};

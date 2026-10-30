// 논현 가구 모형 [조명·장식]: 옐로 · 화이트 초승달 조명(천장) · 보름달 조명 · 별 가랜드(벽) · 드라이플라워 스웨그(벽)
//  조명은 glowMat (스스로 은은히 빛남) + halo (둘레 빛 번짐) · 켜기 기능 없이 늘 켜진 모습
import { THREE, sphere, cylinder, toonMat, glowMat, halo, CEILING_Y } from './kit.js';

const UP = new THREE.Vector3(0, 1, 0);
const V = (p) => (p.isVector3 ? p : new THREE.Vector3(...p));
// 결정적 난수 (꽃 자리가 매번 같게)
const rnd = (i, k = 0) => { const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };

// 두 점 사이 막대 (끈 · 줄기)
function bar(a, b, r, color, parent, seg = 8) {
  const A = V(a), B = V(b), d = B.clone().sub(A);
  const m = cylinder(r, r, d.length(), color, 0, 0, 0, parent, seg);
  m.position.copy(A).add(B).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(UP, d.normalize());
  return m;
}
// 곡선 관 (가랜드 줄)
function tube(pts, r, color, parent, seg = 30, rseg = 6) {
  const curve = new THREE.CatmullRomCurve3(pts.map(V));
  parent.add(new THREE.Mesh(new THREE.TubeGeometry(curve, seg, r, rseg, false), toonMat(color)));
  return curve;
}
// 잎: 납작한 타원 · base 에서 dir 쪽으로 len · 잎 면은 되도록 nrm 쪽을 봄
function leaf(base, dir, len, wid, color, parent, nrm = [0, 0, 1]) {
  const y = V(dir).clone().normalize(), n = V(nrm).clone().normalize();
  let z = n.clone().sub(y.clone().multiplyScalar(n.dot(y)));
  if (z.lengthSq() < 1e-4) z = new THREE.Vector3(0, 1, 0).sub(y.clone().multiplyScalar(y.y));
  z.normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  const m = sphere(1, color, 0, 0, 0, parent);
  m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  m.scale.set(wid, len / 2, wid * 0.25);
  m.position.copy(V(base)).addScaledVector(y, len / 2);
  return m;
}
// 통통한 별: 다섯 뿔 (안쪽 반지름 ri 를 크게 → 뭉툭) · 앞(+z)을 봄 · 앞면 color · 옆면 side · 가운데 원점
function star(R, ri, depth, color, side, parent, mat) {
  const sh = new THREE.Shape();
  for (let i = 0; i < 10; i++) { const a = Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? ri : R; i ? sh.lineTo(Math.cos(a) * r, Math.sin(a) * r) : sh.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
  const bv = Math.min(R * 0.12, depth * 0.5);
  const geo = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelThickness: bv, bevelSize: bv * 0.7, bevelSegments: 3 });
  geo.translate(0, 0, -depth / 2);
  const m = new THREE.Mesh(geo, mat || [toonMat(color), toonMat(side)]); parent.add(m); return m;
}

// 초승달 몸통: 반지름 R 원에서 (ang 쪽으로 d 비킨) 반지름 r 원을 뺀 모양을 굵기 따라 둥근 관으로 (끝은 가늘게 · 둥근 마개)
//  원 중심이 원점 · 앞(+z)을 봄 · 두께는 K 만큼 납작 · 끝점 두 개를 돌려줌
function crescent(R, r, d, ang, K, mat, parent) {
  const cx = d * Math.cos(ang), cy = d * Math.sin(ang), a = (d * d + R * R - r * r) / (2 * d), al = Math.acos(a / R);
  const inner = (p) => { const dot = Math.cos(p) * cx + Math.sin(p) * cy; return dot + Math.sqrt(dot * dot - d * d + r * r); };
  const p0 = ang + al + 0.16, p1 = ang + Math.PI * 2 - al - 0.16, N = 56, M = 18, pos = [], idx = [];
  const at = (p) => { const s = inner(p); return { m: (R + s) / 2, w: (R - s) / 2, e: [Math.cos(p), Math.sin(p)] }; };
  for (let i = 0; i <= N; i++) {
    const { m, w, e } = at(p0 + ((p1 - p0) * i) / N);
    for (let j = 0; j <= M; j++) { const t = (j / M) * Math.PI * 2, rr = m + w * Math.cos(t); pos.push(e[0] * rr, e[1] * rr, w * K * Math.sin(t)); }
  }
  for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { const A = i * (M + 1) + j, B = A + M + 1; idx.push(A, B, A + 1, B, B + 1, A + 1); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
  parent.add(new THREE.Mesh(geo, mat));
  // 끝 마개 (둥근 뿔끝)
  for (const p of [p0, p1]) { const { m, w, e } = at(p); sphere(w, mat, e[0] * m, e[1] * m, 0, parent, 1, 1, K); }
  return [ang - al, ang + al].map((p) => [R * Math.cos(p), R * Math.sin(p)]);
}

// ①② 초승달 조명: 천장 받침 → 가는 줄 → 위 뿔끝 · 통통한 초승달 (위왼쪽이 파임) · 뿔끝에 줄로 매단 작은 별 · 은은한 빛
//  천장 3.4 · 위 뿔끝 2.6 · 달 아래 끝 ≈ 1.95 (달 키 ≈ 0.65)
function crescentLamp(g, [MOON, SHADE, STAR, CORD]) {
  const T = CEILING_Y, R = 0.33, TIP = 2.6;
  const moon = new THREE.Group(); g.add(moon);
  // 흰 달은 빛을 약하게 (하얗게 뭉개지지 않게 · 둥근 음영이 보이게)
  const white = new THREE.Color(MOON).getHSL({}).s < 0.3;
  const [top] = crescent(R, R * 0.82, R * 0.5, (Math.PI * 3) / 4, 0.62, glowMat(MOON, white ? 0.2 : 0.4), moon);
  moon.position.set(-0.002, TIP - top[1], 0);
  const tx = top[0] + moon.position.x;
  // 천장 받침 · 줄 · 뿔끝 매듭
  cylinder(0.045, 0.045, 0.02, CORD, tx, T - 0.01, 0, g, 16);
  cylinder(0.014, 0.02, 0.05, CORD, tx, T - 0.045, 0, g, 10);
  bar([tx, T - 0.06, 0], [tx, TIP + 0.01, 0], 0.005, CORD, g, 6);
  sphere(0.022, SHADE, tx, TIP + 0.005, 0, g);
  // 매단 별: 뿔끝에서 짧은 줄 · 파인 곳 안쪽에 대롱
  const SY = TIP - 0.18;
  bar([tx, TIP, 0.03], [tx, SY + 0.06, 0.03], 0.004, CORD, g, 6);
  const s = star(0.065, 0.034, 0.022, STAR, SHADE, g, [glowMat(STAR, 0.45), glowMat(SHADE, 0.35)]);
  s.position.set(tx, SY, 0.03); s.rotation.z = 0.15;
  // 빛 번짐: 달 둘레 · 별
  halo(0.46, white ? '#c8d4ff' : MOON, 0.04, TIP - 0.34, -0.1, g, white ? 0.12 : 0.18);
  if (!white) halo(0.1, STAR, tx, SY, 0.06, g, 0.25);
}

export const LIGHT_MODELS = {
  yellow_crescent_lamp: (g, item) => crescentLamp(g, item.colors),
  white_crescent_lamp: (g, item) => crescentLamp(g, item.colors),

  // ③ 보름달 조명: 낮은 둥근 받침 위 큰 공 (지름 0.76) · 앞 · 위로 보이는 옅은 분화구 · 둘레 빛 번짐 · 꼭대기 ≈ 0.85
  full_moon_lamp: (g, item) => {
    const [MOON, CRATER, LIGHT] = item.colors, BASE = '#c9a96a';
    const R = 0.38, CY = 0.085 + R;
    // 받침: 둥근 판 · 공을 받치는 오목한 컵
    cylinder(0.21, 0.24, 0.05, BASE, 0, 0.025, 0, g, 32);
    cylinder(0.24, 0.24, 0.012, '#b39256', 0, 0.006, 0, g, 32);
    cylinder(0.17, 0.2, 0.05, BASE, 0, 0.07, 0, g, 32);
    sphere(R, glowMat(MOON, 0.55), 0, CY, 0, g);
    // 분화구: 겉면에 덮은 둥근 조각 (공과 같은 곡면 · 앞 · 위 반쪽 위주)
    const cm = glowMat(new THREE.Color(MOON).lerp(new THREE.Color(CRATER), 0.65), 0.38), Y = new THREE.Vector3(0, 1, 0);
    const spots = [[-0.35, 0.45, 0.11], [0.3, 0.6, 0.08], [0.05, 0.2, 0.06], [-0.55, -0.1, 0.07], [0.5, 0.05, 0.1], [-0.1, 0.85, 0.07], [0.2, -0.35, 0.09], [-0.3, -0.5, 0.05], [0.65, 0.5, 0.05], [-0.75, 0.45, 0.06], [0.0, 0.55, 0.045], [0.8, -0.3, 0.06], [-0.2, 1.15, 0.08], [0.45, 1.05, 0.06], [-0.85, -0.45, 0.05]];
    spots.forEach(([lon, lat, s]) => {
      const n = new THREE.Vector3(Math.sin(lon) * Math.cos(lat), Math.sin(lat), Math.cos(lon) * Math.cos(lat));
      const m = new THREE.Mesh(new THREE.SphereGeometry(R + 0.003, 14, 3, 0, Math.PI * 2, 0, (s * 0.85) / R), cm);
      m.quaternion.setFromUnitVectors(Y, n); m.position.y = CY; g.add(m);
    });
    halo(0.66, LIGHT, 0, CY, 0, g, 0.45);
    halo(0.48, '#ffffff', 0, CY + 0.03, 0.08, g, 0.18);
  },

  // ④ 별 가랜드 (2칸 폭 · 벽): 양 끝 압정 (≈ 2.25) · 가운데로 살짝 처진 줄 · 노란 별 다섯이 짧은 고리로 대롱 · 뒤는 벽(z -0.5)
  star_garland: (g, item) => {
    const [CORD, STAR, SHADE] = item.colors, Z = -0.465, Y0 = 2.25, X0 = 0.9, SAG = 0.12;
    const yAt = (x) => Y0 - SAG * (1 - (x / X0) ** 2);
    // 압정
    for (const s of [-1, 1]) {
      cylinder(0.03, 0.03, 0.012, '#6a6a72', s * X0, Y0, -0.494, g, 16).rotation.x = Math.PI / 2;
      sphere(0.026, '#6a6a72', s * X0, Y0, -0.48, g, 1, 1, 0.7);
    }
    tube(Array.from({ length: 11 }, (_, i) => { const x = -X0 + (i / 10) * X0 * 2; return [x, yAt(x), Z]; }), 0.007, CORD, g, 40);
    // 별: 줄에서 고리 → 위 뿔끝 · 살짝씩 기욺
    const mats = [toonMat(STAR), toonMat(SHADE)];
    for (let i = 0; i < 5; i++) {
      const x = (i - 2) * 0.36, y = yAt(x), R = 0.12, cyS = y - 0.035 - R, tilt = (rnd(i, 1) - 0.5) * 0.35;
      bar([x, y, Z], [x, y - 0.04, Z + 0.01], 0.006, CORD, g, 6);
      const s = star(R, R * 0.52, 0.03, STAR, SHADE, g, mats);
      s.position.set(x - Math.sin(tilt) * R * 0.3, cyS, -0.45); s.rotation.z = tilt;
    }
  },

  // ⑤ 드라이플라워 스웨그 (벽): 작은 못 (≈ 1.93) 에 끈 고리 · 거꾸로 매단 다발 (위로 솟은 줄기 · 파란 리본 매듭 · 아래로 둥근 꽃송이) · 아래 끝 ≈ 1.3
  dried_flower_swag: (g, item) => {
    const [F1, F2, F3, LEAF, RIB] = item.colors, NAIL = '#6a6a72', STEM = '#7a9668', ZC = -0.36, TIE = 1.8;
    // 못 · 끈 고리
    cylinder(0.022, 0.022, 0.012, NAIL, 0, 1.93, -0.494, g, 12).rotation.x = Math.PI / 2;
    bar([0, 1.93, -0.49], [0, 1.93, -0.45], 0.008, NAIL, g, 6);
    sphere(0.02, NAIL, 0, 1.93, -0.45, g, 1, 1, 0.5);
    bar([0, 1.935, -0.455], [-0.03, TIE + 0.01, ZC + 0.02], 0.005, RIB, g, 6);
    bar([0, 1.935, -0.455], [0.03, TIE + 0.01, ZC + 0.02], 0.005, RIB, g, 6);
    // 줄기: 묶은 곳에서 위로 부채처럼 · 끝에 잎
    for (let i = 0; i < 7; i++) {
      const t = (i - 3) / 3, top = [t * 0.09, 2.0 + (1 - Math.abs(t)) * 0.05 + rnd(i) * 0.02, ZC + (rnd(i, 2) - 0.5) * 0.05];
      bar([t * 0.015, TIE - 0.02, ZC], top, 0.008, STEM, g, 6);
      if (i % 2 === 0) leaf(top, [t * 0.6, 1, 0.2], 0.08, 0.025, LEAF, g);
    }
    // 리본: 감은 띠 · 매듭 · 고리 둘 · 꼬리 둘
    cylinder(0.034, 0.03, 0.045, RIB, 0, TIE, ZC, g, 16);
    sphere(0.026, RIB, 0, TIE, ZC + 0.035, g, 1, 0.9, 0.7);
    for (const s of [-1, 1]) {
      const loop = new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.012, 8, 20), toonMat(RIB));
      loop.position.set(s * 0.05, TIE + 0.012, ZC + 0.04); loop.scale.set(1.15, 0.7, 1); loop.rotation.set(0, s * 0.35, s * 0.25); g.add(loop);
      const tail = cylinder(0.012, 0.016, 0.11, RIB, 0, 0, 0, g, 8);
      tail.position.set(s * 0.035, TIE - 0.06, ZC + 0.045); tail.rotation.z = s * 0.35; tail.scale.z = 0.4;
    }
    // 꽃송이 속: 물방울 모양 (뒤는 벽에 닿게 z 를 줄임)
    const prof = [[0, 1.3], [0.07, 1.315], [0.13, 1.36], [0.165, 1.44], [0.17, 1.52], [0.15, 1.61], [0.11, 1.69], [0.06, 1.75], [0.03, 1.79]];
    const rAt = (y) => { for (let i = 1; i < prof.length; i++) if (y <= prof[i][1]) { const [r0, y0] = prof[i - 1], [r1, y1] = prof[i]; return r0 + ((r1 - r0) * (y - y0)) / (y1 - y0); } return 0.03; };
    const core = new THREE.Mesh(new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 20), toonMat('#6e8a5e'));
    core.position.z = ZC; core.scale.z = 0.78; g.add(core);
    // 꽃: 둥근 송이 (보라 · 연보라 · 흰) + 가운데 짙은 점 · 앞과 옆 둘레에
    const cols = [F1, F2, F3];
    for (let i = 0; i < 38; i++) {
      const y = 1.34 + (i / 38) * 0.38 + rnd(i, 1) * 0.03, a = (rnd(i, 2) - 0.5) * 3.6, rr = rAt(y) + 0.006, s = 0.04 + rnd(i, 3) * 0.016 - (y - 1.34) * 0.04;
      const n = new THREE.Vector3(Math.sin(a), 0, Math.cos(a) * 0.78).normalize(), c = cols[(i * 7 + (i >> 1)) % 3];
      const p = new THREE.Vector3(Math.sin(a) * rr, y, ZC + Math.cos(a) * rr * 0.78);
      sphere(s, c, p.x, p.y, p.z, g, 1, 0.92, 1);
      const dot = p.clone().addScaledVector(n, s * 0.85);
      sphere(s * 0.35, c === F3 ? '#d8d0b8' : new THREE.Color(c).multiplyScalar(0.72).getStyle(), dot.x, dot.y, dot.z, g, 1, 1, 0.5);
    }
    // 은빛 잎: 송이 사이로 바깥 · 아래로 삐죽
    for (let i = 0; i < 12; i++) {
      const y = 1.36 + rnd(i, 4) * 0.36, a = (i / 12 - 0.5) * 3.4 + rnd(i, 5) * 0.2, rr = rAt(y);
      leaf([Math.sin(a) * rr * 0.9, y, ZC + Math.cos(a) * rr * 0.7], [Math.sin(a) * 1.2, -0.5, Math.cos(a) * 0.6], 0.09, 0.024, i % 2 ? LEAF : '#a6bca0', g);
    }
  },
};

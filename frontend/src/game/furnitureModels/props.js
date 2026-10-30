// 논현 가구 모형 [소품·야외]: 관광 쌍안경 · 오크통 · 조개 분수 · 새장 스탠드 · 과일 음료 유리병
//  좌표: 바닥 가운데 원점 · 정면 +z · 1×1 칸 안 (kit.js)
import { THREE, box, sphere, cylinder, toonMat, glass } from './kit.js';

const V = (x, y) => new THREE.Vector2(x, y);
// 결정적 난수 (과일 자리가 매번 같게)
const rnd = (i, k = 0) => { const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
// 돌림 몸체 (윤곽 [[반지름, 높이]] 를 y 축으로 돌림)
const lathe = (pts, mat, parent, seg = 32, phi0 = 0, phiLen = Math.PI * 2) => {
  const m = new THREE.Mesh(new THREE.LatheGeometry(pts.map(([r, y]) => V(r, y)), seg, phi0, phiLen), mat);
  parent.add(m); return m;
};
// 물결 테두리: 둘레를 n 개 꽃잎처럼 부풀림 (가운데 → 가장자리로 갈수록 세게)
const scallop = (mesh, n, amp, rMax) => {
  const p = mesh.geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), r = Math.hypot(x, z), a = Math.atan2(z, x);
    const k = 1 + amp * Math.cos(n * a) * Math.min(1, r / rMax) ** 2;
    p.setX(i, x * k); p.setZ(i, z * k);
  }
  mesh.geometry.computeVertexNormals();
};
// 고리 (반지름 R · 굵기 t) — 기본은 바닥에 눕힘
const ring = (R, t, mat, x, y, z, parent, flat = true) => {
  const m = new THREE.Mesh(new THREE.TorusGeometry(R, t, 8, 40), typeof mat === 'object' && !mat.isColor ? mat : toonMat(mat));
  m.position.set(x, y, z); if (flat) m.rotation.x = Math.PI / 2; parent.add(m); return m;
};
// 조개 껍데기 반쪽: 위(+y)로 펼친 둥근 부채 · 골 9 줄 · 잔물결 가장자리 · 안쪽(+z)이 오목 (반지름 1)
const shellGeo = () => {
  const span = 2.7, geo = new THREE.RingGeometry(0.04, 1, 90, 8, Math.PI / 2 - span / 2, span), p = geo.attributes.position, f = (9 * Math.PI * 2) / span;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), r = Math.hypot(x, y), a = Math.atan2(y, x) - Math.PI / 2, w = Math.cos(f * a);
    // 양옆 끝은 짧게 (둥근 조개 윤곽) · 끝에 잔물결
    const k = (1 - 0.35 * (a / (span / 2)) ** 4) * (1 + 0.035 * w * r ** 3);
    p.setXYZ(i, x * k, y * k, 0.03 * w * r + 0.22 * r * r);
  }
  geo.computeVertexNormals(); return geo;
};
// 앞(+z)을 보는 원통 (렌즈 · 꼭지)
const front = (m) => { m.rotation.x = Math.PI / 2; return m; };

export const PROP_MODELS = {
  // ⑥ 관광 쌍안경: 볼트 박힌 둥근 받침 · 굵은 기둥 · 동전 넣는 상자 · 네모난 머리 앞에 큰 렌즈 두 알 (눈처럼) · 뒤에 눈대는 곳 · 옆 손잡이
  tourist_binoculars: (g) => {
    const body = '#2a2a2e', shade = '#18181b', rim = '#6a6a72', lens = '#bfd3e0';
    cylinder(0.2, 0.22, 0.05, shade, 0, 0.025, 0, g, 28);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + 0.5; sphere(0.02, rim, Math.cos(a) * 0.165, 0.055, Math.sin(a) * 0.165, g, 1, 0.6, 1); }
    cylinder(0.09, 0.14, 0.08, body, 0, 0.09, 0, g, 24);
    cylinder(0.085, 0.09, 0.32, body, 0, 0.29, 0, g, 20);
    cylinder(0.105, 0.105, 0.05, shade, 0, 0.47, 0, g, 20);
    cylinder(0.06, 0.065, 0.34, body, 0, 0.66, 0, g, 16);
    // 동전 상자: 기둥 앞 · 동전 구멍 · 단추
    box(0.15, 0.2, 0.09, body, 0, 0.68, 0.075, g);
    box(0.07, 0.014, 0.012, rim, 0, 0.75, 0.122, g);
    sphere(0.018, rim, -0.03, 0.66, 0.12, g, 1, 1, 0.6); sphere(0.018, rim, 0.03, 0.66, 0.12, g, 1, 1, 0.6);
    cylinder(0.075, 0.065, 0.06, shade, 0, 0.85, 0, g, 16);
    // 목 받침 (머리를 잡는 ㄷ자)
    box(0.24, 0.05, 0.14, shade, 0, 0.895, 0, g);
    // 머리
    box(0.58, 0.32, 0.38, body, 0, 1.07, 0, g);
    box(0.5, 0.05, 0.32, shade, 0, 1.235, -0.01, g);
    for (const sx of [-0.14, 0.14]) {
      // 앞 렌즈: 테두리 통 · 하늘빛 렌즈 · 가운데 짙은 동자 · 반짝
      front(cylinder(0.112, 0.118, 0.07, rim, sx, 1.07, 0.215, g, 24));
      front(cylinder(0.09, 0.09, 0.02, lens, sx, 1.07, 0.252, g, 24));
      front(cylinder(0.04, 0.04, 0.02, shade, sx, 1.065, 0.258, g, 16));
      sphere(0.02, '#ffffff', sx - 0.04, 1.11, 0.262, g, 1, 1, 0.4);
      // 뒤 눈대는 곳
      front(cylinder(0.055, 0.06, 0.08, shade, sx * 0.85, 1.09, -0.225, g, 16));
    }
    // 옆 손잡이
    for (const s of [-1, 1]) {
      cylinder(0.035, 0.035, 0.1, shade, s * 0.34, 1.04, -0.04, g, 12).rotation.z = Math.PI / 2;
      sphere(0.045, shade, s * 0.395, 1.04, -0.04, g);
    }
  },

  // ⑨ 오크통: 가운데가 불룩한 나무통 · 널(세로 판) 무늬 · 위아래 테두리 띠 + 굵은 철 띠 두 줄 · 윗면 둥근 뚜껑
  oak_barrel: (g) => {
    const wood = '#a87a4e', shade = '#7e5534', iron = '#3a3a3e', top = '#c69a66';
    const H = 0.78, R = (y) => 0.33 + 0.085 * Math.sin(Math.PI * y / H);
    const prof = (d = 0, y0 = 0, y1 = H, n = 12) => Array.from({ length: n + 1 }, (_, i) => { const y = y0 + ((y1 - y0) * i) / n; return [R(y) + d, y]; });
    const W1 = toonMat({ color: wood, side: THREE.DoubleSide }), W2 = toonMat({ color: '#9c7047', side: THREE.DoubleSide });
    const N = 14, step = (Math.PI * 2) / N;
    for (let i = 0; i < N; i++) {
      lathe(prof(), i % 2 ? W2 : W1, g, 3, i * step, step);
      // 널 사이 홈
      lathe(prof(0.003), toonMat(shade), g, 1, i * step - 0.012, 0.024);
    }
    // 철 띠: 위아래 가장자리 (얇게) · 위 1/4 · 아래 1/4 (굵게)
    const band = (y0, y1) => lathe([[R(y0) + 0.002, y0], ...prof(0.014, y0 + 0.006, y1 - 0.006, 4), [R(y1) + 0.002, y1]], toonMat(iron), g, 40);
    band(0, 0.05); band(H - 0.05, H); band(0.17, 0.235); band(H - 0.235, H - 0.17);
    for (const y of [0.2, H - 0.2]) for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + 0.4; sphere(0.012, '#5a5a60', Math.cos(a) * (R(y) + 0.016), y, Math.sin(a) * (R(y) + 0.016), g); }
    // 윗면: 살짝 들어간 뚜껑 · 안쪽 벽 · 테두리
    cylinder(0.322, 0.322, 0.03, top, 0, H - 0.03, 0, g, 40);
    cylinder(0.24, 0.24, 0.004, '#b98b58', 0, H - 0.013, 0, g, 40);
    ring(0.326, 0.012, wood, 0, H, 0, g);
    cylinder(0.33, 0.33, 0.02, shade, 0, 0.01, 0, g, 40);
  },

  // ⑯ 조개 분수: 크림 돌 받침 · 물결 테두리 큰 수반 · 작은 윗 수반 · 꼭대기에 벌어진 조개 + 진주 · 윗 수반에서 흘러내리는 물줄기
  shell_fountain: (g) => {
    const stone = '#e6dcc6', shade = '#c9bc9f', water = '#bfe3ea', hi = '#ffffff';
    const S1 = toonMat({ color: stone, side: THREE.DoubleSide });
    const Wm = toonMat({ color: water, transparent: true, opacity: 0.82, depthWrite: false });
    const Wf = toonMat({ color: water, transparent: true, opacity: 0.6, depthWrite: false });
    // 받침 (발 · 잘록한 목)
    lathe([[0, 0], [0.24, 0], [0.25, 0.03], [0.22, 0.07], [0.15, 0.1], [0.1, 0.15], [0.08, 0.24], [0.085, 0.32], [0.12, 0.38], [0, 0.39]], toonMat(shade), g, 32);
    cylinder(0.245, 0.245, 0.02, shade, 0, 0.012, 0, g, 32);
    // 아래 수반
    const low = lathe([[0, 0.37], [0.12, 0.38], [0.26, 0.42], [0.38, 0.49], [0.45, 0.56], [0.47, 0.6], [0.455, 0.63], [0.43, 0.625], [0.41, 0.6], [0.3, 0.55], [0, 0.535]], S1, g, 48);
    scallop(low, 8, 0.05, 0.47);
    cylinder(0.41, 0.41, 0.02, Wm, 0, 0.585, 0, g, 40);
    ring(0.16, 0.006, hi, 0, 0.597, 0, g); ring(0.28, 0.006, hi, 0, 0.597, 0, g);
    // 가운데 기둥
    cylinder(0.05, 0.075, 0.26, stone, 0, 0.67, 0, g, 20);
    sphere(0.075, stone, 0, 0.62, 0, g, 1, 0.5, 1);
    // 위 수반
    const up = lathe([[0, 0.78], [0.08, 0.79], [0.17, 0.82], [0.24, 0.865], [0.265, 0.9], [0.25, 0.92], [0.225, 0.905], [0.15, 0.87], [0, 0.855]], S1, g, 40);
    scallop(up, 6, 0.08, 0.265);
    cylinder(0.215, 0.215, 0.015, Wm, 0, 0.893, 0, g, 32);
    ring(0.12, 0.005, hi, 0, 0.902, 0, g);
    // 조개: 아래 껍데기는 앞으로 · 위 껍데기는 위로 벌어짐 (부채꼴 골 7 줄) · 가운데 진주
    cylinder(0.04, 0.055, 0.08, stone, 0, 0.92, -0.03, g, 16);
    const half = (rotX, len, flip) => {
      const m = new THREE.Mesh(shellGeo(), S1); m.position.set(0, 0.97, -0.07); m.rotation.x = rotX;
      m.scale.set(len, len, flip ? -len : len); g.add(m);
    };
    half(-0.3, 0.3); half(Math.PI / 2 - 0.35, 0.24, true);
    sphere(0.035, shade, 0, 0.97, -0.07, g, 1.3, 0.9, 1);
    sphere(0.05, '#fbf6ea', 0, 1.0, 0.02, g);
    sphere(0.014, hi, -0.018, 1.02, 0.06, g);
    // 물줄기: 위 수반 물결 끝 6 곳에서 아래 수반으로 · 조개에서 위 수반으로 한 줄
    const stream = (p0, p1, p2, r) => g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(p0, p1, p2), 12, r, 6), Wf));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      stream(new THREE.Vector3(c * 0.27, 0.91, s * 0.27), new THREE.Vector3(c * 0.34, 0.9, s * 0.34), new THREE.Vector3(c * 0.35, 0.6, s * 0.35), 0.014);
      sphere(0.012, hi, c * 0.33, 0.8, s * 0.33, g);
    }
    stream(new THREE.Vector3(0, 1.0, 0.11), new THREE.Vector3(0, 1.0, 0.17), new THREE.Vector3(0, 0.9, 0.17), 0.012);
  },

  // ㉑ 새장 스탠드: 둥근 받침 · 깎은 나무 기둥 · 접시 위 동 새장 (세로 살 · 둥근 지붕 · 매다는 고리) · 횃대 위 초록 장식 공
  birdcage_stand: (g) => {
    const cage = '#a85a3a', stand = '#8a4a30', deco = '#8ab84a';
    lathe([[0, 0], [0.21, 0], [0.22, 0.025], [0.2, 0.05], [0.1, 0.07], [0.06, 0.1], [0, 0.1]], toonMat(stand), g, 32);
    cylinder(0.03, 0.036, 0.84, stand, 0, 0.52, 0, g, 12);
    sphere(0.055, stand, 0, 0.14, 0, g, 1, 0.6, 1);
    sphere(0.048, stand, 0, 0.45, 0, g, 1, 0.7, 1);
    sphere(0.048, stand, 0, 0.75, 0, g, 1, 0.7, 1);
    cylinder(0.09, 0.03, 0.09, stand, 0, 0.92, 0, g, 16);
    // 접시 (새장 바닥)
    cylinder(0.22, 0.2, 0.045, stand, 0, 0.985, 0, g, 32);
    ring(0.205, 0.014, cage, 0, 1.015, 0, g);
    // 새장: 세로 살 14 · 가로 고리 3 · 둥근 지붕 살 · 꼭대기 고리
    const R = 0.19, y0 = 1.01, y1 = 1.38, N = 14;
    for (let i = 0; i < N; i++) { const a = (i / N) * Math.PI * 2; cylinder(0.007, 0.007, y1 - y0, cage, Math.cos(a) * R, (y0 + y1) / 2, Math.sin(a) * R, g, 6); }
    ring(R, 0.012, cage, 0, 1.06, 0, g); ring(R, 0.008, cage, 0, 1.24, 0, g); ring(R, 0.012, cage, 0, y1, 0, g);
    const arcM = toonMat(cage);
    for (let i = 0; i < N / 2; i++) {
      const m = new THREE.Mesh(new THREE.TorusGeometry(R, 0.007, 6, 20, Math.PI), arcM);
      m.position.y = y1; m.scale.y = 0.85; m.rotation.y = (i / N) * Math.PI * 2; g.add(m);
    }
    sphere(0.035, cage, 0, y1 + R * 0.85, 0, g);
    ring(0.04, 0.009, cage, 0, y1 + R * 0.85 + 0.07, 0, g, false);
    // 횃대 · 초록 공 · 작은 모이 그릇
    cylinder(0.008, 0.008, 0.36, stand, 0, 1.17, 0, g, 6).rotation.z = Math.PI / 2;
    sphere(0.07, deco, 0.02, 1.245, 0.02, g);
    sphere(0.018, '#ffffff', -0.01, 1.28, 0.08, g, 1, 1, 0.5);
    cylinder(0.04, 0.03, 0.03, cage, -0.08, 1.03, 0.08, g, 12);
  },

  // ㉓ 과일 음료 유리병: 바닥에 놓는 큰 유리병 (반투명) · 안에 오렌지 · 레몬 · 키위 · 딸기 조각 · 갈색 뚜껑 · 앞 아래 꼭지
  fruit_drink_jar: (g) => {
    const gl = '#e6f0f0', lid = '#6a5040', orange = '#f0a040', lemon = '#f2d45a', kiwi = '#8ab84a', berry = '#e0505a', tap = '#8a7a68';
    const pale = (c, t) => { const a = new THREE.Color(c).lerp(new THREE.Color('#ffffff'), t); return `#${a.getHexString()}`; };
    // 안쪽 먼저: 과일 조각 (둥근 단면 = 껍질 + 밝은 속)
    const fruits = Array.from({ length: 30 }, (_, i) => [orange, lemon, kiwi, berry][(i * 3 + (i >> 2)) % 4]);
    fruits.forEach((c, i) => {
      const a = i * 2.4 + rnd(i, 1), d = 0.06 + rnd(i, 2) * 0.13, y = 0.06 + (i / fruits.length) * 0.42 + rnd(i, 3) * 0.04;
      const p = new THREE.Group(); p.position.set(Math.cos(a) * d, y, Math.sin(a) * d);
      p.rotation.set(rnd(i, 4) * 3, rnd(i, 5) * 3, rnd(i, 6) * 3); g.add(p);
      if (c === berry) {
        sphere(0.05, berry, 0, 0, 0, p, 0.85, 1.15, 0.5);
        sphere(0.034, pale(berry, 0.55), 0, -0.005, 0.014, p, 0.7, 1, 0.3);
        return;
      }
      const r = c === kiwi ? 0.062 : 0.075;
      cylinder(r, r, 0.022, c === kiwi ? '#7a5a3a' : c, 0, 0, 0, p, 18);
      cylinder(r * 0.86, r * 0.86, 0.026, c === kiwi ? kiwi : pale(c, 0.22), 0, 0, 0, p, 18);
      if (c === kiwi) cylinder(r * 0.3, r * 0.3, 0.03, pale(kiwi, 0.75), 0, 0, 0, p, 10);
    });
    // 음료 (연한 초록빛 물)
    lathe([[0, 0.014], [0.25, 0.014], [0.26, 0.05], [0.26, 0.5], [0, 0.5]], toonMat({ color: '#d4ead2', transparent: true, opacity: 0.3, depthWrite: false }), g, 32);
    // 유리병: 둥근 바닥 · 곧은 몸 · 어깨 · 목
    lathe([[0, 0.002], [0.22, 0.002], [0.262, 0.025], [0.272, 0.07], [0.272, 0.5], [0.262, 0.56], [0.228, 0.595], [0.215, 0.612], [0.215, 0.625]], glass(gl, 0.3), g, 40);
    ring(0.22, 0.008, glass(gl, 0.5), 0, 0.615, 0, g);
    // 뚜껑 · 손잡이
    cylinder(0.235, 0.238, 0.055, lid, 0, 0.645, 0, g, 36);
    cylinder(0.21, 0.235, 0.03, lid, 0, 0.685, 0, g, 36);
    cylinder(0.045, 0.055, 0.03, lid, 0, 0.712, 0, g, 16);
    sphere(0.05, lid, 0, 0.728, 0, g, 1, 0.45, 1);
    // 꼭지: 병에 붙는 고리 · 몸통 · 아래로 난 주둥이 · 위 손잡이
    front(cylinder(0.05, 0.05, 0.03, tap, 0.08, 0.12, 0.266, g, 16));
    front(cylinder(0.032, 0.036, 0.07, tap, 0.08, 0.12, 0.31, g, 12));
    sphere(0.046, tap, 0.08, 0.12, 0.34, g);
    cylinder(0.018, 0.024, 0.06, tap, 0.08, 0.07, 0.345, g, 10);
    box(0.03, 0.08, 0.03, tap, 0.08, 0.18, 0.34, g);
  },
};

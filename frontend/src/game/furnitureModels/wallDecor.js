// 논현 가구 모형 [벽 장식] 6종: 마크라메 태피스트리 · 화이트 로즈 드라이 스웨그 · 솔방울 가랜드 · 드라이플라워 집게 가랜드 · 벽걸이 청소도구 걸이 · 화이트 벽 스위치
//  모두 벽걸이 (mount 'wall'): 뒤는 벽(z = -d/2) 에 납작 · 앞 +z · 걷는 길을 막지 않음
import { THREE, box, sphere, cylinder, toonMat } from './kit.js';

const UP = new THREE.Vector3(0, 1, 0);
const V = (p) => (p.isVector3 ? p : new THREE.Vector3(...p));
const NAIL = '#6a6a72';
// 결정적 난수 (자리가 매번 같게)
const rnd = (i, k = 0) => { const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
// 색 밝기 조절 (#rrggbb, -255..255)
const hex = (h, d) => { const n = parseInt(h.slice(1), 16), c = (v) => Math.max(0, Math.min(255, v + d)); return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => c(v).toString(16).padStart(2, '0')).join('')}`; };

// 두 점 사이 막대 (끈 · 줄기 · 손잡이) · r2 = 시작 쪽 굵기
function bar(a, b, r, color, parent, seg = 8, r2 = r) {
  const A = V(a), B = V(b), d = B.clone().sub(A);
  const m = cylinder(r, r2, d.length(), color, 0, 0, 0, parent, seg);
  m.position.copy(A).add(B).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(UP, d.normalize());
  return m;
}
// 곡선 관 (덩굴 · 가랜드 줄 · 마크라메 늘어진 끈)
function tube(pts, r, color, parent, seg = 30, rseg = 6) {
  const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(V)), seg, r, rseg, false), typeof color === 'string' ? toonMat(color) : color);
  parent.add(m); return m;
}
// 납작한 잎 (벽 쪽으로 눌린 타원): 가운데 (x, y, z) · 길이 방향 각 a
function flat(rx, ry, color, x, y, z, a, parent, sz = 0.008) {
  const m = sphere(1, color, x, y, z, parent); m.scale.set(rx, ry, sz); m.rotation.z = a; return m;
}
// 벽 못 (머리만 살짝)
function nail(x, y, parent) {
  cylinder(0.018, 0.018, 0.012, NAIL, x, y, -0.494, parent, 12).rotation.x = Math.PI / 2;
  sphere(0.014, NAIL, x, y, -0.486, parent, 1, 1, 0.6);
}
// 나비 리본 (고리 둘 · 꼬리 둘 · 가운데 매듭): 가운데 (x, y, z) · 크기 k
function bow(x, y, z, k, color, parent) {
  const mt = toonMat(color);
  sphere(0.02 * k, mt, x, y, z + 0.006, parent, 1, 0.9, 0.7);
  for (const s of [-1, 1]) {
    const loop = new THREE.Mesh(new THREE.TorusGeometry(0.032 * k, 0.009 * k, 6, 16), mt);
    loop.position.set(x + s * 0.038 * k, y + 0.008 * k, z); loop.scale.set(1.2, 0.7, 1); loop.rotation.set(0, s * 0.3, s * 0.25); parent.add(loop);
    const tail = cylinder(0.008 * k, 0.012 * k, 0.085 * k, mt, x + s * 0.026 * k, y - 0.045 * k, z + 0.004, parent, 6);
    tail.rotation.z = s * 0.35; tail.scale.z = 0.45;
  }
}
// 솔방울 (아래로 매달림): 꼭지 (x, y, z) · 둥근 윗머리 · 가운데 가장 넓고 아래로 뾰족 · 비늘 단 (층층 깔때기)
function pinecone(x, y, z, r, color, parent) {
  const lt = toonMat(hex(color, 22)), dk = toonMat(hex(color, -18));
  cylinder(r * 0.16, r * 0.14, r * 0.3, hex(color, -40), x, y - r * 0.1, z, parent, 8);
  sphere(r * 0.78, dk, x, y - r * 0.42, z, parent, 1, 0.5, 0.8);
  [0.85, 1.0, 0.88, 0.66, 0.42].forEach((k, i) => {
    const R = r * k, m = cylinder(R, R * 0.62, r * 0.5, i % 2 ? dk : lt, x, y - r * 0.6 - i * r * 0.4, z, parent, 9);
    m.scale.z = 0.8; m.rotation.y = i * 0.35;
  });
  sphere(r * 0.2, dk, x, y - r * 2.45, z, parent);
}

export const WALL_DECOR_MODELS = {
  // ㉔ 마크라메 태피스트리 (벽): 못 (≈ 2.45) 에 끈 삼각 고리 · 원목 막대 (≈ 2.3 · 폭 0.64) · 크림 직물 (위 매듭 띠 · 다이아 무늬 · U 자 늘어진 끈 두 줄) · 아래 V 자로 긴 술 · 아래 끝 ≈ 1.4
  macrame_tapestry: (g, item) => {
    const [CORD, SHADE, ROD] = item.colors, ROD_Y = 2.3, W = 0.23, ZB = -0.488, ZF = -0.46;
    const cm = toonMat(CORD), sm = toonMat(SHADE);
    // 못 · 매다는 끈 (막대 양 끝으로)
    nail(0, 2.46, g);
    for (const s of [-1, 1]) bar([0, 2.46, -0.484], [s * 0.28, ROD_Y + 0.01, -0.472], 0.006, SHADE, g, 6);
    // 원목 막대 · 둥근 끝
    bar([-0.32, ROD_Y, -0.47], [0.32, ROD_Y, -0.47], 0.02, ROD, g, 12);
    for (const s of [-1, 1]) sphere(0.026, hex(ROD, -14), s * 0.32, ROD_Y, -0.47, g);
    // 몸판: 위는 네모 · 아래는 V 자로 좁아짐 (얇은 판 · 뒤는 벽에)
    const sh = new THREE.Shape();
    sh.moveTo(-W, ROD_Y - 0.01); sh.lineTo(W, ROD_Y - 0.01); sh.lineTo(W, 1.98); sh.lineTo(0, 1.74); sh.lineTo(-W, 1.98); sh.closePath();
    const body = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: 0.02, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.008, bevelSegments: 2 }), cm);
    body.position.z = ZB; g.add(body);
    // 막대에 감은 고리 (종달새 매듭): 한 줄 둥근 매듭
    for (let i = 0; i < 9; i++) sphere(0.024, i % 2 ? sm : cm, -W + 0.025 + i * ((2 * W - 0.05) / 8), ROD_Y - 0.015, -0.462, g, 1, 1.1, 0.7);
    // 매듭 띠: 위 · 아래 가로 줄
    for (const y of [2.245, 2.075]) bar([-W + 0.01, y, ZF + 0.002], [W - 0.01, y, ZF + 0.002], 0.009, SHADE, g, 6).rotation.z = Math.PI / 2;
    // 다이아 무늬: 띠 안 엇갈린 매듭 (사선 짧은 막대 + 매듭 알)
    for (let r = 0; r < 3; r++) for (let i = 0; i < 5; i++) {
      const x = -0.16 + i * 0.08 + (r % 2 ? 0.04 : 0), y = 2.205 - r * 0.045;
      if (Math.abs(x) > W - 0.03) continue;
      sphere(0.018, r % 2 ? cm : sm, x, y, ZF + 0.004, g, 1, 0.85, 0.55);
    }
    // U 자로 늘어진 끈 두 줄 (가운데 아래로)
    for (const [d, c] of [[0, SHADE], [0.05, CORD]]) {
      tube(Array.from({ length: 9 }, (_, i) => { const t = i / 8 * 2 - 1; return [t * (W - 0.03 - d * 0.6), 2.04 - d - (1 - t * t) * (0.13 - d * 0.3), ZF + 0.006]; }), 0.011, c, g, 24);
    }
    // 세로 끈 결 (몸판 위 옅은 줄)
    for (let i = 0; i < 7; i++) {
      const x = -0.18 + i * 0.06, y1 = 1.98 - (0.24 * (1 - Math.abs(x) / W));
      box(0.006, Math.max(0.05, 2.06 - y1 - 0.02), 0.004, SHADE, x, (2.06 + y1) / 2, ZF + 0.001, g);
    }
    // 술: V 자 아래 끝에서 길게 (가운데가 가장 김) · 위 감은 띠
    for (let i = 0; i < 9; i++) {
      const t = (i - 4) / 4, x = t * (W - 0.02), top = 1.98 - (1 - Math.abs(t)) * 0.24 + 0.02, len = 0.17 + (1 - Math.abs(t)) * 0.17;
      sphere(0.019, sm, x, top, ZF - 0.002, g, 1, 1.2, 0.6);
      const m = cylinder(0.017, 0.028, len, i % 2 ? sm : cm, x, top - len / 2 - 0.015, ZF - 0.008, g, 8); m.scale.z = 0.55;
    }
  },

  // ㉕ 화이트 로즈 드라이 스웨그 (벽): 못 (≈ 2.12) 에 마끈 고리 · 위로 곧게 솟은 마른 줄기 묶음 · 마끈 나비 리본 (≈ 1.9) · 아래로 퍼지는 흰 장미 송이 + 마른 잎 · 아래 끝 ≈ 1.45
  white_rose_swag: (g, item) => {
    const [ROSE, SHADE, LEAF, RIB] = item.colors, STEM = '#8e9470', ZC = -0.42, TIE = 1.9;
    // 못 · 마끈 고리
    nail(0, 2.12, g);
    for (const s of [-1, 1]) bar([0, 2.12, -0.484], [s * 0.022, TIE + 0.02, ZC], 0.004, RIB, g, 6);
    // 줄기: 묶은 곳 위로 곧게 (살짝 부채)
    for (let i = 0; i < 6; i++) {
      const t = (i - 2.5) / 2.5;
      bar([t * 0.012, TIE - 0.04, ZC + (rnd(i, 1) - 0.5) * 0.02], [t * 0.045, 2.08 + rnd(i) * 0.04 - Math.abs(t) * 0.03, ZC - 0.01 + (rnd(i, 2) - 0.5) * 0.03], 0.007, STEM, g, 6);
    }
    // 마끈 감은 띠 · 나비 리본
    cylinder(0.026, 0.024, 0.04, RIB, 0, TIE, ZC, g, 12).scale.z = 0.8;
    bow(0, TIE, ZC + 0.03, 1.1, RIB, g);
    // 마른 잎: 송이 둘레 밖으로 삐죽 (장미 뒤)
    for (let i = 0; i < 10; i++) {
      const s = i % 2 ? 1 : -1, y = 1.84 - (i >> 1) * 0.08, half = 0.06 + (1.86 - y) * 0.55;
      flat(0.055, 0.02, i % 3 ? LEAF : hex(LEAF, -20), s * (half + 0.01), y - 0.01, ZC - 0.03, s * (0.5 + rnd(i) * 0.5), g, 0.01);
    }
    // 송이 속 (잎색 · 위 좁고 아래 둥글게)
    const core = sphere(1, hex(LEAF, -30), 0, 1.66, ZC - 0.01, g); core.scale.set(0.15, 0.2, 0.06);
    // 장미: 둥근 송이 + 앞 소용돌이 고리 (위 좁고 아래 넓은 삼각 송이)
    const rm = toonMat(ROSE), sm = toonMat(SHADE), rows = [[1.84, 1], [1.76, 2], [1.67, 3], [1.58, 4], [1.5, 3]];
    let k = 0;
    for (const [y, n] of rows) {
      const half = (n - 1) * 0.055;
      for (let i = 0; i < n; i++, k++) {
        const x = (n === 1 ? 0 : -half + (2 * half * i) / (n - 1)) + (rnd(k, 3) - 0.5) * 0.02, r = 0.045 + rnd(k, 4) * 0.01, z = ZC + 0.02 + (1 - Math.abs(x) / 0.2) * 0.02;
        sphere(r, rm, x, y, z, g, 1, 0.95, 0.85);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(r * 0.5, r * 0.14, 6, 14), sm);
        ring.position.set(x, y + r * 0.05, z + r * 0.72); ring.rotation.z = rnd(k, 5) * 3; g.add(ring);
        sphere(r * 0.24, sm, x + r * 0.05, y + r * 0.08, z + r * 0.78, g, 1, 1, 0.6);
      }
    }
  },

  // ㉖ 솔방울 가랜드 (벽): 못 둘 사이 가로 덩굴 (≈ 2.4) · 길이 다른 초록 덩굴 넷이 아래로 · 작은 잎 · 붉은 · 크림 열매 · 끝에 솔방울 · 아래 끝 ≈ 1.4
  pinecone_garland: (g, item) => {
    const [VINE, CONE, BERRY, BERRY2] = item.colors, TOP = 2.4, Z = -0.465;
    const vm = toonMat(VINE), vd = toonMat(hex(VINE, -22)), bm = toonMat(BERRY), b2 = toonMat(BERRY2);
    // 위 가로 덩굴 · 못 둘
    for (const s of [-1, 1]) nail(s * 0.34, TOP, g);
    tube(Array.from({ length: 9 }, (_, i) => { const x = -0.36 + i * 0.09; return [x, TOP - Math.sin((i / 8) * Math.PI) * 0.035 + Math.sin(i * 1.7) * 0.008, Z]; }), 0.011, VINE, g, 30);
    // 아래로 늘어진 덩굴: x · 길이
    const strands = [[-0.25, 0.86], [-0.09, 0.55], [0.08, 0.98], [0.24, 0.7]];
    strands.forEach(([x0, len], si) => {
      const y0 = TOP - Math.sin(((x0 + 0.36) / 0.72) * Math.PI) * 0.035, wob = (y) => Math.sin(y * 9 + si * 2) * 0.012;
      tube(Array.from({ length: 7 }, (_, i) => { const y = y0 - (len * i) / 6; return [x0 + wob(y), y, Z + 0.004]; }), 0.007, VINE, g, 20);
      // 작은 잎: 덩굴 양옆으로 번갈아
      const nl = Math.round(len / 0.2);
      for (let i = 0; i < nl; i++) {
        const y = y0 - 0.08 - i * 0.18, s = i % 2 ? 1 : -1;
        flat(0.035, 0.014, i % 2 ? vm : vd, x0 + wob(y) + s * 0.03, y, Z + 0.008, s * 0.6, g, 0.008);
      }
      // 열매 송이: 덩굴 중간에 붉은 · 크림 알 셋
      const by = y0 - len * 0.45 - (si % 2) * 0.05;
      [[0, 0, BERRY], [0.022, -0.018, BERRY2], [-0.02, -0.022, si % 2 ? BERRY : BERRY2]].forEach(([dx, dy, c]) =>
        sphere(0.02, c === BERRY ? bm : b2, x0 + wob(by) + dx, by + dy, Z + 0.016, g));
      // 끝 솔방울 (둘째 덩굴은 작게)
      pinecone(x0 + wob(y0 - len), y0 - len, Z + 0.025, si === 1 ? 0.04 : 0.05, CONE, g);
    });
    // 덩굴 사이 작은 솔방울 · 열매 (가로 덩굴에 짧게)
    for (const [x, l] of [[-0.17, 0.25], [0.16, 0.3]]) {
      bar([x, TOP - 0.03, Z], [x, TOP - l, Z + 0.004], 0.006, VINE, g, 6);
      pinecone(x, TOP - l, Z + 0.02, 0.032, CONE, g);
    }
  },

  // ㉚ 드라이플라워 집게 가랜드 (2칸 폭 · 벽): 양 끝 못 (≈ 2.3) · 살짝 처진 끈 · 원목 빨래집게 다섯 · 거꾸로 매단 작은 꽃다발 (복숭아 · 크림 · 마른 갈색) · 아래 끝 ≈ 1.8
  dried_flower_clip_garland: (g, item) => {
    const [CORD, CLIP, F1, F2, F3] = item.colors, Y0 = 2.3, X0 = 0.92, SAG = 0.08, Z = -0.465, STEM = '#8a8a62';
    const yAt = (x) => Y0 - SAG * (1 - (x / X0) ** 2);
    for (const s of [-1, 1]) nail(s * X0, Y0, g);
    tube(Array.from({ length: 11 }, (_, i) => { const x = -X0 + (i / 10) * X0 * 2; return [x, yAt(x), Z]; }), 0.006, CORD, g, 40);
    const cm = toonMat(CLIP), cd = toonMat(hex(CLIP, -24)), fm = [F1, F2, F3].map((c) => toonMat(c)), fd = [F1, F2, F3].map((c) => toonMat(hex(c, -34)));
    const lm = toonMat('#a8a884');
    for (let b = 0; b < 5; b++) {
      const x = (b - 2) * 0.36, y = yAt(x), main = [0, 2, 1, 0, 2][b];
      const len = 0.3 + rnd(b, 1) * 0.08, tilt = (rnd(b, 2) - 0.5) * 0.12;
      // 빨래집게: 집게 판 둘 (앞 · 뒤) + 가운데 쇠 용수철
      box(0.032, 0.11, 0.01, cd, x, y - 0.01, Z - 0.012, g);
      box(0.034, 0.11, 0.012, cm, x, y - 0.01, Z + 0.012, g);
      cylinder(0.01, 0.01, 0.04, '#9a9aa2', x, y, Z, g, 8).rotation.z = Math.PI / 2;
      // 줄기 묶음 (집게에서 아래로) · 끈 감은 띠
      const g2 = new THREE.Group(); g2.position.set(x, y - 0.06, Z + 0.02); g2.rotation.z = tilt; g.add(g2);
      for (let i = -1; i <= 1; i++) bar([i * 0.006, 0.02, 0], [i * 0.03, -len * 0.45, 0.004 * i], 0.005, STEM, g2, 5);
      cylinder(0.014, 0.014, 0.02, CORD, 0, -0.02, 0, g2, 8);
      // 꽃: 아래로 퍼지는 송이 (주 색 많이 · 다른 색 섞음) · 앞 가운데 짙은 점
      const pts = [[0, -len * 0.55, 0.05], [-0.05, -len * 0.62, 0.04], [0.05, -len * 0.64, 0.042], [-0.03, -len * 0.82, 0.045], [0.035, -len * 0.84, 0.042], [0, -len * 0.98, 0.04], [-0.07, -len * 0.8, 0.032], [0.07, -len * 0.78, 0.034]];
      pts.forEach(([px, py, r], i) => {
        const ci = i % 3 === 2 ? (main + 1 + (b % 2)) % 3 : main;
        sphere(r, fm[ci], px, py, 0.01 + (i < 3 ? 0 : 0.008), g2, 1, 0.9, 0.8);
        if (i < 3) sphere(r * 0.3, fd[ci], px, py + r * 0.1, 0.01 + r * 0.78 + (i < 3 ? 0 : 0.008), g2, 1, 1, 0.5);
      });
      // 마른 잎 둘 (송이 위 양옆)
      for (const s of [-1, 1]) flat(0.045, 0.014, lm, s * 0.06, -len * 0.42, -0.008, s * 0.9, g2, 0.008);
    }
  },

  // ㉜ 벽걸이 청소도구 걸이 (벽): 연한 원목 걸이판 (≈ 1.6 · 폭 0.66) · 둥근 못 셋 · 왼쪽 수수 빗자루 (매듭 띠 둘) · 오른쪽 짙은 솔 · 끈 고리로 걸림 · 아래 끝 ≈ 1.05
  wall_cleaning_rack: (g, item) => {
    const [WOOD, STRAW, BRUSH] = item.colors, RY = 1.6, ZW = -0.5;
    // 걸이판 · 나사 둘
    box(0.66, 0.085, 0.032, WOOD, 0, RY, ZW + 0.016, g);
    for (const s of [-1, 1]) cylinder(0.009, 0.009, 0.006, hex(WOOD, -50), s * 0.28, RY, ZW + 0.034, g, 10).rotation.x = Math.PI / 2;
    // 둥근 못 (나무 막대 + 둥근 머리): 앞으로 살짝 위로
    const pegs = [-0.17, 0.02, 0.2];
    for (const x of pegs) {
      bar([x, RY - 0.005, ZW + 0.03], [x, RY + 0.01, ZW + 0.11], 0.012, hex(WOOD, -12), g, 10);
      sphere(0.02, WOOD, x, RY + 0.012, ZW + 0.115, g, 1, 1, 0.7);
    }
    // 빗자루: 끈 고리 → 원목 손잡이 → 매듭 띠 → 넓게 퍼지는 수수 머리 (앞뒤로 납작)
    const bx = pegs[0], bz = -0.43;
    tube([[bx - 0.014, RY + 0.012, ZW + 0.075], [bx, RY + 0.03, ZW + 0.08], [bx + 0.014, RY + 0.012, ZW + 0.075], [bx, RY - 0.06, bz]], 0.004, BRUSH, g, 12);
    bar([bx, RY - 0.06, bz], [bx, 1.3, bz], 0.014, WOOD, g, 10);
    sphere(0.016, WOOD, bx, RY - 0.06, bz, g);
    const head = cylinder(0.04, 0.115, 0.24, STRAW, bx, 1.19, bz, g, 16); head.scale.z = 0.38;
    const neck = cylinder(0.022, 0.04, 0.06, hex(STRAW, -10), bx, 1.32, bz, g, 12); neck.scale.z = 0.7;
    for (const [y, r] of [[1.29, 0.046], [1.22, 0.07]]) { const m = cylinder(r, r + 0.006, 0.016, BRUSH, bx, y, bz, g, 16); m.scale.z = 0.42; }
    // 수수 결 (앞 옅은 세로 줄)
    for (let i = 0; i < 5; i++) { const t = (i - 2) / 2; box(0.006, 0.12, 0.004, hex(STRAW, -26), bx + t * 0.065, 1.13, bz + 0.042, g).rotation.z = -t * 0.18; }
    // 솔: 끈 고리 → 긴 원목 손잡이 (구멍 둥근 끝) → 원목 몸 → 짙은 털
    const rx = pegs[2], rz = -0.44;
    tube([[rx - 0.014, RY + 0.012, ZW + 0.075], [rx, RY + 0.03, ZW + 0.08], [rx + 0.014, RY + 0.012, ZW + 0.075], [rx, RY - 0.05, rz]], 0.004, BRUSH, g, 12);
    box(0.034, 0.24, 0.022, WOOD, rx, RY - 0.17, rz, g);
    sphere(0.02, WOOD, rx, RY - 0.05, rz, g, 1, 1, 0.6);
    box(0.13, 0.05, 0.04, hex(WOOD, -8), rx, 1.29, rz, g);
    box(0.12, 0.09, 0.034, BRUSH, rx, 1.22, rz - 0.002, g);
    for (let i = 0; i < 4; i++) box(0.005, 0.07, 0.004, hex(BRUSH, -24), rx - 0.045 + i * 0.03, 1.21, rz + 0.016, g);
  },

  // ㉛ 화이트 벽 스위치 (벽): 흰 네모 판 둘 나란히 (≈ 1.2 · 판 0.15) · 판마다 넓은 누름 단추 + 작은 점 · 납작하게
  white_wall_switch: (g, item) => {
    const [PANEL, BTN] = item.colors, Y = 1.2, P = 0.15, GAP = 0.016, ZW = -0.5;
    for (const s of [-1, 1]) {
      const x = s * (P / 2 + GAP / 2);
      box(P, P, 0.016, PANEL, x, Y, ZW + 0.008, g);
      box(P * 0.62, P * 0.66, 0.012, BTN, x, Y, ZW + 0.018, g);
      box(P * 0.56, P * 0.6, 0.012, PANEL, x, Y, ZW + 0.021, g);
      sphere(0.007, BTN, x, Y + P * 0.17, ZW + 0.027, g, 1, 1, 0.4);
    }
  },
};

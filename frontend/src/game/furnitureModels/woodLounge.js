// 논현 가구 [거실 · 원목 · 선반] 모형 8종: 원목 철제 사이드 스툴 · 좌식 테이블 · TV 장식장 · 원목 타원 좌탁 · 동그라미 스툴 · 통나무 받침 선반 · 화이트 철망 벽선반 · 블랙 철제 미니 진열대
//  좌표: 바닥 가운데 원점 · 정면 +z · 단위 m (kit.js)
//  원목 철제 시리즈 (㉓㉔㉕) 는 1차 원목 철제 서랍장 · 왜건 (storage.js) 과 같은 짜임: 쇠 다리 0.04~0.05 각 · 쇠 가로대 0.04×0.035 · 원목 상판 두께 0.06 · 서랍 앞판 0.035 + 검정 막대 손잡이
import { THREE, box, sphere, cylinder, toonMat, glass } from './kit.js';

// 원목 · 철제 색 (storage.js WI 와 같음)
const WI = { wood: '#e3c27a', shade: '#c9a35c', iron: '#1e1e22' };
const PAPER = '#f1ead8';

// 두 점 A → B 를 잇는 막대 (비스듬한 다리 · 가새): 원기둥 (위 반지름 rt · 아래 rb)
function strut(rt, rb, A, B, color, parent, seg = 10) {
  const a = new THREE.Vector3(...A), b = new THREE.Vector3(...B), d = b.clone().sub(a);
  const m = cylinder(rb, rt, d.length(), color, 0, 0, 0, parent, seg); // 원기둥 +y 쪽 = B
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return m;
}
// 쇠 각관 막대 (A → B · 단면 t)
function bar(t, A, B, color, parent) {
  const a = new THREE.Vector3(...A), b = new THREE.Vector3(...B), d = b.clone().sub(a);
  const m = box(t, d.length() + t, t, color, 0, 0, 0, parent);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return m;
}
// 원목 철제 서랍 (서랍장과 같은 앞판 · 막대 손잡이): 가운데 x, y · 너비 w · 높이 h · 앞면 z
function ironDrawer(w, h, x, y, z, parent) {
  const { wood, iron } = WI, hl = Math.min(0.24, w * 0.45);
  box(w, h, 0.035, wood, x, y, z, parent);
  cylinder(0.016, 0.016, hl, iron, x, y, z + 0.055, parent, 8).rotation.z = Math.PI / 2;
  for (const s of [-1, 1]) box(0.024, 0.024, 0.045, iron, x + s * (hl / 2 - 0.01), y, z + 0.035, parent);
}
// 원목 철제 썰매 다리 틀 (옆 하나): 앞뒤 다리 둘 + 바닥 가로대 + 상판 밑 가로대 (x 위치 · 앞뒤 ±lz · 높이 h)
function sledFrame(x, lz, h, parent, t = 0.04) {
  const { iron } = WI;
  for (const s of [-1, 1]) box(t, h, t, iron, x, h / 2, s * lz, parent);
  box(t, 0.035, lz * 2 + t, iron, x, 0.0175, 0, parent);
  box(t, 0.035, lz * 2, iron, x, h - 0.0175, 0, parent);
}
// 다육 로제트 (도톰한 잎 겹) · 가운데 x, y(흙 위), z
function succulent(x, y, z, s, color, parent) {
  const dk = new THREE.Color(color).multiplyScalar(0.78).getStyle();
  sphere(0.03 * s, color, x, y + 0.045 * s, z, parent);
  for (let k = 0; k < 7; k++) {
    const a = k / 7 * Math.PI * 2, r = 0.05 * s;
    const l = sphere(0.045 * s, k % 2 ? color : dk, x + Math.cos(a) * r, y + 0.03 * s, z + Math.sin(a) * r, parent, 0.55, 0.45, 1);
    l.rotation.y = -a + Math.PI / 2; l.rotation.x = -0.5;
  }
  for (let k = 0; k < 5; k++) {
    const a = k / 5 * Math.PI * 2 + 0.6, r = 0.025 * s;
    const l = sphere(0.035 * s, color, x + Math.cos(a) * r, y + 0.06 * s, z + Math.sin(a) * r, parent, 0.55, 0.5, 1);
    l.rotation.y = -a + Math.PI / 2; l.rotation.x = -0.9;
  }
}
// 갈색 화분 + 다육 (밑 y0 · 높이 0.13)
function succulentPot(pot, plant, x, y0, z, parent) {
  const soil = '#4a3a2c';
  cylinder(0.085, 0.065, 0.12, pot, x, y0 + 0.06, z, parent, 18);
  cylinder(0.092, 0.092, 0.025, pot, x, y0 + 0.118, z, parent, 18);
  cylinder(0.075, 0.075, 0.01, soil, x, y0 + 0.127, z, parent, 18);
  succulent(x, y0 + 0.12, z, 1, plant, parent);
}
// 회색 뚜껑 통 (밑 y0 · 높이 h)
function canister(gray, x, y0, z, r, h, parent) {
  const lid = new THREE.Color(gray).offsetHSL(0, 0, 0.08).getStyle();
  cylinder(r, r, h - 0.03, gray, x, y0 + (h - 0.03) / 2, z, parent, 22);
  cylinder(r + 0.008, r + 0.008, 0.035, lid, x, y0 + h - 0.0175, z, parent, 22);
  cylinder(r * 0.98, r + 0.008, 0.008, lid, x, y0 + h + 0.003, z, parent, 22);
}

export const WOOD_LOUNGE_MODELS = {
  // ㉓ 원목 철제 사이드 스툴: 네모 원목 상판 (윗면 0.40 · 두께 0.06) · 양옆 검정 쇠 썰매 다리 틀 · 앞뒤 상판 밑 가로대
  wood_iron_side_stool: (g, item) => {
    const [wood, , iron] = item.colors || [WI.wood, WI.shade, WI.iron];
    const lx = 0.21, lz = 0.17, h = 0.34;
    for (const s of [-1, 1]) sledFrame(s * lx, lz, h, g);
    for (const s of [-1, 1]) box(lx * 2, 0.035, 0.04, iron, 0, h - 0.0175, s * lz, g); // 앞뒤 가로대
    box(0.52, 0.06, 0.44, wood, 0, 0.37, 0, g); // 상판 (윗면 0.40)
  },

  // ㉔ 원목 철제 좌식 테이블: 넓은 원목 상판 (윗면 0.38) · 양옆 썰매 다리 틀 + 비스듬한 가새 · 앞뒤 상판 밑 가로대
  wood_iron_low_table: (g, item) => {
    const [wood, , iron] = item.colors || [WI.wood, WI.shade, WI.iron];
    const lx = 0.68, lz = 0.31, h = 0.32;
    for (const s of [-1, 1]) {
      sledFrame(s * lx, lz, h, g);
      bar(0.035, [s * lx, 0.035, lz - 0.03], [s * lx, h - 0.035, -lz + 0.03], iron, g); // 옆 가새 (앞 아래 → 뒤 위)
    }
    for (const s of [-1, 1]) box(lx * 2, 0.035, 0.04, iron, 0, h - 0.0175, s * lz, g);
    box(1.5, 0.06, 0.8, wood, 0, h + 0.03, 0, g); // 상판 (윗면 0.38)
  },

  // ㉕ 원목 철제 TV 장식장: 아래 원목 서랍장 (서랍 4 · 오른쪽 여닫이문) · 검정 쇠 틀 · 위로 솟은 사다리 기둥 · 뒤쪽 원목 선반 (접시 · 단지 둘 · 붉은 유리병) (높이 1.55)
  wood_iron_tv_stand: (g, item) => {
    const [wood, shade, iron] = item.colors || [WI.wood, WI.shade, WI.iron];
    const X = 0.77, Z = 0.22, zf = Z, H = 0.6;
    // 아래 장: 몸통 (그늘) · 쇠 다리 4 · 위아래 쇠 가로대 · 옆 원목 판
    box(1.5, 0.48, 0.42, shade, 0, 0.36, 0, g);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.05, H, 0.05, iron, sx * X, H / 2, sz * Z, g);
    for (const y of [0.1, H - 0.02]) {
      for (const sz of [-1, 1]) box(X * 2, 0.04, 0.04, iron, 0, y, sz * Z, g);
      for (const sx of [-1, 1]) box(0.04, 0.04, Z * 2, iron, sx * X, y, 0, g);
    }
    for (const sx of [-1, 1]) box(0.02, 0.44, Z * 2 - 0.04, wood, sx * (X - 0.02), 0.35, 0, g);
    // 앞: 칸 나눔 쇠 세로대 둘 · 왼쪽 두 칸 = 얕은 서랍 + 깊은 서랍 · 오른쪽 칸 = 여닫이문 (세로 막대 손잡이)
    for (const x of [-0.25, 0.25]) box(0.04, 0.46, 0.04, iron, x, 0.35, zf, g);
    for (const x of [-0.5, 0]) {
      ironDrawer(0.44, 0.14, x, 0.48, zf, g);
      ironDrawer(0.44, 0.27, x, 0.255, zf, g);
    }
    box(0.46, 0.42, 0.035, wood, 0.5, 0.345, zf, g);
    cylinder(0.016, 0.016, 0.16, iron, 0.31, 0.38, zf + 0.055, g, 8);
    for (const s of [-1, 1]) box(0.024, 0.024, 0.045, iron, 0.31, 0.38 + s * 0.07, zf + 0.035, g);
    box(1.66, 0.06, 0.56, wood, 0, H + 0.03, 0, g); // 장 상판 (두께 0.06)
    // 위 사다리 기둥 (양옆 · 앞뒤 기둥 둘 · 가로 살 셋) · 꼭대기 가로대 · 뒤 가로대
    const zb = -0.21, zm = 0.0, TOP = 1.55, y0 = H + 0.06;
    for (const sx of [-1, 1]) {
      const x = sx * X;
      for (const z of [zb, zm]) box(0.04, TOP - y0, 0.04, iron, x, (TOP + y0) / 2, z, g);
      for (const y of [0.92, 1.42, TOP - 0.02]) box(0.04, 0.035, zm - zb, iron, x, y, (zb + zm) / 2, g);
    }
    box(X * 2, 0.035, 0.04, iron, 0, TOP - 0.02, zb, g);
    box(X * 2, 0.035, 0.04, iron, 0, 1.13, zb, g);
    // 선반 (윗면 1.2 · 두께 0.05) + 앞 쇠 가로대
    box(X * 2 - 0.04, 0.05, 0.26, wood, 0, 1.175, (zb + zm) / 2, g);
    box(X * 2, 0.035, 0.035, iron, 0, 1.135, zm, g);
    // 선반 위: 갈색 접시 · 사발 겹 (왼쪽)
    const Y = 1.2, zc = (zb + zm) / 2, br = '#7a5236', br2 = '#5e3e28';
    cylinder(0.13, 0.11, 0.025, br, -0.5, Y + 0.0125, zc, g, 24);
    cylinder(0.115, 0.08, 0.05, br2, -0.5, Y + 0.05, zc, g, 24);
    cylinder(0.1, 0.07, 0.05, br, -0.5, Y + 0.095, zc, g, 24);
    cylinder(0.075, 0.075, 0.006, br2, -0.5, Y + 0.121, zc, g, 24);
    // 흰 단지 둘 (갈색 뚜껑)
    for (const x of [-0.12, 0.05]) {
      box(0.13, 0.11, 0.13, '#f0ebe0', x, Y + 0.055, zc, g);
      box(0.135, 0.035, 0.135, '#8a5e3c', x, Y + 0.12, zc, g);
    }
    // 붉은 열매 유리병 (속 → 유리 → 뚜껑)
    for (let i = 0; i < 9; i++) sphere(0.035, i % 2 ? '#b83a3a' : '#9c2c2c', 0.45 + Math.cos(i * 2.4) * 0.045, Y + 0.04 + (i % 3) * 0.035, zc + Math.sin(i * 2.4) * 0.045, g);
    cylinder(0.085, 0.085, 0.16, glass('#e6f0f0', 0.32), 0.45, Y + 0.08, zc, g, 22);
    cylinder(0.088, 0.088, 0.03, '#d8dade', 0.45, Y + 0.175, zc, g, 22);
  },

  // ㉖ 원목 타원 좌탁: 밝은 원목 타원 상판 (윗면 0.35) · 둥근 가장자리 · 바깥으로 살짝 벌어진 둥근 다리 4
  wood_oval_low_table: (g, item) => {
    const [wood, shade] = item.colors || ['#e8c88a', '#c9a35c'];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) strut(0.045, 0.034, [sx * 0.46, 0.3, sz * 0.15], [sx * 0.56, 0.005, sz * 0.22], wood, g);
    for (const sx of [-1, 1]) box(0.08, 0.04, 0.4, shade, sx * 0.46, 0.28, 0, g); // 다리 받침
    const top = cylinder(1, 1, 0.04, wood, 0, 0.325, 0, g, 48); top.scale.set(0.8, 1, 0.4);
    const rim = cylinder(1, 1, 0.025, shade, 0, 0.3, 0, g, 48); rim.scale.set(0.79, 1, 0.39);
    // 둥근 앞 가장자리 (얇은 고리)
    const edge = new THREE.Mesh(new THREE.TorusGeometry(1, 0.025, 6, 64), toonMat(wood));
    edge.rotation.x = Math.PI / 2; edge.scale.set(0.79, 0.39, 1); edge.position.y = 0.325; g.add(edge);
  },

  // ㉗ 원목 동그라미 스툴: 둥근 원목 상판 (윗면 0.40) · 바깥으로 벌어진 다리 3 · 다리 사이 가로대 3
  wood_round_stool: (g, item) => {
    const [wood, shade] = item.colors || ['#e8c88a', '#c9a35c'];
    const A = (i) => i / 3 * Math.PI * 2 + Math.PI / 2; // 다리 하나는 정면
    const at = (i, r, y) => [Math.cos(A(i)) * r, y, Math.sin(A(i)) * r];
    for (let i = 0; i < 3; i++) strut(0.035, 0.03, at(i, 0.13, 0.37), at(i, 0.21, 0), wood, g);
    for (let i = 0; i < 3; i++) strut(0.018, 0.018, at(i, 0.176, 0.17), at((i + 1) % 3, 0.176, 0.17), shade, g, 8);
    cylinder(0.15, 0.15, 0.03, shade, 0, 0.345, 0, g, 28); // 상판 밑 받침
    cylinder(0.22, 0.21, 0.05, wood, 0, 0.375, 0, g, 32); // 상판 (윗면 0.40)
    const edge = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.02, 6, 36), toonMat(wood));
    edge.rotation.x = Math.PI / 2; edge.position.y = 0.38; g.add(edge);
  },

  // ㉘ 통나무 받침 선반 (바닥): 껍질 테두리 원목 판 둘 · 짧은 통나무 받침 · 위 (부엉이 · 사진 액자) · 아래 (붉은 시계 · 책 셋) (높이 0.86)
  log_wall_shelf: (g, item) => {
    const [wood, log, navy, green, red] = item.colors || ['#e3c27a', '#5a4636', '#2f4a6e', '#4e7a5a', '#b83a3a'];
    const cut = '#c9a878';
    // 판: 원목 + 앞뒤 껍질 띠 (자연 모서리) · 윗면 y
    const board = (y, w, d) => {
      box(w, 0.07, d, wood, 0, y - 0.035, 0, g);
      for (const s of [-1, 1]) box(w - 0.04, 0.06, 0.03, log, 0.01 * s, y - 0.04, s * (d / 2 + 0.005), g);
    };
    // 통나무 받침: 껍질 원기둥 + 위아래 단면
    const post = (x, y0, y1, r) => {
      cylinder(r, r * 1.05, y1 - y0, log, x, (y0 + y1) / 2, 0, g, 14);
      cylinder(r * 1.07, r * 1.07, 0.03, '#4a3829', x, y0 + (y1 - y0) * 0.6, 0, g, 14);
    };
    for (const x of [-0.6, 0.6]) post(x, 0, 0.06, 0.07); // 바닥 발
    board(0.13, 1.7, 0.44);
    for (const x of [-0.58, 0.58]) post(x, 0.13, 0.55, 0.085);
    board(0.62, 1.76, 0.46);
    // 위: 갈색 부엉이 장식 (왼쪽) · 초록 사진 액자
    const ow = '#8a5a34', Y = 0.62;
    sphere(0.085, ow, -0.62, Y + 0.08, 0, g, 1, 1.05, 0.9);
    sphere(0.075, ow, -0.62, Y + 0.17, 0.005, g, 1.1, 0.85, 0.9);
    for (const s of [-1, 1]) {
      sphere(0.025, ow, -0.62 + s * 0.055, Y + 0.23, 0, g, 0.8, 1.3, 0.8);
      sphere(0.03, '#c9a070', -0.62 + s * 0.035, Y + 0.17, 0.065, g, 1, 1, 0.5);
      sphere(0.013, '#2a1e18', -0.62 + s * 0.035, Y + 0.17, 0.08, g);
    }
    sphere(0.04, '#a87448', -0.62, Y + 0.07, 0.06, g, 1, 1.2, 0.5);
    const fr = new THREE.Group(); fr.position.set(-0.36, Y, 0.03); fr.rotation.x = -0.15; g.add(fr);
    box(0.17, 0.2, 0.025, green, 0, 0.1, 0, fr);
    box(0.12, 0.15, 0.01, '#9cc6d8', 0, 0.105, 0.014, fr);
    box(0.12, 0.05, 0.012, '#6a9a50', 0, 0.055, 0.015, fr);
    box(0.03, 0.14, 0.06, green, -0.36, Y + 0.07, -0.03, g); // 액자 뒤 받침
    // 아래: 붉은 둥근 탁상시계 (받침 다리) · 책 셋
    const Yb = 0.13;
    const clock = cylinder(0.12, 0.12, 0.05, red, -0.28, Yb + 0.15, 0.02, g, 26); clock.rotation.x = Math.PI / 2;
    const face = cylinder(0.095, 0.095, 0.01, '#f4ead8', -0.28, Yb + 0.15, 0.048, g, 26); face.rotation.x = Math.PI / 2;
    box(0.008, 0.06, 0.006, '#2a1e18', -0.28, Yb + 0.17, 0.056, g);
    box(0.045, 0.008, 0.006, '#2a1e18', -0.26, Yb + 0.15, 0.056, g);
    for (const s of [-1, 1]) strut(0.012, 0.012, [-0.28 + s * 0.06, Yb + 0.07, 0.01], [-0.28 + s * 0.09, Yb, 0.03], red, g, 6);
    [[green, 0.12, 0.3], [green, 0.19, 0.28], [red, 0.26, 0.29], [navy, 0.33, 0.31], [navy, 0.4, 0.27]].forEach(([c, x, h]) => {
      box(0.065, h, 0.24, c, x, Yb + h / 2, -0.02, g);
      box(0.05, 0.012, 0.22, PAPER, x, Yb + h + 0.003, -0.03, g);
      box(0.066, 0.02, 0.2, new THREE.Color(c).offsetHSL(0, 0, 0.15).getStyle(), x, Yb + h - 0.05, 0.002, g).scale.z = 0.1;
    });
  },

  // ㉙ 화이트 철망 벽선반 (벽걸이): 흰 철망 판 (윗면 1.4 · 깊이 0.3) · 테두리 · 아래 삼각 받침 둘 (아래끝 1.08) · 다육 화분 · 회색 통
  white_wire_wall_shelf: (g, item) => {
    const [wh, pot, gray, plant] = item.colors || ['#f2f2f0', '#8a6a48', '#8a8e96', '#6fa84a'];
    const ZB = -0.5, D = 0.3, W = 0.84, Y = 1.4, zc = ZB + D / 2;
    // 철망: 테두리 (앞 · 양옆 · 벽 쪽) + 가로 · 세로 살
    box(W, 0.035, 0.03, wh, 0, Y - 0.0175, ZB + D - 0.015, g);
    box(W, 0.035, 0.03, wh, 0, Y - 0.0175, ZB + 0.015, g);
    for (const s of [-1, 1]) box(0.03, 0.035, D, wh, s * (W / 2 - 0.015), Y - 0.0175, zc, g);
    for (let i = 1; i < 10; i++) box(0.012, 0.012, D - 0.02, wh, -W / 2 + (W / 10) * i, Y - 0.02, zc, g);
    for (let i = 1; i < 4; i++) box(W - 0.02, 0.012, 0.012, wh, 0, Y - 0.026, ZB + (D / 4) * i, g);
    // 앞 장식 띠 (얕은 테 · 둥근 무늬 점)
    box(W, 0.05, 0.012, wh, 0, Y - 0.06, ZB + D - 0.006, g);
    // 받침 둘: 벽 세로대 + 비스듬한 팔 + 벽 고정판
    for (const s of [-1, 1]) {
      const x = s * 0.34;
      box(0.03, 0.3, 0.02, wh, x, Y - 0.17, ZB + 0.01, g);
      bar(0.022, [x, Y - 0.29, ZB + 0.02], [x, Y - 0.04, ZB + D - 0.03], wh, g);
      box(0.06, 0.04, 0.012, '#dcdcda', x, Y - 0.18, ZB + 0.006, g); // 벽 고정판
    }
    // 위: 다육 화분 (왼쪽) · 회색 뚜껑 통 (오른쪽)
    succulentPot(pot, plant, -0.18, Y, zc + 0.01, g);
    canister(gray, 0.17, Y, zc, 0.09, 0.2, g);
  },

  // ㉚ 블랙 철제 미니 진열대: 낮은 검정 철망 판 (윗면 0.3) · 양끝 ㄷ자 다리 · 다육 화분 · 회색 통 (높이 0.5)
  black_iron_mini_stand: (g, item) => {
    const [iron, pot, gray, plant] = item.colors || ['#1e1e22', '#8a6a48', '#8a8e96', '#6fa84a'];
    const W = 0.84, D = 0.38, Y = 0.3, mesh = '#3a3a40';
    // 양끝 다리 (앞뒤 기둥 + 바닥 가로대)
    for (const s of [-1, 1]) {
      const x = s * (W / 2 - 0.03);
      for (const z of [-1, 1]) box(0.04, Y, 0.04, iron, x, Y / 2, z * (D / 2 - 0.03), g);
      box(0.04, 0.035, D - 0.02, iron, x, 0.0175, 0, g);
    }
    // 판 테두리 + 철망 살
    for (const z of [-1, 1]) box(W, 0.045, 0.035, iron, 0, Y - 0.0225, z * (D / 2 - 0.0175), g);
    for (const s of [-1, 1]) box(0.035, 0.045, D, iron, s * (W / 2 - 0.0175), Y - 0.0225, 0, g);
    for (let i = 1; i < 10; i++) box(0.014, 0.014, D - 0.03, mesh, -W / 2 + (W / 10) * i, Y - 0.02, 0, g);
    for (let i = 1; i < 4; i++) box(W - 0.03, 0.014, 0.014, mesh, 0, Y - 0.028, -D / 2 + (D / 4) * i, g);
    // 위 (철망 위에 얹힘)
    succulentPot(pot, plant, -0.2, Y - 0.01, 0.02, g);
    canister(gray, 0.18, Y - 0.01, 0, 0.09, 0.2, g);
  },
};

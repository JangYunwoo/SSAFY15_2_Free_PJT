// 논현 가구 [수납] 모형: 다크우드 옷장 · 다크우드 뷰로 책상 · 원목 철제 서랍장 · 원목 철제 왜건
//  좌표: 바닥 가운데 원점 · 정면 +z · 단위 m (kit.js)
import { THREE, box, sphere, cylinder, toonMat } from './kit.js';

// 다크우드 색 (나무 · 음영 · 하이라이트 · 황동)
const DW = { wood: '#2e2824', shade: '#1c1714', hi: '#4a403a', brass: '#b8934a' };
// 원목 · 철제 색
const WI = { wood: '#e3c27a', shade: '#c9a35c', iron: '#1e1e22', wheel: '#2a2a2e', navy: '#2f4a6e', green: '#4e7a5a', gray: '#8a8e96' };

// 아치 판 모양 (밑 가운데 원점 · 어깨 높이 hs 까지 곧게 → 둥근 어깨 → 가운데 작게 솟은 꼭지)
function archShape(w, h, hs) {
  const s = new THREE.Shape(), x = w / 2, u = h - hs;
  s.moveTo(-x, 0); s.lineTo(x, 0); s.lineTo(x, hs);
  s.bezierCurveTo(x, hs + u * 0.8, x * 0.6, h - u * 0.12, x * 0.3, h - u * 0.12);
  s.quadraticCurveTo(x * 0.12, h - u * 0.04, 0, h);
  s.quadraticCurveTo(-x * 0.12, h - u * 0.04, -x * 0.3, h - u * 0.12);
  s.bezierCurveTo(-x * 0.6, h - u * 0.12, -x, hs + u * 0.8, -x, hs);
  s.closePath();
  return s;
}
// 조각 아치 판: 앞면(+z)으로 조금 튀어나온 판 (모서리 살짝 깎음)
function archPanel(w, h, hs, depth, color, x, y, z, parent) {
  const geo = new THREE.ExtrudeGeometry(archShape(w, h, hs), { depth, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 1, curveSegments: 10 });
  const m = new THREE.Mesh(geo, toonMat(color));
  m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m;
}
// 황동 고리 손잡이 (아래로 처진 반원 고리 + 양쪽 받침)
function bailPull(r, color, x, y, z, parent) {
  const ring = new THREE.Mesh(new THREE.TorusGeometry(r, r * 0.17, 6, 14, Math.PI), toonMat(color));
  ring.rotation.z = Math.PI; ring.position.set(x, y, z); parent.add(ring);
  for (const s of [-1, 1]) sphere(r * 0.32, color, x + s * r, y, z - 0.005, parent);
}
// 정면 홈 + 판 (홈은 음영색으로 조금 크게 · 판은 그 위로 튀어나옴)
function insetPanel(w, h, x, y, z, groove, panel, parent, gap = 0.035) {
  box(w + gap, h + gap, 0.012, groove, x, y, z, parent);
  box(w, h, 0.025, panel, x, y, z + 0.01, parent);
}

export const STORAGE_MODELS = {
  // ① 다크우드 옷장: 받침 다리 · 아래 가로 서랍 1 · 위 여닫이문 2 (조각 아치 판 · 황동 손잡이) · 꼭대기 몰딩 (높이 2.0)
  darkwood_wardrobe: (g) => {
    const { wood, shade, hi, brass } = DW, zf = 0.36, hw = 0.82; // hw = 몸통 반 너비
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.16, 0.1, 0.16, shade, sx * (hw - 0.07), 0.05, sz * 0.3, g);
    box(hw * 2 + 0.1, 0.1, 0.78, wood, 0, 0.14, 0, g); // 받침
    box(hw * 2, 0.36, 0.72, wood, 0, 0.37, 0, g); // 서랍 칸 몸통
    // 서랍: 홈 + 앞판 + 황동 고리 손잡이 둘
    insetPanel(hw * 2 - 0.24, 0.24, 0, 0.37, zf + 0.008, shade, wood, g, 0.04);
    for (const sx of [-1, 1]) bailPull(0.075, brass, sx * 0.38, 0.4, zf + 0.06, g);
    box(hw * 2 + 0.1, 0.06, 0.8, hi, 0, 0.58, 0, g); // 가운데 몰딩 턱
    box(hw * 2, 1.21, 0.72, wood, 0, 1.215, 0, g); // 위 몸통
    // 여닫이문 둘: 문 사이 그늘 틈 · 문판 · 홈 아치 + 조각 아치 판 · 황동 손잡이
    box(0.05, 1.12, 0.02, shade, 0, 1.215, zf + 0.005, g);
    for (const sx of [-1, 1]) {
      const dx = sx * 0.395;
      box(0.77, 1.12, 0.04, wood, dx, 1.215, zf + 0.015, g);
      archPanel(0.58, 0.96, 0.64, 0.008, shade, dx, 0.74, zf + 0.035, g);
      archPanel(0.5, 0.88, 0.59, 0.022, hi, dx, 0.78, zf + 0.04, g);
      archPanel(0.42, 0.8, 0.54, 0.026, wood, dx, 0.82, zf + 0.046, g);
      box(0.04, 0.1, 0.02, brass, sx * 0.07, 1.26, zf + 0.045, g);
      sphere(0.026, brass, sx * 0.07, 1.19, zf + 0.06, g, 1, 1.9, 1);
    }
    // 옆면 홈 판 (양쪽)
    for (const sx of [-1, 1]) {
      box(0.012, 1.04, 0.56, shade, sx * (hw + 0.002), 1.215, 0, g);
      box(0.02, 0.96, 0.48, wood, sx * (hw + 0.006), 1.215, 0, g);
    }
    // 꼭대기 몰딩: 좁은 그늘 띠 → 밝은 턱 → 넓은 뚜껑
    box(hw * 2 + 0.04, 0.05, 0.75, shade, 0, 1.845, 0, g);
    box(hw * 2 + 0.12, 0.05, 0.8, hi, 0, 1.89, 0, g);
    box(hw * 2 + 0.2, 0.09, 0.86, wood, 0, 1.955, 0, g);
  },

  // ② 다크우드 뷰로 책상: 받침 다리 · 아래 여닫이문 2 · 가운데 서랍 (양옆 받침대 손잡이) · 위 비스듬히 닫힌 앞뚜껑 (높이 1.24)
  darkwood_bureau: (g) => {
    const { wood, shade, hi, brass } = DW, zf = 0.29;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.1, 0.07, 0.1, shade, sx * 0.39, 0.035, sz * 0.24, g);
    box(0.94, 0.08, 0.62, wood, 0, 0.1, 0, g); // 받침
    box(0.88, 0.38, 0.58, wood, 0, 0.33, 0, g); // 아래 몸통
    // 여닫이문 둘: 틈 · 문판 · 홈 판 · 황동 동그란 손잡이
    box(0.04, 0.34, 0.02, shade, 0, 0.33, zf + 0.005, g);
    for (const sx of [-1, 1]) {
      box(0.4, 0.34, 0.035, wood, sx * 0.21, 0.33, zf + 0.012, g);
      insetPanel(0.26, 0.2, sx * 0.21, 0.33, zf + 0.032, shade, hi, g);
      sphere(0.022, brass, sx * 0.045, 0.34, zf + 0.045, g);
    }
    box(0.92, 0.04, 0.62, hi, 0, 0.54, 0, g); // 몰딩 턱
    box(0.88, 0.16, 0.58, wood, 0, 0.64, 0, g); // 서랍 칸
    insetPanel(0.6, 0.1, 0, 0.64, zf + 0.004, shade, wood, g, 0.03);
    bailPull(0.055, brass, 0, 0.655, zf + 0.05, g);
    // 앞뚜껑 받침대 (서랍 양옆 작은 판 + 황동 꼭지)
    for (const sx of [-1, 1]) {
      box(0.085, 0.08, 0.03, hi, sx * 0.375, 0.64, zf + 0.01, g);
      sphere(0.016, brass, sx * 0.375, 0.64, zf + 0.03, g);
    }
    box(0.9, 0.03, 0.6, hi, 0, 0.735, 0, g); // 몰딩 턱
    // 위 비스듬한 몸통: 옆 모양 (앞 낮고 뒤 높은 사다리꼴) 을 가로로 밀어 냄
    const P = [[0.28, 0.75], [0.28, 0.8], [-0.04, 1.2], [-0.28, 1.2], [-0.28, 0.75]];
    const sh = new THREE.Shape(); P.forEach(([z, y], i) => (i ? sh.lineTo(z, y) : sh.moveTo(z, y)));
    const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.84, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 1 });
    geo.rotateY(-Math.PI / 2); geo.translate(0.42, 0, 0);
    const body = new THREE.Mesh(geo, toonMat(wood)); body.castShadow = true; g.add(body);
    box(0.92, 0.045, 0.3, hi, 0, 1.22, -0.14, g); // 꼭대기 판
    // 앞뚜껑: 경사면 위에 얹힌 판 (홈 판 · 황동 열쇠 구멍)
    const lid = new THREE.Group(), a = Math.atan2(0.32, 0.4);
    lid.position.set(0, 1.0 + Math.sin(a) * 0.02, 0.12 + Math.cos(a) * 0.02); // 경사면 가운데에서 바깥(법선)으로 조금
    lid.rotation.x = -a; g.add(lid);
    box(0.8, 0.5, 0.035, wood, 0, 0, 0, lid);
    insetPanel(0.62, 0.32, 0, -0.02, 0.018, shade, hi, lid, 0.04);
    box(0.05, 0.05, 0.015, brass, 0, 0.2, 0.025, lid);
    sphere(0.014, shade, 0, 0.2, 0.033, lid);
  },

  // ⑪ 원목 철제 서랍장: 검정 쇠 틀 (다리 4 · 위아래 · 옆 가운데 가로대) · 원목 서랍 2 · 검정 막대 손잡이 · 두꺼운 원목 상판 (높이 0.8)
  wood_iron_drawers: (g) => {
    const { wood, shade, iron } = WI, zf = 0.285;
    box(0.7, 0.6, 0.54, shade, 0, 0.42, 0, g); // 몸통 (서랍 사이 그늘)
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.05, 0.74, 0.05, iron, sx * 0.375, 0.37, sz * zf, g);
    for (const y of [0.1, 0.72]) {
      for (const sz of [-1, 1]) box(0.7, 0.04, 0.04, iron, 0, y, sz * zf, g);
      for (const sx of [-1, 1]) box(0.04, 0.04, 0.52, iron, sx * 0.375, y, 0, g);
    }
    for (const sx of [-1, 1]) box(0.04, 0.035, 0.52, iron, sx * 0.375, 0.42, 0, g); // 옆 가운데 가로대
    for (const y of [0.275, 0.565]) {
      box(0.68, 0.265, 0.035, wood, 0, y, zf, g); // 서랍 앞판
      cylinder(0.016, 0.016, 0.24, iron, 0, y, zf + 0.055, g, 8).rotation.z = Math.PI / 2;
      for (const sx of [-1, 1]) box(0.024, 0.024, 0.045, iron, sx * 0.11, y, zf + 0.035, g);
      for (const sx of [-1, 1]) box(0.02, 0.26, 0.5, wood, sx * 0.355, y, 0, g); // 옆 원목 판
    }
    box(0.86, 0.06, 0.68, wood, 0, 0.77, 0, g); // 상판
  },

  // ⑦ 원목 철제 왜건: 원목 상판 · 검정 쇠 틀 · 바퀴 4 · 오른쪽 밀대 · 아래 원목 쟁반 (책 3권 · 회색 상자) (높이 0.8)
  wood_iron_wagon: (g) => {
    const { wood, shade, iron, wheel, navy, green, gray } = WI, lx = 0.33, lz = 0.24;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const x = sx * lx, z = sz * lz;
      cylinder(0.05, 0.05, 0.04, wheel, x, 0.05, z, g, 14).rotation.z = Math.PI / 2; // 바퀴
      box(0.05, 0.06, 0.03, iron, x, 0.1, z, g); // 바퀴 받침
      box(0.04, 0.64, 0.04, iron, x, 0.43, z, g); // 다리
    }
    // 위 · 아래 가로대
    for (const y of [0.2, 0.725]) {
      for (const sz of [-1, 1]) box(lx * 2, 0.035, 0.03, iron, 0, y, sz * lz, g);
      for (const sx of [-1, 1]) box(0.03, 0.035, lz * 2, iron, sx * lx, y, 0, g);
    }
    box(0.78, 0.05, 0.6, wood, 0, 0.775, 0, g); // 상판
    // 아래 원목 쟁반 (바닥 + 낮은 테두리)
    box(0.64, 0.03, 0.46, shade, 0, 0.23, 0, g);
    for (const sz of [-1, 1]) box(0.64, 0.09, 0.025, wood, 0, 0.27, sz * 0.225, g);
    for (const sx of [-1, 1]) box(0.025, 0.09, 0.46, wood, sx * 0.31, 0.27, 0, g);
    // 오른쪽 밀대 (팔 둘 + 가로 막대)
    for (const sz of [-1, 1]) box(0.1, 0.03, 0.03, iron, lx + 0.06, 0.6, sz * 0.15, g);
    cylinder(0.018, 0.018, 0.34, iron, lx + 0.11, 0.6, 0, g, 8).rotation.x = Math.PI / 2;
    // 책 셋 (둘은 세우고 하나는 기댐) · 책장 끝 흰 종이
    const y0 = 0.245;
    [[navy, -0.25, 0.3], [green, -0.18, 0.28]].forEach(([c, x, h]) => {
      box(0.06, h, 0.22, c, x, y0 + h / 2, -0.01, g);
      box(0.045, 0.012, 0.2, '#f1ead8', x, y0 + h + 0.003, -0.02, g);
    });
    const lean = box(0.055, 0.27, 0.21, navy, -0.09, y0 + 0.125, -0.01, g); lean.rotation.z = -0.38;
    // 회색 상자 (뚜껑 살짝 밝게)
    box(0.26, 0.16, 0.32, gray, 0.12, y0 + 0.08, 0, g);
    box(0.275, 0.04, 0.335, '#a2a6ad', 0.12, y0 + 0.16, 0, g);
  },
};

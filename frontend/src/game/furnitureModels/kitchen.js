// 논현 가구 모형 [주방]: 벽걸이 주방 레일 · 식기 건조대 · 칼 블록 · 양념 회전대 · 에스프레소 머신 · 양문형 냉장고 · 가스 오븐레인지 · 전자레인지 · 주방 저울
//  좌표: 바닥 가운데 원점 · 정면 +z (kit.js) · 조리대 가전 6종은 작은 원목 받침 위 (탁자 위 놓기 기능이 없어 바닥에 홀로 놓임)
import { THREE, box, sphere, cylinder, toonMat, glass } from './kit.js';

const V = (x, y) => new THREE.Vector2(x, y);
// 앞(+z)을 보는 원통 (손잡이 · 다이얼 · 팬)
const front = (m) => { m.rotation.x = Math.PI / 2; return m; };
// 돌림 몸체 (윤곽 [[반지름, 높이]] 를 y 축으로 돌림)
const lathe = (pts, mat, parent, seg = 32) => { const m = new THREE.Mesh(new THREE.LatheGeometry(pts.map(([r, y]) => V(r, y)), seg), mat); parent.add(m); return m; };
// 고리 (반지름 R · 굵기 t) — 기본은 앞을 봄 (세운 고리) · flat 이면 바닥에 눕힘
const ring = (R, t, color, x, y, z, parent, flat = false, arc = Math.PI * 2) => {
  const m = new THREE.Mesh(new THREE.TorusGeometry(R, t, 8, 28, arc), toonMat(color));
  m.position.set(x, y, z); if (flat) m.rotation.x = Math.PI / 2; parent.add(m); return m;
};
// 두 점을 잇는 가는 막대 (철망 살)
const UP = new THREE.Vector3(0, 1, 0);
const rod = (a, b, r, color, parent) => {
  const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A);
  const m = cylinder(r, r, d.length(), color, A.x + d.x / 2, A.y + d.y / 2, A.z + d.z / 2, parent, 6);
  m.quaternion.setFromUnitVectors(UP, d.normalize()); return m;
};
// 옆 모양 ([[z, y]]) 을 가로(x)로 밀어 낸 판 (너비 w · 가운데 x = 0)
const sideExtrude = (pts, w, color, parent, bevel = 0.008) => {
  const sh = new THREE.Shape(); pts.forEach(([z, y], i) => (i ? sh.lineTo(z, y) : sh.moveTo(z, y)));
  const geo = new THREE.ExtrudeGeometry(sh, { depth: w, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1 });
  geo.rotateY(-Math.PI / 2); geo.translate(w / 2, 0, 0);
  const m = new THREE.Mesh(geo, toonMat(color)); m.castShadow = true; parent.add(m); return m;
};

// 조리대 가전 공통 받침: 밝은 원목 윗판 · 다리 4 · 아래 선반 (6종 같은 모양) → 윗면 높이 h
const ST = { wood: '#e0c592', shade: '#c4a46c' };
function stand(g, h = 0.34, w = 0.62, d = 0.48) {
  box(w, 0.045, d, ST.wood, 0, h - 0.0225, 0, g);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.05, h - 0.04, 0.05, ST.shade, sx * (w / 2 - 0.05), (h - 0.04) / 2, sz * (d / 2 - 0.05), g);
  box(w - 0.08, 0.028, d - 0.08, ST.wood, 0, 0.09, 0, g);
  return h;
}

// 전자레인지 몸 (발 넷 · 몸 · 유리문 · 조작부): y0 위에 놓음 · 높이 0.292 · 너비 0.5 (핑크 전자레인지도 씀)
export function microwaveBody(g, y0, { body = '#f6f6f4', door = '#2a2a2e', win = '#3e3e46', ctrl = '#8a8e96', foot = ctrl, button = '#e6e8ea', dial = button, screen = '#2a3a34' } = {}) {
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.04, 0.012, 0.04, foot, sx * 0.2, y0 + 0.006, sz * 0.13, g);
  const cy = y0 + 0.152;
  box(0.5, 0.28, 0.36, body, 0, cy, 0, g);
  box(0.36, 0.24, 0.02, door, -0.065, cy, 0.185, g);
  box(0.28, 0.17, 0.006, win, -0.075, cy, 0.197, g);
  const sh = box(0.018, 0.2, 0.004, glass('#ffffff', 0.28), -0.13, cy, 0.201, g); sh.rotation.z = -0.5;
  box(0.11, 0.24, 0.02, ctrl, 0.185, cy, 0.185, g);
  box(0.08, 0.035, 0.006, screen, 0.185, cy + 0.08, 0.197, g);
  for (const dy of [0.025, -0.01]) for (const dx of [-0.022, 0.022]) box(0.034, 0.022, 0.008, button, 0.185 + dx, cy + dy, 0.197, g);
  front(cylinder(0.028, 0.03, 0.02, dial, 0.185, cy - 0.072, 0.2, g, 18));
  box(0.005, 0.022, 0.006, door, 0.185, cy - 0.062, 0.212, g);
}

export const KITCHEN_MODELS = {
  // ⑭ 벽걸이 주방 레일: 벽에 붙는 원목 선반 (뒤 띠 · 까치발 둘) · 위 양념병 셋 · 아래 은색 봉에 S 고리 → 냄비 · 프라이팬 · 뒤집개 (선반 1.64 · 봉 1.5 · 맨 아래 1.06)
  kitchen_wall_rail: (g) => {
    const wood = '#8a6a48', red = '#c0503a', amber = '#e8a040', pan = '#2a2a2e', tool = '#b8bcc2', dk = '#6e5236', zb = -0.5;
    box(0.86, 0.12, 0.025, dk, 0, 1.565, zb + 0.0125, g); // 벽에 붙는 뒤 띠
    box(0.9, 0.045, 0.17, wood, 0, 1.62, zb + 0.085, g); // 선반
    for (const sx of [-1, 1]) sideExtrude([[0, 1.6], [0, 1.47], [0.03, 1.47], [0.13, 1.6]], 0.035, dk, g).position.set(sx * 0.36, 0, zb + 0.025);
    // 양념병 셋: 안 내용물 먼저 · 유리 · 뚜껑 (색 엇갈림)
    [[-0.3, red, amber], [-0.17, amber, red], [-0.04, red, amber]].forEach(([x, c, lid], i) => {
      const y = 1.6425, h = 0.09 - i * 0.008;
      cylinder(0.034, 0.034, h * 0.75, c, x, y + h * 0.4, -0.41, g, 14);
      cylinder(0.04, 0.04, h, glass('#eef4f2', 0.35), x, y + h / 2, -0.41, g, 16);
      cylinder(0.043, 0.043, 0.028, lid, x, y + h + 0.014, -0.41, g, 16);
      box(0.05, 0.03, 0.004, '#f6f0e2', x, y + h * 0.45, -0.368, g); // 상표 띠
    });
    // 봉: 양 끝 받침 + 가로 봉
    for (const sx of [-1, 1]) box(0.025, 0.025, 0.07, tool, sx * 0.4, 1.5, zb + 0.035, g);
    cylinder(0.012, 0.012, 0.82, tool, 0, 1.5, -0.44, g, 10).rotation.z = Math.PI / 2;
    for (const x of [-0.22, 0.08, 0.33]) ring(0.018, 0.0045, tool, x, 1.483, -0.44, g);
    // 냄비 (손잡이로 걸림 · 바닥이 앞을 봄)
    box(0.03, 0.16, 0.02, tool, -0.22, 1.39, -0.44, g);
    front(cylinder(0.1, 0.1, 0.09, tool, -0.22, 1.24, -0.44, g, 24));
    front(cylinder(0.08, 0.08, 0.006, '#a2a7ae', -0.22, 1.24, -0.394, g, 24));
    ring(0.1, 0.008, '#d6d9de', -0.22, 1.24, -0.396, g);
    // 프라이팬 (긴 손잡이 · 안쪽이 앞을 봄)
    box(0.034, 0.2, 0.024, pan, 0.08, 1.38, -0.45, g);
    sphere(0.02, tool, 0.08, 1.285, -0.44, g, 1, 1, 0.6);
    front(cylinder(0.12, 0.1, 0.035, pan, 0.08, 1.18, -0.45, g, 28));
    front(cylinder(0.098, 0.098, 0.004, '#3c3c42', 0.08, 1.18, -0.431, g, 28));
    // 뒤집개 (자루 · 구멍 난 머리)
    box(0.022, 0.17, 0.015, tool, 0.33, 1.39, -0.44, g);
    box(0.08, 0.1, 0.012, tool, 0.33, 1.255, -0.44, g);
    for (const dx of [-0.018, 0.018]) box(0.01, 0.06, 0.004, '#8a8e96', 0.33 + dx, 1.255, -0.433, g);
  },

  // ⑮ 식기 건조대: 받침 위 은색 물받이 · 철망 바구니 (테 · 세로 살) · 세워 꽂은 흰 접시 다섯 · 엎어 둔 컵 둘 (높이 0.6)
  dish_rack: (g) => {
    const wire = '#c8ccd2', plate = '#f6f6f4', cup = '#dce4ea', y0 = stand(g);
    box(0.52, 0.022, 0.36, wire, 0, y0 + 0.011, 0, g); // 물받이
    const W = 0.24, D = 0.155, yb = y0 + 0.04, yt = yb + 0.13, r = 0.006;
    for (const sz of [-1, 1]) for (const sx of [-1, 1]) cylinder(0.012, 0.012, 0.02, wire, sx * (W - 0.02), y0 + 0.03, sz * (D - 0.02), g, 8); // 발
    // 접시 (철망보다 먼저 · 세워 꽂고 앞쪽으로 조금 돌려 얼굴이 보이게)
    for (let i = 0; i < 5; i++) {
      const x = -0.17 + i * 0.05;
      cylinder(0.11, 0.11, 0.014, plate, x, yb + 0.105, -0.01, g, 24).rotation.set(0, -0.6, Math.PI / 2 - 0.12);
      cylinder(0.07, 0.07, 0.016, '#e9ebea', x, yb + 0.105, -0.01, g, 20).rotation.set(0, -0.6, Math.PI / 2 - 0.12);
    }
    // 컵 둘 (엎어 둠 · 손잡이)
    for (const [z, x] of [[-0.06, 0.15], [0.07, 0.15]]) {
      cylinder(0.04, 0.047, 0.09, cup, x, yb + 0.05, z, g, 18);
      cylinder(0.035, 0.035, 0.004, '#c4ced6', x, yb + 0.096, z, g, 16);
      ring(0.025, 0.007, cup, x + 0.05, yb + 0.05, z, g).rotation.y = Math.PI / 2;
    }
    // 철망 바구니: 아래 · 위 테 · 바닥 살 · 세로 살 (앞뒤 9 · 옆 4) · 접시 받침 살
    for (const y of [yb, yt]) {
      for (const sz of [-1, 1]) rod([-W, y, sz * D], [W, y, sz * D], r * 1.4, wire, g);
      for (const sx of [-1, 1]) rod([sx * W, y, -D], [sx * W, y, D], r * 1.4, wire, g);
    }
    for (let i = 1; i < 5; i++) rod([-W, yb, -D + (i * 2 * D) / 5], [W, yb, -D + (i * 2 * D) / 5], r, wire, g);
    for (let i = 0; i <= 8; i++) for (const sz of [-1, 1]) { const x = -W + (i * 2 * W) / 8; rod([x, yb, sz * D], [x, yt, sz * D], r, wire, g); }
    for (let i = 1; i < 4; i++) for (const sx of [-1, 1]) { const z = -D + (i * 2 * D) / 4; rod([sx * W, yb, z], [sx * W, yt, z], r, wire, g); }
    for (let i = 0; i < 6; i++) rod([-0.195 + i * 0.05, yb, -0.1], [-0.195 + i * 0.05, yb + 0.07, -0.1], r, wire, g);
  },

  // ⑯ 칼 블록: 받침 위 뒤로 기운 원목 블록 (윗면 음영 덮개) · 검은 손잡이 칼 셋 (은색 덧쇠 · 리벳) (블록 윗면 0.6 · 칼 끝 0.76)
  knife_block: (g) => {
    const wood = '#c9a26a', shade = '#a8834e', handle = '#2a2a2e', metal = '#b8bcc2', y0 = stand(g, 0.28); // 칼 손잡이가 높아 받침을 조금 낮춤
    const a = 0.32, L = [-Math.sin(a), Math.cos(a)], N = [Math.cos(a), Math.sin(a)];
    const C = [-0.1 + 0.27 * L[0], 0.27 * L[1]], D2 = [C[0] + 0.19 * N[0], C[1] + 0.19 * N[1]];
    const blk = new THREE.Group(); blk.position.set(0, y0, 0.02); blk.rotation.y = 0.55; g.add(blk); // 비스듬히 돌려 기운 옆 모양이 보이게
    box(0.25, 0.018, 0.24, shade, 0, 0.009, 0.01, blk); // 바닥 받침 판
    sideExtrude([[0.12, 0.018], [-0.1, 0.018], C, D2], 0.21, wood, blk, 0.012);
    // 윗면 덮개 · 칼 꽂는 홈
    const top = new THREE.Group(); top.position.set(0, C[1] + 0.095 * N[1] + 0.006, C[0] + 0.095 * N[0]); top.rotation.x = -a; blk.add(top);
    box(0.215, 0.016, 0.19, shade, 0, 0, 0, top);
    // 옆면 음영 띠 (블록 몸 결)
    for (const sx of [-1, 1]) box(0.006, 0.16, 0.012, shade, sx * 0.11, 0.13, 0.02, blk).rotation.x = -a;
    [[-0.06, 0.06, 0.13, 0.1], [0, 0.125, 0.15, 0], [0.06, 0.085, 0.12, -0.1]].forEach(([x, t, len, fan]) => {
      const k = new THREE.Group(); k.position.set(x, C[1] + t * N[1] + 0.012, C[0] + t * N[0]); k.rotation.set(-a, 0, fan); blk.add(k);
      box(0.05, 0.006, 0.012, '#5a4630', 0, -0.006, 0, k); // 홈
      cylinder(0.022, 0.024, 0.022, metal, 0, 0.011, 0, k, 14).scale.z = 0.75;
      const h = cylinder(0.021, 0.025, len, handle, 0, 0.022 + len / 2, 0, k, 14); h.scale.z = 0.75;
      sphere(0.021, handle, 0, 0.022 + len, 0, k, 1, 0.6, 0.75);
      for (const dy of [0.3, 0.7]) sphere(0.006, metal, 0, 0.022 + len * dy, 0.018, k);
    });
  },

  // ⑰ 양념 회전대: 받침 위 은색 회전 쟁반 (돌림축 · 가운데 기둥 + 고리 손잡이) · 흰 양념통 여섯 · 검은 병 · 갈색 병 (높이 0.71)
  spice_carousel: (g) => {
    const tray = '#c8ccd2', shaker = '#f6f6f4', black = '#2a2a2e', brown = '#8a5a3a', y0 = stand(g);
    cylinder(0.08, 0.1, 0.022, '#a9aeb6', 0, y0 + 0.011, 0, g, 24);
    const ty = y0 + 0.022;
    lathe([[0, 0], [0.2, 0], [0.215, 0.01], [0.218, 0.038], [0.205, 0.04], [0.198, 0.016], [0, 0.016]].map(([r, y]) => [r, ty + y]), toonMat({ color: tray, side: THREE.DoubleSide }), g, 40);
    const fy = ty + 0.016;
    cylinder(0.012, 0.012, 0.25, tray, 0, fy + 0.125, 0, g, 10);
    sphere(0.022, tray, 0, fy + 0.25, 0, g);
    ring(0.035, 0.008, tray, 0, fy + 0.285, 0, g);
    // 병 (몸 · 어깨 · 목 · 마개 · 상표)
    const bottle = (x, z, c, h, r, cap) => {
      cylinder(r, r, h, c, x, fy + h / 2, z, g, 16);
      sphere(r, c, x, fy + h, z, g, 1, 0.55, 1);
      cylinder(r * 0.4, r * 0.45, 0.05, c, x, fy + h + 0.035, z, g, 10);
      cylinder(r * 0.45, r * 0.45, 0.022, cap, x, fy + h + 0.07, z, g, 10);
      cylinder(r + 0.003, r + 0.003, h * 0.4, '#f1e8d4', x, fy + h * 0.45, z, g, 16);
    };
    // 양념통 (흰 몸 · 은색 구멍 뚜껑)
    const shake = (x, z, h) => {
      cylinder(0.032, 0.032, h, shaker, x, fy + h / 2, z, g, 16);
      cylinder(0.034, 0.034, 0.024, tray, x, fy + h + 0.012, z, g, 16);
      sphere(0.034, tray, x, fy + h + 0.024, z, g, 1, 0.35, 1);
    };
    const R = 0.145, list = [];
    for (let i = 0; i < 8; i++) { const t = (i / 8) * Math.PI * 2 + Math.PI / 8; list.push([Math.cos(t) * R, Math.sin(t) * R, i]); }
    for (const [x, z, i] of list) {
      if (i === 5) bottle(x, z, black, 0.15, 0.038, '#c8ccd2');
      else if (i === 6) bottle(x, z, brown, 0.12, 0.034, '#2a2a2e');
      else shake(x, z, 0.08 + (i % 3) * 0.012);
    }
  },

  // ⑱ 에스프레소 머신: 받침 위 크림색 몸 (뒤 기둥 · 앞으로 내민 머리) · 은색 그룹헤드 + 검은 포터필터 손잡이 · 물받이 위 작은 컵 · 압력계 둘 · 스팀봉 · 위 원두 통 (높이 0.69)
  espresso_machine: (g) => {
    const body = '#edebe6', metal = '#b8bcc2', black = '#2a2a2e', cupC = '#f6f6f4', y0 = stand(g, 0.3);
    const Y = (v) => y0 + v;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) cylinder(0.018, 0.02, 0.012, black, sx * 0.15, Y(0.006), sz * 0.11, g, 10);
    box(0.38, 0.048, 0.3, body, 0, Y(0.036), 0, g); // 바닥 몸
    box(0.38, 0.125, 0.15, body, 0, Y(0.12), -0.075, g); // 뒤 기둥
    box(0.38, 0.11, 0.3, body, 0, Y(0.235), 0, g); // 위 머리
    box(0.388, 0.012, 0.308, '#d9d6cf', 0, Y(0.18), 0, g); // 머리 아래 띠
    // 물받이 (은색) · 검은 거름망
    box(0.27, 0.022, 0.135, metal, 0, Y(0.071), 0.075, g);
    box(0.25, 0.006, 0.115, black, 0, Y(0.083), 0.075, g);
    // 그룹헤드 · 포터필터 · 손잡이 (오른쪽 앞으로 비스듬히)
    cylinder(0.05, 0.05, 0.03, metal, 0, Y(0.165), 0.085, g, 20);
    cylinder(0.052, 0.046, 0.026, metal, 0, Y(0.137), 0.085, g, 20);
    box(0.03, 0.024, 0.13, black, 0.087, Y(0.137), 0.14, g).rotation.y = 0.92;
    // 컵 (몸 · 커피 · 손잡이)
    cylinder(0.034, 0.028, 0.048, cupC, 0, Y(0.11), 0.085, g, 16);
    cylinder(0.03, 0.03, 0.004, '#5a3a26', 0, Y(0.132), 0.085, g, 14);
    ring(0.017, 0.006, cupC, -0.04, Y(0.112), 0.085, g).rotation.y = Math.PI / 2;
    // 앞 은색 판 · 압력계 둘 (흰 눈금 · 검은 바늘) · 단추
    box(0.33, 0.07, 0.008, metal, 0, Y(0.238), 0.152, g);
    for (const sx of [-1, 1]) {
      front(cylinder(0.026, 0.026, 0.012, black, sx * 0.11, Y(0.238), 0.158, g, 18));
      front(cylinder(0.02, 0.02, 0.006, cupC, sx * 0.11, Y(0.238), 0.163, g, 18));
      box(0.003, 0.016, 0.003, black, sx * 0.11 + 0.004, Y(0.243), 0.167, g).rotation.z = -0.6;
    }
    for (const dx of [-0.025, 0.025]) box(0.03, 0.016, 0.01, black, dx, Y(0.238), 0.158, g);
    // 스팀봉 (오른쪽) · 위 검은 꼭지
    cylinder(0.022, 0.02, 0.025, black, 0.165, Y(0.302), 0.1, g, 12);
    cylinder(0.008, 0.008, 0.11, metal, 0.205, Y(0.13), 0.11, g, 8).rotation.z = 0.15;
    cylinder(0.012, 0.012, 0.03, metal, 0.192, Y(0.19), 0.11, g, 8);
    // 윗면 컵 데우는 판 · 원두 통 (은색 목 · 유리 안 원두 · 검은 뚜껑)
    box(0.34, 0.01, 0.26, metal, 0, Y(0.295), 0, g);
    cylinder(0.05, 0.055, 0.014, metal, 0.04, Y(0.307), -0.06, g, 20);
    cylinder(0.06, 0.04, 0.04, '#5a3a26', 0.04, Y(0.334), -0.06, g, 18);
    cylinder(0.072, 0.046, 0.055, glass('#e8eef0', 0.35), 0.04, Y(0.3415), -0.06, g, 20);
    cylinder(0.078, 0.075, 0.018, black, 0.04, Y(0.378), -0.06, g, 20);
    sphere(0.014, black, 0.04, Y(0.39), -0.06, g);
  },

  // ⑲ 양문형 냉장고: 흰 몸 · 걸레받이 · 왼 · 오른 문 (가운데 틈) · 은색 세로 손잡이 둘 · 왼 문 디스펜서 (화면 · 물 나오는 곳 · 레버 · 받침) · 오른 문 작은 로고 (높이 1.84)
  side_by_side_fridge: (g) => {
    const body = '#eef0f2', shade = '#d2d6da', handle = '#b8bcc2', disp = '#3a3e48';
    box(1.42, 0.06, 0.64, shade, 0, 0.03, -0.08, g);
    box(1.5, 1.78, 0.68, body, 0, 0.95, -0.1, g); // 몸 (뒤 -0.44 · 앞 0.24)
    box(0.03, 1.72, 0.02, shade, 0, 0.95, 0.245, g); // 문 사이 틈
    for (const sx of [-1, 1]) box(0.735, 1.74, 0.05, body, sx * 0.3825, 0.95, 0.265, g);
    box(1.5, 0.012, 0.69, shade, 0, 1.84, -0.1, g); // 윗면 테
    // 손잡이: 받침 둘 + 세로 막대
    for (const sx of [-1, 1]) {
      for (const y of [0.62, 1.5]) box(0.035, 0.04, 0.05, handle, sx * 0.08, y, 0.31, g);
      box(0.045, 0.98, 0.045, handle, sx * 0.08, 1.06, 0.355, g);
    }
    // 디스펜서 (왼 문): 테 · 오목한 칸 · 화면 · 레버 · 물 나오는 곳 · 받침 거름망
    const dx = -0.42;
    box(0.32, 0.46, 0.016, disp, dx, 1.13, 0.296, g);
    box(0.26, 0.26, 0.012, '#262930', dx, 1.06, 0.304, g);
    box(0.26, 0.07, 0.01, '#5a606c', dx, 1.29, 0.306, g);
    for (let i = 0; i < 4; i++) box(0.03, 0.014, 0.006, i === 1 ? '#8fd0e8' : '#a8adb6', dx - 0.08 + i * 0.053, 1.29, 0.312, g);
    box(0.08, 0.13, 0.02, '#4a4e58', dx, 1.1, 0.312, g);
    cylinder(0.014, 0.012, 0.03, handle, dx, 1.17, 0.31, g, 10);
    box(0.24, 0.025, 0.05, handle, dx, 0.94, 0.31, g);
    box(0.12, 0.018, 0.006, handle, 0.4, 1.72, 0.293, g); // 로고
  },

  // ⑳ 가스 오븐레인지: 크림색 몸 · 걸레받이 · 윗면 검은 화구 넷 (받침 · 버너 · 뚜껑 · 십자 삼발이) · 뒤 가림판 · 앞 조작부 둥근 꼭지 다섯 · 유리 오븐 문 + 은색 가로 손잡이 · 아래 서랍 (윗면 0.7 · 가림판 0.83)
  gas_oven_range: (g) => {
    const body = '#f4f2ec', burner = '#2a2a2e', door = '#3a3e48', handle = '#b8bcc2', shade = '#dcd8cc', panel = '#e6e3da';
    box(0.7, 0.06, 0.56, shade, 0, 0.03, -0.04, g);
    box(0.76, 0.6, 0.62, body, 0, 0.36, -0.03, g); // 몸 (앞 0.28)
    box(0.78, 0.04, 0.64, body, 0, 0.68, -0.03, g); // 윗판 (0.70)
    box(0.78, 0.12, 0.04, body, 0, 0.76, -0.33, g); // 뒤 가림판
    box(0.78, 0.014, 0.05, handle, 0, 0.823, -0.33, g);
    // 화구 넷
    for (const x of [-0.18, 0.18]) for (const z of [-0.15, 0.12]) {
      cylinder(0.11, 0.11, 0.012, burner, x, 0.706, z, g, 24);
      cylinder(0.05, 0.056, 0.024, '#4a4a50', x, 0.72, z, g, 18);
      cylinder(0.036, 0.036, 0.012, burner, x, 0.737, z, g, 16);
      for (const r of [0, Math.PI / 2]) box(0.22, 0.014, 0.016, burner, x, 0.742, z, g).rotation.y = r + Math.PI / 4;
    }
    // 앞 조작부 · 꼭지 다섯 (흰 표시 줄)
    box(0.74, 0.1, 0.02, panel, 0, 0.6, 0.29, g);
    for (let i = 0; i < 5; i++) {
      const x = -0.28 + i * 0.14;
      front(cylinder(0.03, 0.033, 0.03, burner, x, 0.6, 0.31, g, 18));
      box(0.006, 0.026, 0.008, handle, x, 0.612, 0.328, g);
    }
    // 오븐 문: 판 · 유리창 (반사 줄) · 손잡이
    box(0.72, 0.4, 0.03, body, 0, 0.32, 0.295, g);
    box(0.54, 0.22, 0.012, door, 0, 0.3, 0.314, g);
    box(0.5, 0.03, 0.004, '#5a6070', 0, 0.39, 0.321, g);
    for (const sx of [-1, 1]) box(0.03, 0.03, 0.05, handle, sx * 0.27, 0.47, 0.33, g);
    cylinder(0.018, 0.018, 0.62, handle, 0, 0.47, 0.36, g, 10).rotation.z = Math.PI / 2;
    box(0.72, 0.05, 0.02, panel, 0, 0.09, 0.29, g); // 아래 서랍
  },

  // ㉑ 전자레인지: 받침 위 흰 몸 · 왼쪽 검은 유리문 (안 창 · 반사 줄) · 오른쪽 회색 조작부 (화면 · 단추 · 다이얼) (높이 0.63)
  microwave: (g) => microwaveBody(g, stand(g)),

  // ㉒ 주방 저울: 받침 위 연노랑 몸 (받침 판 · 어깨) · 앞 둥근 흰 눈금판 (테 · 눈금 · 빨간 바늘 · 유리) · 위 목 + 검은 접시 (높이 0.68)
  kitchen_scale: (g) => {
    const base = '#e8e0a8', dial = '#ffffff', needle = '#c0503a', dish = '#2a2a2e', y0 = stand(g);
    box(0.28, 0.035, 0.22, '#d6cd90', 0, y0 + 0.0175, 0, g);
    box(0.24, 0.18, 0.18, base, 0, y0 + 0.125, 0, g);
    box(0.2, 0.025, 0.15, base, 0, y0 + 0.225, 0, g);
    // 눈금판: 흰 판 → 눈금 → 바늘 → 유리 → 테
    const cy = y0 + 0.125, z = 0.092;
    front(cylinder(0.075, 0.075, 0.01, dial, 0, cy, z, g, 28));
    for (let i = 0; i <= 8; i++) { const t = -2.2 + (i / 8) * 4.4; box(0.004, i % 4 ? 0.01 : 0.016, 0.003, '#4a4a50', Math.sin(t) * 0.058, cy + Math.cos(t) * 0.058, z + 0.007, g).rotation.z = -t; }
    box(0.006, 0.055, 0.003, needle, 0.012, cy + 0.024, z + 0.009, g).rotation.z = -0.5;
    sphere(0.009, needle, 0, cy, z + 0.01, g, 1, 1, 0.5);
    front(cylinder(0.075, 0.075, 0.004, glass('#ffffff', 0.25), 0, cy, z + 0.013, g, 28));
    ring(0.08, 0.012, base, 0, cy, z + 0.006, g);
    // 목 · 접시
    cylinder(0.03, 0.04, 0.03, base, 0, y0 + 0.252, 0, g, 16);
    cylinder(0.05, 0.05, 0.01, dish, 0, y0 + 0.271, 0, g, 18);
    lathe([[0, 0], [0.06, 0], [0.12, 0.028], [0.155, 0.058], [0.15, 0.064], [0.115, 0.036], [0.055, 0.012], [0, 0.012]].map(([r, y]) => [r, y0 + 0.276 + y]), toonMat({ color: dish, side: THREE.DoubleSide }), g, 36);
  },
};

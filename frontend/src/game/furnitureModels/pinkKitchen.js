// 논현 가구 모형 [다이닝 · 분홍 주방]: 핑크 패널 다이닝 테이블 · 핑크 키친 아일랜드 · 화이트 핑크 주방 수납장 · 핑크 가스레인지 · 화이트 레인지 후드 · 핑크 키친 왜건 · 화이트 식기 선반 · 핑크 셸 체어 · 원목 책 벽선반
//  좌표: 바닥 가운데 원점 · 정면 +z (kit.js) · 올려놓는 윗면은 shared/items.json surface 높이에 딱 맞춤 (탁자 0.62 · 조리대 0.72 · 선반 1.1)
//  분홍 주방 시리즈 (⑮⑲⑳㉑㉖) 는 같은 분홍 세로 홈 판 (groovePanel) · 흰 상판 · 금빛 손잡이로 맞춤
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { THREE, box, sphere, cylinder, toonMat, glass, glowMat, halo } from './kit.js';
import { book } from './curios.js';

// 시리즈 공통 색 (item.colors 가 없을 때)
const PK = { white: '#fbf6f2', panel: '#f2b8bc', groove: '#d9989c', gold: '#d9b25a' };
const UP = new THREE.Vector3(0, 1, 0);
// 색 밝기 조절 (#rrggbb, -255..255)
const hex = (h, d) => { const n = parseInt(h.slice(1), 16), c = (v) => Math.max(0, Math.min(255, v + d)); return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => c(v).toString(16).padStart(2, '0')).join('')}`; };
const dbl = (c) => toonMat({ color: c, side: THREE.DoubleSide });
// 앞(+z)을 보는 원통 (꼭지 · 바퀴)
const front = (m) => { m.rotation.x = Math.PI / 2; return m; };
// 돌림 몸체 (윤곽 [[반지름, 높이]] 을 y 축으로 돌림 · 바닥 (x, y, z))
const lathe = (pts, color, x, y, z, parent, seg = 28) => {
  const m = new THREE.Mesh(new THREE.LatheGeometry(pts.map(([r, h]) => new THREE.Vector2(r, h)), seg), typeof color === 'string' ? dbl(color) : color);
  m.position.set(x, y, z); parent.add(m); return m;
};
// 고리 (반지름 R · 굵기 t · 앞을 봄) · arc 만큼만
const ring = (R, t, color, x, y, z, parent, arc = Math.PI * 2) => {
  const m = new THREE.Mesh(new THREE.TorusGeometry(R, t, 8, 28, arc), toonMat(color));
  m.position.set(x, y, z); parent.add(m); return m;
};
// 두 점 사이 막대 (다리 · 손잡이 · 버팀대)
function bar(a, b, r, color, parent, seg = 10, r2 = r) {
  const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A);
  const m = cylinder(r2, r, d.length(), color, A.x + d.x / 2, A.y + d.y / 2, A.z + d.z / 2, parent, seg);
  m.quaternion.setFromUnitVectors(UP, d.normalize()); return m;
}
// 가로 판 (윗면 y1 · 바깥 [x0, x1, z0, z1] · 구멍 [x0, x1, z0, z1]) — 개수대 구멍 뚫린 상판 · 쟁반 테 (모서리 살짝 깎음)
function slab(color, [x0, x1, z0, z1], y0, y1, hole, parent, bev = 0.008) {
  const sh = new THREE.Shape(), r = 0.03;
  // 도형 y = -z (눕히면 +z 가 앞)
  const rr = (s, a, b, c, d, rad) => { s.moveTo(a + rad, -d); s.lineTo(b - rad, -d); s.quadraticCurveTo(b, -d, b, -d + rad); s.lineTo(b, -c - rad); s.quadraticCurveTo(b, -c, b - rad, -c); s.lineTo(a + rad, -c); s.quadraticCurveTo(a, -c, a, -c - rad); s.lineTo(a, -d + rad); s.quadraticCurveTo(a, -d, a + rad, -d); };
  rr(sh, x0 + bev, x1 - bev, z0 + bev, z1 - bev, r);
  if (hole) { const p = new THREE.Path(); rr(p, hole[0] - bev, hole[1] + bev, hole[2] - bev, hole[3] + bev, 0.02); sh.holes.push(p); }
  const geo = new THREE.ExtrudeGeometry(sh, { depth: y1 - y0 - bev * 2, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelSegments: 2, curveSegments: 6 });
  geo.rotateX(-Math.PI / 2); geo.translate(0, y0 + bev, 0);
  const m = new THREE.Mesh(geo, toonMat(color)); m.castShadow = m.receiveShadow = true; parent.add(m); return m;
}

// ── 분홍 세로 홈 판 (시리즈 공통): 판 + 세로 홈 줄 (한 덩어리) · 앞(+z)을 봄 → ry 로 돌림
//    가운데 (x, y, z) · 너비 w · 높이 h · 두께 t · 홈 간격 ≈ pitch (양 끝은 홈 없이 판 테)
export function groovePanel(parent, w, h, x, y, z, { panel = PK.panel, groove = PK.groove, t = 0.03, pitch = 0.075, ry = 0, inset = 0.035 } = {}) {
  const p = new THREE.Group(); p.position.set(x, y, z); p.rotation.y = ry; parent.add(p);
  box(w, h, t, panel, 0, 0, 0, p);
  const n = Math.max(1, Math.round(w / pitch) - 1), geos = [];
  for (let i = 1; i <= n; i++) {
    const geo = new THREE.BoxGeometry(0.013, h - inset * 2, 0.006);
    geo.translate(-w / 2 + (i * w) / (n + 1), 0, t / 2); geos.push(geo);
  }
  p.add(new THREE.Mesh(mergeGeometries(geos), toonMat(groove)));
  return p;
}
// 금빛 손잡이: 받침 둘 + 막대 (세로 · 가로) · 앞면 z 에 붙음
function handle(g, x, y, z, len, color, vertical = true) {
  const d = vertical ? [0, len / 2] : [len / 2, 0];
  for (const s of [-1, 1]) box(0.018, 0.018, 0.03, color, x + s * d[0], y + s * d[1], z + 0.015, g);
  box(vertical ? 0.02 : len + 0.03, vertical ? len + 0.03 : 0.02, 0.02, color, x, y, z + 0.035, g);
}
// 조리대 몸 (수납장 · 가스레인지 같은 꼴): 흰 받침 · 흰 몸 (앞 0.34) · 흰 상판 0.68~0.72 (윗면 0.72) — 앞면 문은 따로
function counterBody(g, W) {
  box(1.86, 0.08, 0.72, hex(W, -22), 0, 0.04, -0.06, g);
  box(1.96, 0.6, 0.8, W, 0, 0.38, -0.06, g);
  slab(W, [-0.99, 0.99, -0.49, 0.43], 0.68, 0.72, null, g);
}
// 접시 (윤곽 돌림 · 반지름 r) · 그릇 (깊음)
const plate = (r, color, x, y, z, parent) => lathe([[0, 0], [r * 0.62, 0], [r * 0.9, r * 0.12], [r, r * 0.2], [r * 0.95, r * 0.22], [r * 0.82, r * 0.13], [r * 0.6, r * 0.07], [0, r * 0.07]], color, x, y, z, parent, 26);
const bowl = (r, color, x, y, z, parent) => lathe([[0, 0], [r * 0.5, 0], [r * 0.85, r * 0.3], [r, r * 0.7], [r * 0.92, r * 0.72], [r * 0.78, r * 0.36], [r * 0.45, r * 0.1], [0, r * 0.1]], color, x, y, z, parent, 24);
// 유리 병: 안 내용물 먼저 → 유리 → 뚜껑
function jar(parent, x, y, z, r, h, fill, lid) {
  cylinder(r * 0.86, r * 0.86, h * 0.72, fill, x, y + h * 0.37, z, parent, 16);
  cylinder(r, r, h, glass('#f2f6f4', 0.35), x, y + h / 2, z, parent, 18);
  cylinder(r * 1.06, r * 1.06, h * 0.16, lid, x, y + h + h * 0.06, z, parent, 18);
}
// 찻잔 (받침 · 잔 · 차 · 손잡이)
function cup(parent, x, y, z, color, tea = '#c99a6a') {
  cylinder(0.05, 0.046, 0.01, color, x, y + 0.005, z, parent, 18);
  cylinder(0.034, 0.026, 0.045, color, x, y + 0.033, z, parent, 16);
  cylinder(0.03, 0.03, 0.003, tea, x, y + 0.052, z, parent, 14);
  ring(0.016, 0.005, color, x + 0.036, y + 0.034, z, parent).rotation.y = 0.3;
}

export const PINK_KITCHEN_MODELS = {
  // ⑮ 핑크 패널 다이닝 테이블: 두툼한 흰 상판 (윗면 0.62 · 아래 띠) · 양 끝 판 다리 (흰 몸 + 네 면 분홍 세로 홈 판 · 흰 받침)
  pink_panel_dining_table: (g, item) => {
    const [TOP, PNL, GRV] = item?.colors ?? [PK.white, PK.panel, PK.groove];
    const TS = hex(TOP, -20), o = { panel: PNL, groove: GRV };
    slab(TOP, [-0.99, 0.99, -0.48, 0.48], 0.56, 0.62, null, g, 0.012);
    box(1.8, 0.035, 0.82, TS, 0, 0.545, 0, g); // 상판 아래 띠
    for (const sx of [-1, 1]) {
      const x = sx * 0.7;
      box(0.34, 0.05, 0.84, TS, x, 0.025, 0, g); // 받침
      box(0.3, 0.5, 0.8, TOP, x, 0.3, 0, g); // 흰 몸 (판 둘레 흰 테)
      groovePanel(g, 0.24, 0.42, x, 0.3, 0.405, { ...o, pitch: 0.06 });
      groovePanel(g, 0.24, 0.42, x, 0.3, -0.405, { ...o, pitch: 0.06, ry: Math.PI });
      for (const s of [-1, 1]) groovePanel(g, 0.72, 0.42, x + s * 0.155, 0.3, 0, { ...o, ry: s * Math.PI / 2 });
    }
  },

  // ⑲ 핑크 키친 아일랜드: 흰 몸 (사방 분홍 세로 홈 판 · 흰 받침) · 흰 상판 (윗면 0.72 · 왼쪽에 개수대 구멍) · 움푹한 개수대 · 금빛 수도꼭지
  //  상판 위 고정 소품은 왼쪽 칸에만: 쌓은 접시 · 딸기 접시 (오른쪽 칸은 비워 둠 → 올려놓기)
  pink_kitchen_island: (g, item) => {
    const [TOP, PNL, SINK, TAP, BERRY] = item?.colors ?? [PK.white, PK.panel, '#d8dcde', PK.gold, '#e04a50'];
    const o = { panel: PNL, groove: hex(PNL, -32) };
    box(1.8, 0.08, 0.78, hex(TOP, -22), 0, 0.04, 0, g); // 받침
    box(1.9, 0.48, 0.84, TOP, 0, 0.32, 0, g); // 몸 (개수대 아래는 비움: 0.56 까지)
    groovePanel(g, 1.86, 0.58, 0, 0.37, 0.435, o);
    groovePanel(g, 1.86, 0.58, 0, 0.37, -0.435, { ...o, ry: Math.PI });
    for (const s of [-1, 1]) groovePanel(g, 0.9, 0.58, s * 0.945, 0.37, 0, { ...o, ry: s * Math.PI / 2 });
    // 상판: 개수대 구멍 x -0.8~-0.36 · z -0.2~0.16
    const H = [-0.8, -0.36, -0.2, 0.16];
    slab(TOP, [-0.99, 0.99, -0.49, 0.49], 0.66, 0.72, H, g);
    // 개수대: 바닥 · 네 벽 (윗면 바로 아래) · 배수구
    const cx = (H[0] + H[1]) / 2, cz = (H[2] + H[3]) / 2, sw = H[1] - H[0], sd = H[3] - H[2], SD = hex(SINK, -26);
    box(sw, 0.02, sd, SD, cx, 0.57, cz, g);
    for (const s of [-1, 1]) box(sw, 0.15, 0.012, SINK, cx, 0.645, cz + s * (sd / 2 - 0.006), g);
    for (const s of [-1, 1]) box(0.012, 0.15, sd, SINK, cx + s * (sw / 2 - 0.006), 0.645, cz, g);
    cylinder(0.025, 0.025, 0.006, '#9aa0a6', cx, 0.582, cz, g, 14);
    // 수도꼭지 (개수대 뒤): 받침 · 세운 관 · 구부린 목 · 내린 꼭지 · 양 옆 핸들
    const tx = cx, tz = -0.29;
    cylinder(0.032, 0.036, 0.025, TAP, tx, 0.7325, tz, g, 16);
    cylinder(0.016, 0.016, 0.2, TAP, tx, 0.82, tz, g, 12);
    ring(0.07, 0.016, TAP, tx, 0.92, tz + 0.07, g, Math.PI).rotation.y = Math.PI / 2;
    cylinder(0.016, 0.019, 0.05, TAP, tx, 0.895, tz + 0.14, g, 12);
    for (const s of [-1, 1]) {
      cylinder(0.02, 0.022, 0.04, TAP, tx + s * 0.1, 0.74, tz, g, 12);
      sphere(0.022, hex(TAP, 20), tx + s * 0.1, 0.77, tz, g, 1, 0.7, 1);
      box(0.06, 0.014, 0.014, TAP, tx + s * 0.13, 0.78, tz, g);
    }
    // 쌓은 접시 넷 (앞) · 딸기 접시 (뒤) — 왼쪽 칸 안 (x < 0)
    for (let i = 0; i < 4; i++) {
      plate(0.11 - i * 0.004, '#ffffff', -0.17, 0.72 + i * 0.022, 0.24, g);
      ring(0.1 - i * 0.004, 0.004, PNL, -0.17, 0.742 + i * 0.022, 0.24, g).rotation.x = Math.PI / 2; // 분홍 테 줄
    }
    plate(0.13, '#ffffff', -0.18, 0.72, -0.22, g);
    [[-0.22, -0.25], [-0.15, -0.27], [-0.11, -0.2], [-0.2, -0.17], [-0.25, -0.2], [-0.16, -0.19], [-0.13, -0.26]].forEach(([x, z], i) => {
      const s = sphere(0.032, BERRY, x, 0.765, z, g, 1, 1.15, 1); s.rotation.set(0.3 + i * 0.4, i, -0.5);
      sphere(0.018, '#5aa04a', x - 0.01, 0.79, z, g, 1.3, 0.4, 1.3);
    });
  },

  // ㉑ 화이트 핑크 주방 수납장: 흰 몸 · 흰 상판 (윗면 0.72) · 분홍 세로 홈 문 넷 (두 쌍) · 금빛 세로 손잡이
  white_pink_kitchen_cabinet: (g, item) => {
    const [W, DOOR, GOLD] = item?.colors ?? [PK.white, PK.panel, PK.gold];
    counterBody(g, W);
    const o = { panel: DOOR, groove: hex(DOOR, -32) };
    [-0.715, -0.24, 0.24, 0.715].forEach((x) => groovePanel(g, 0.45, 0.5, x, 0.39, 0.355, o));
    for (const x of [-0.53, -0.425, 0.425, 0.53]) handle(g, x, 0.5, 0.37, 0.12, GOLD);
  },

  // ㉖a 핑크 가스레인지: 흰 몸 · 흰 상판 0.72 · 양쪽 분홍 홈 문 + 가운데 분홍 오븐 문 (어두운 창 · 금빛 가로 손잡이) · 금빛 꼭지 넷
  //  위 검은 유리 쿡탑 · 화구 넷 · 앞 왼쪽 화구에 분홍 냄비 (뚜껑 · 손잡이) (냄비 꼭지 ≈0.93)
  pink_gas_range: (g, item) => {
    const [PNL, POT] = item?.colors ?? [PK.panel, '#e89aa8'];
    const W = PK.white, GOLD = PK.gold, o = { panel: PNL, groove: hex(PNL, -32) };
    counterBody(g, W);
    for (const s of [-1, 1]) { groovePanel(g, 0.45, 0.5, s * 0.715, 0.39, 0.355, o); handle(g, s * 0.53, 0.5, 0.37, 0.12, GOLD); }
    // 오븐 문: 분홍 판 · 어두운 창 · 반사 · 가로 손잡이
    box(0.88, 0.4, 0.03, PNL, 0, 0.34, 0.355, g);
    box(0.62, 0.2, 0.012, '#5a4650', 0, 0.31, 0.372, g);
    box(0.4, 0.025, 0.004, '#8a7680', -0.06, 0.37, 0.379, g);
    handle(g, 0, 0.5, 0.37, 0.6, GOLD, false);
    // 조작 꼭지 넷 (흰 띠 위)
    for (let i = 0; i < 4; i++) {
      const x = -0.27 + i * 0.18;
      front(cylinder(0.03, 0.033, 0.03, GOLD, x, 0.615, 0.355, g, 16));
      box(0.008, 0.03, 0.01, hex(GOLD, -60), x, 0.62, 0.373, g);
    }
    // 쿡탑 · 화구 넷 (받침 고리 · 버너 · 십자 삼발이)
    box(0.9, 0.014, 0.58, '#463e42', 0, 0.727, -0.04, g);
    for (const [x, z] of [[-0.2, -0.18], [0.2, -0.18], [-0.2, 0.1], [0.2, 0.1]]) {
      ring(0.085, 0.012, '#5a5458', x, 0.736, z, g).rotation.x = Math.PI / 2;
      cylinder(0.04, 0.045, 0.02, '#6a6468', x, 0.744, z, g, 16);
      for (const r of [Math.PI / 4, -Math.PI / 4]) box(0.19, 0.012, 0.014, '#2a2428', x, 0.752, z, g).rotation.y = r;
    }
    // 분홍 냄비 (앞 왼쪽): 몸 · 윗테 · 볼록 뚜껑 · 꼭지 · 양 손잡이
    const px = -0.2, pz = 0.1, py = 0.758;
    cylinder(0.125, 0.115, 0.12, POT, px, py + 0.06, pz, g, 28);
    ring(0.125, 0.008, hex(POT, 14), px, py + 0.12, pz, g).rotation.x = Math.PI / 2;
    sphere(0.13, hex(POT, 10), px, py + 0.12, pz, g, 1, 0.3, 1);
    sphere(0.022, '#fbf6f2', px, py + 0.165, pz, g, 1, 0.8, 1);
    for (const s of [-1, 1]) box(0.05, 0.02, 0.05, hex(POT, -20), px + s * 0.14, py + 0.1, pz, g);
  },

  // ㉖b 화이트 레인지 후드 (벽): 둥근 흰 상자 몸 (1.72~2.1) · 아래로 조금 넓은 덮개 (1.6~1.72) · 앞 조작 단추 셋 · 밑면 회색 거름망 + 은은한 등 (뒤 z = -0.5 납작)
  white_range_hood: (g, item) => {
    const [W] = item?.colors ?? [PK.white];
    const WS = hex(W, -24), zb = -0.5;
    box(1.2, 0.4, 0.46, W, 0, 1.9, zb + 0.23, g);
    box(1.32, 0.13, 0.54, W, 0, 1.665, zb + 0.27, g);
    box(1.33, 0.02, 0.02, WS, 0, 1.73, zb + 0.535, g); // 덮개 윗테 줄
    for (let i = 0; i < 3; i++) box(0.05, 0.022, 0.012, i === 0 ? '#c8cdd2' : '#dfe2e4', 0.38 + i * 0.075, 1.665, zb + 0.542, g);
    // 밑면: 거름망 둘 · 등
    for (const s of [-1, 1]) {
      box(0.44, 0.008, 0.3, '#b8bcc0', s * 0.3, 1.598, zb + 0.24, g);
      for (let i = 0; i < 4; i++) box(0.4, 0.004, 0.012, '#9aa0a6', s * 0.3, 1.594, zb + 0.14 + i * 0.065, g);
    }
    box(0.16, 0.01, 0.07, glowMat('#ffe6bc', 0.7), 0, 1.596, zb + 0.44, g);
    halo(0.22, '#ffd9a0', 0, 1.56, zb + 0.44, g, 0.3);
  },

  // ⑳ 핑크 키친 왜건: 분홍 기둥 넷 · 3단 쟁반 (그늘 바닥 + 둘레 테) · 오른쪽 밀대 · 금빛 바퀴 넷
  //  위 흰 주전자 + 찻잔 · 가운데 유리병 둘 + 그릇 · 아래 포갠 그릇 + 큰 병 (밀대 0.8 · 주전자 꼭지 ≈0.86)
  pink_kitchen_wagon: (g, item) => {
    const [PNL, SH, WH, JAR] = item?.colors ?? [PK.panel, PK.groove, '#e8c894', '#f6eedc'];
    const WT = '#fbf8f4', X = 0.29, Z = 0.19;
    // 바퀴 (받침 · 바퀴)
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      box(0.03, 0.03, 0.04, hex(WH, -30), sx * X, 0.085, sz * Z, g);
      cylinder(0.042, 0.042, 0.03, WH, sx * X, 0.045, sz * Z, g, 16).rotation.z = Math.PI / 2;
    }
    // 기둥
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) cylinder(0.022, 0.022, 0.67, PNL, sx * X, 0.43, sz * Z, g, 12);
    // 쟁반 셋: 바닥 (그늘 색) + 테 (가운데 뚫린 판)
    for (const y of [0.13, 0.4, 0.66]) {
      box(0.6, 0.024, 0.4, SH, 0, y, 0, g);
      slab(PNL, [-0.32, 0.32, -0.22, 0.22], y - 0.012, y + 0.05, [-0.29, 0.29, -0.19, 0.19], g, 0.006);
    }
    // 밀대 (오른쪽): 팔 둘 + 가로 막대
    for (const sz of [-1, 1]) bar([X, 0.7, sz * 0.15], [X + 0.1, 0.8, sz * 0.15], 0.015, PNL, g);
    bar([X + 0.1, 0.8, -0.17], [X + 0.1, 0.8, 0.17], 0.02, PNL, g);
    // 위 단: 흰 주전자 (몸 · 뚜껑 · 꼭지 · 주둥이 · 손잡이) · 찻잔
    const ty = 0.672, tx = -0.08;
    sphere(0.085, WT, tx, ty + 0.075, 0, g, 1, 0.85, 1);
    sphere(0.05, WT, tx, ty + 0.14, 0, g, 1, 0.45, 1);
    sphere(0.016, PNL, tx, ty + 0.165, 0, g);
    const sp = cylinder(0.012, 0.022, 0.1, WT, tx + 0.1, ty + 0.1, 0, g, 12); sp.rotation.z = -0.8;
    ring(0.045, 0.011, WT, tx - 0.085, ty + 0.08, 0, g, Math.PI * 1.1).rotation.z = Math.PI / 2;
    cup(g, 0.16, ty, 0.05, WT);
    // 가운데 단: 유리병 둘 (크림 내용물 · 분홍 뚜껑) · 그릇
    const my = 0.412;
    jar(g, -0.17, my, -0.02, 0.055, 0.13, JAR, PNL);
    jar(g, -0.03, my, 0.02, 0.045, 0.1, JAR, hex(WH, -20));
    bowl(0.08, WT, 0.16, my, 0, g);
    // 아래 단: 포갠 그릇 · 큰 병
    const by = 0.142;
    for (let i = 0; i < 3; i++) bowl(0.085 - i * 0.008, i % 2 ? JAR : WT, -0.13, by + i * 0.03, 0, g);
    jar(g, 0.13, by, 0, 0.07, 0.15, JAR, PNL);
  },

  // ㉕ 화이트 식기 선반: 흰 열린 선반 (옆판 둘 · 가운데 칸막이 · 3단) · 맨 윗판 윗면 1.1 (올려놓기) · 뒤판은 살짝 진한 크림
  //  칸마다: 유리병 둘 · 찻잔 둘 / 눕혀 쌓은 접시 · 세운 접시 / 큰 병 + 작은 병 · 포갠 그릇
  white_dish_shelf: (g, item) => {
    const [W, JAR, PL] = item?.colors ?? [PK.white, '#f6eedc', '#ffffff'];
    const WS = hex(W, -20), zc = -0.15, D = 0.62, zf = zc + D / 2;
    box(0.82, 0.05, D - 0.06, WS, 0, 0.025, zc - 0.02, g); // 받침
    box(0.86, 1.0, 0.02, '#f4d8d4', 0, 0.56, zc - D / 2 + 0.01, g); // 뒤판 (연분홍 · 흰 그릇이 보이게)
    for (const s of [-1, 1]) box(0.04, 1.06, D, W, s * 0.44, 0.53, zc, g);
    slab(W, [-0.47, 0.47, zc - D / 2 - 0.01, zf + 0.01], 1.06, 1.1, null, g, 0.008); // 맨 윗판 (윗면 1.1)
    for (const y of [0.065, 0.405, 0.745]) box(0.84, 0.03, D - 0.02, W, 0, y, zc, g); // 칸 판 (윗면 0.08 · 0.42 · 0.76)
    box(0.03, 0.98, D - 0.04, W, 0, 0.57, zc, g); // 가운데 칸막이
    const L = -0.21, R = 0.21, zi = zc + 0.02;
    // 위 칸: 유리병 둘 · 찻잔 둘
    jar(g, L - 0.08, 0.76, zi, 0.06, 0.13, JAR, '#d9b88a');
    jar(g, L + 0.09, 0.76, zi, 0.05, 0.1, JAR, '#f2b8bc');
    cup(g, R - 0.08, 0.76, zi, PL); cup(g, R + 0.09, 0.76, zi + 0.04, PL);
    // 가운데 칸: 눕혀 쌓은 접시 · 세운 접시 셋 (뒤판에 기댐)
    for (let i = 0; i < 5; i++) plate(0.14, PL, L, 0.42 + i * 0.022, zi, g);
    for (let i = 0; i < 3; i++) { const r = 0.1 - i * 0.01; plate(r, PL, R, 0.425 + r, zc - 0.06 + i * 0.05, g).rotation.x = Math.PI / 2 - 0.22; }
    // 아래 칸: 큰 병 · 작은 병 · 포갠 그릇
    jar(g, L - 0.06, 0.08, zi, 0.08, 0.17, JAR, '#d9b88a');
    jar(g, L + 0.11, 0.08, zi + 0.05, 0.045, 0.11, JAR, '#f2b8bc');
    for (let i = 0; i < 3; i++) bowl(0.12 - i * 0.012, PL, R, 0.08 + i * 0.04, zi, g);
  },

  // ⑯ 핑크 셸 체어: 한 덩어리 분홍 셸 (앉는 판 윗면 0.40 · 둥글게 감싼 등 · 둥근 윗테) · 연한 원목 다리 넷 (벌어짐) + 옆 버팀대 (등 꼭대기 ≈0.8)
  pink_shell_chair: (g, item) => {
    const [C, SH, LEG] = item?.colors ?? ['#f2a8ac', '#d98a90', '#e8c894'];
    const sz = 0.05;
    // 다리: 앉는 판 아래 받침에서 바닥으로 벌어짐 · 옆 버팀대
    box(0.26, 0.04, 0.24, hex(LEG, -24), 0, 0.33, sz, g);
    const ft = [];
    for (const sx of [-1, 1]) for (const fz of [-1, 1]) {
      const top = [sx * 0.1, 0.33, sz + fz * 0.09], foot = [sx * 0.21, 0.0, sz + fz * 0.2];
      bar(top, foot, 0.018, LEG, g, 10, 0.022); ft.push([top, foot]);
    }
    for (const sx of [-1, 1]) bar([sx * 0.165, 0.12, sz - 0.155], [sx * 0.165, 0.12, sz + 0.155], 0.01, hex(LEG, -16), g, 8);
    // 앉는 판: 윗면 0.40 · 앞으로 둥글게 내려간 앞턱
    box(0.48, 0.05, 0.42, C, 0, 0.375, sz + 0.02, g);
    cylinder(0.025, 0.025, 0.46, C, 0, 0.375, sz + 0.225, g, 12).rotation.z = Math.PI / 2;
    box(0.4, 0.02, 0.36, SH, 0, 0.345, sz + 0.02, g); // 판 밑 그늘
    // 등: 뒤를 감싼 원뿔 띠 (위가 넓음) 두 겹 · 둥근 윗테 · 양 끝 테 · 아래에서 판과 이음
    const bk = new THREE.Group(); bk.position.set(0, 0.4, sz + 0.13); bk.rotation.x = -0.1; g.add(bk);
    const L = 1.75, t0 = Math.PI - L / 2, rB = 0.26, rT = 0.31, h = 0.38;
    for (const [dr, col] of [[0, C], [0.02, SH]]) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(rT + dr, rB + dr, h, 24, 1, true, t0, L), dbl(col));
      m.position.y = h / 2; bk.add(m);
    }
    const rim = ring(rT + 0.01, 0.014, C, 0, h, 0, bk, L); rim.rotation.set(Math.PI / 2, 0, -Math.PI / 2 - L / 2);
    for (const a of [t0, t0 + L]) {
      const p = (r, y) => [Math.sin(a) * r, y, Math.cos(a) * r];
      bar(p(rB + 0.01, 0), p(rT + 0.01, h), 0.013, C, bk, 8);
    }
    const base = ring(rB + 0.01, 0.022, C, 0, 0.005, 0, bk, L); base.rotation.set(Math.PI / 2, 0, -Math.PI / 2 - L / 2);
  },

  // ⑱ 원목 책 벽선반 (벽): 원목 판 둘 (윗면 1.1 · 1.5) · 양 옆판 · 아래 벽 고정 띠 (뒤 z = -0.5 납작)
  //  아래 판에 세워 꽂은 책 아홉 (책 더미와 같은 책 · 끝 한 권 기댐) · 위 판에 작은 흰 단지
  wood_book_wall_shelf: (g, item) => {
    const [WD, B1, B2, B3, B4, JR] = item?.colors ?? ['#e8c0a0', '#b83a3a', '#2f4a6e', '#4e7a5a', '#f2e6c8', '#f6f2ec'];
    const WS = hex(WD, -28), zb = -0.5, D = 0.27, zc = zb + D / 2, PG = '#f6f2e6';
    box(0.92, 0.035, D, WD, 0, 1.4825, zc, g); // 위 판 (윗면 1.5)
    box(0.84, 0.035, D, WD, 0, 1.0825, zc, g); // 아래 판 (윗면 1.1)
    for (const s of [-1, 1]) box(0.035, 0.46, D, WD, s * 0.4375, 1.235, zc, g); // 옆판
    box(0.84, 0.06, 0.02, WS, 0, 1.035, zb + 0.01, g); // 벽 고정 띠
    // 책: [두께, 키, 색] · 왼쪽부터 세워 꽂음 (등이 앞) · 끝 한 권은 왼쪽으로 기댐
    const cols = [B1, B2, B3, B4];
    const list = [[0.055, 0.28, 0], [0.045, 0.3, 1], [0.06, 0.26, 3], [0.05, 0.31, 2], [0.04, 0.27, 0], [0.065, 0.29, 1], [0.05, 0.25, 2], [0.045, 0.3, 3], [0.055, 0.27, 0]];
    let x = -0.4;
    list.forEach(([t, hh, ci], i) => {
      const col = cols[ci], last = i === list.length - 1;
      const b = book(g, hh, t, 0.2, col, PG, ci === 3 ? '#b8865a' : '#e8d49a', 1);
      if (last) { const a = 0.42; b.rotation.z = Math.PI / 2 + a; b.position.set(x + Math.sin(a) * hh / 2 + Math.cos(a) * t, 1.1 + Math.cos(a) * hh / 2 + Math.sin(a) * t, zc + 0.02); }
      else { b.rotation.z = Math.PI / 2; b.position.set(x + t, 1.1 + hh / 2, zc + 0.02); }
      x += t + 0.004;
    });
    // 위 판: 작은 흰 단지 (몸 · 뚜껑 · 꼭지)
    lathe([[0, 0], [0.05, 0], [0.068, 0.04], [0.07, 0.08], [0.055, 0.11], [0.04, 0.115], [0, 0.115]], JR, 0.22, 1.5, zc, g, 24);
    sphere(0.045, hex(JR, -10), 0.22, 1.615, zc, g, 1, 0.4, 1);
    sphere(0.015, hex(JR, -24), 0.22, 1.635, zc, g);
  },
};

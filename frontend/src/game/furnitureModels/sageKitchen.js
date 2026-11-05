// 논현 가구 6차 [세이지 주방] 모형: 원목 화이트 싱크대 · 원목 화이트 키친 아일랜드 · 화이트 미니 냉장고 · 깅엄 바 스툴 · 화이트 토스터 · 플라워 법랑 냄비 · 세이지 저장 용기 · 개구리 케이크
//  좌표: 바닥 가운데 원점 · 정면 +z (kit.js) · 올려놓는 윗면은 shared/items.json surface 높이에 딱 맞춤 (싱크대 · 아일랜드 0.8 · 냉장고 1.45)
//  원목 윗면 (#d8a870 · 그늘 #b8884e) · 흰 몸 (#f6f2ea / #f2eee4) 은 다른 묶음과 같은 색 · 소품 (tabletop) 은 받침 없이 y = 0 부터 · 칸 가운데 작게
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { THREE, box, sphere, cylinder, toonMat } from './kit.js';

const UP = new THREE.Vector3(0, 1, 0);
const V2 = (x, y) => new THREE.Vector2(x, y);
// 색 밝기 조절 (#rrggbb, -255..255) · 두 색 섞기
const hex = (h, d) => { const n = parseInt(h.slice(1), 16), c = (v) => Math.max(0, Math.min(255, v + d)); return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => c(v).toString(16).padStart(2, '0')).join('')}`; };
const mix = (a, b, t) => { const p = (h) => [16, 8, 0].map((s) => (parseInt(h.slice(1), 16) >> s) & 255); const A = p(a), B = p(b); return `#${A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join('')}`; };
const dbl = (c) => toonMat({ color: c, side: THREE.DoubleSide });
const matOf = (c) => (typeof c === 'string' ? toonMat(c) : c);
// 돌림 몸체 (윤곽 [[반지름, 높이]] 을 y 축으로 돌림 · 바닥 (x, y, z))
const lathe = (pts, mat, x, y, z, parent, seg = 32) => {
  const m = new THREE.Mesh(new THREE.LatheGeometry(pts.map(([r, h]) => V2(r, h)), seg), typeof mat === 'string' ? dbl(mat) : mat);
  m.position.set(x, y, z); parent.add(m); return m;
};
// 고리 (반지름 R · 굵기 t) — 바닥에 눕힘
const ring = (R, t, color, x, y, z, parent, arc = Math.PI * 2) => {
  const m = new THREE.Mesh(new THREE.TorusGeometry(R, t, 8, 36, arc), matOf(color));
  m.position.set(x, y, z); m.rotation.x = Math.PI / 2; parent.add(m); return m;
};
// 두 점 사이 막대 (다리 · 손잡이) · r2 는 a 쪽 굵기
function bar(a, b, r, color, parent, seg = 10, r2 = r) {
  const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A);
  const m = cylinder(r, r2, d.length(), color, A.x + d.x / 2, A.y + d.y / 2, A.z + d.z / 2, parent, seg);
  m.quaternion.setFromUnitVectors(UP, d.normalize()); return m;
}
// 점 이은 굽은 관 (수도꼭지 · 손잡이 고리)
function tube(pts, r, color, parent, seg = 32) {
  const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), seg, r, 10, false), matOf(color));
  parent.add(m); return m;
}
// 같은 색 작은 조각 여럿 → 한 덩어리 (판자 · 꽃잎)
function merged(geos, color, parent) {
  const m = new THREE.Mesh(mergeGeometries(geos), matOf(color));
  parent.add(m); return m;
}
const boxGeo = (w, h, d, x, y, z) => { const geo = new THREE.BoxGeometry(w, h, d); geo.translate(x, y, z); return geo; };
// 모서리 둥근 상자 (반지름 r 지정)
function puff(w, h, d, r, color, x, y, z, parent) {
  const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, r), matOf(color));
  m.position.set(x, y, z); parent.add(m); return m;
}
// 캔버스 무늬 (브라우저에서만 · 아니면 null)
function canvasTex(w, h, draw, rx = 1, ry = 1) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); return t;
}
// 깅엄: 밝은 칸 · 줄 하나 지나는 칸 (중간) · 두 줄 겹친 칸 (짙음) — 2 × 2 칸 한 장
function ginghamTex(G, L, rep) {
  return canvasTex(64, 64, (g) => {
    g.fillStyle = mix(G, L, 0.5); g.fillRect(0, 0, 64, 64);
    g.fillStyle = L; g.fillRect(32, 32, 32, 32);
    g.fillStyle = G; g.fillRect(0, 0, 32, 32);
    g.fillStyle = 'rgba(0,0,0,0.04)'; for (let i = 0; i < 64; i += 4) g.fillRect(i, 0, 1, 64);
  }, rep, rep);
}
// 바닥에 눕힌 판 (도형 xy → 바닥 xz · 도형 y 가 -z) · 아래 y0 · 윗면 y0 + t 에 딱 맞춤
function flatPlate(shape, t, color, y0, parent, bevel = 0.006) {
  const geo = new THREE.ExtrudeGeometry(shape, { depth: t - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 16 });
  geo.rotateX(-Math.PI / 2); geo.translate(0, y0 + bevel, 0);
  const m = new THREE.Mesh(geo, matOf(color)); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m;
}
// 둥근 모서리 사각 도형 (가운데 cx, cy · 너비 w · 높이 h · 반지름 r) — 구멍이면 반대로 돌림
function roundRectPath(p, cx, cy, w, h, r, hole = false) {
  const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - h / 2, y1 = cy + h / 2;
  if (!hole) {
    p.moveTo(x0 + r, y0); p.lineTo(x1 - r, y0); p.quadraticCurveTo(x1, y0, x1, y0 + r); p.lineTo(x1, y1 - r); p.quadraticCurveTo(x1, y1, x1 - r, y1);
    p.lineTo(x0 + r, y1); p.quadraticCurveTo(x0, y1, x0, y1 - r); p.lineTo(x0, y0 + r); p.quadraticCurveTo(x0, y0, x0 + r, y0);
  } else {
    p.moveTo(x0 + r, y0); p.quadraticCurveTo(x0, y0, x0, y0 + r); p.lineTo(x0, y1 - r); p.quadraticCurveTo(x0, y1, x0 + r, y1); p.lineTo(x1 - r, y1);
    p.quadraticCurveTo(x1, y1, x1, y1 - r); p.lineTo(x1, y0 + r); p.quadraticCurveTo(x1, y0, x1 - r, y0); p.lineTo(x0 + r, y0);
  }
  return p;
}
// 표면에 붙인 납작한 조각 (꽃잎 · 잎 · 볼): 가운데 p · 바깥 방향 n · 크기 (가로 a · 세로 b · 두께 c) · 돌림 rot
function patchGeo(p, n, a, b, c, rot = 0) {
  const geo = new THREE.SphereGeometry(1, 10, 8); geo.scale(a, b, c); geo.rotateZ(rot);
  geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...n).normalize()));
  geo.translate(...p); return geo;
}

// ---------- 냄비 몸 (싱크대 안 냄비 · 법랑 냄비 같은 모양): 바닥 (x, y, z) · 반지름 r · 높이 h ----------
function potBody(g, x, y, z, r, h, body, lid, knob, handle) {
  lathe([[0, 0], [r * 0.9, 0], [r * 0.98, h * 0.06], [r, h * 0.2], [r, h * 0.92], [r * 1.03, h], [r * 0.96, h], [r * 0.95, h * 0.9], [0, h * 0.9]], body, x, y, z, g, 36);
  // 뚜껑: 낮은 돔 · 꼭지 (목 + 둥근 머리)
  lathe([[r * 1.04, 0], [r * 1.02, h * 0.06], [r * 0.8, h * 0.18], [r * 0.4, h * 0.26], [0, h * 0.28]], lid, x, y + h, z, g, 36);
  cylinder(r * 0.1, r * 0.13, h * 0.1, knob, x, y + h * 1.32, z, g, 14);
  sphere(r * 0.17, knob, x, y + h * 1.42, z, g, 1, 0.7, 1);
  // 양옆 손잡이 (반 고리)
  for (const s of [-1, 1]) {
    const m = new THREE.Mesh(new THREE.TorusGeometry(r * 0.16, r * 0.05, 8, 16, Math.PI), matOf(handle));
    m.position.set(x + s * r * 0.98, y + h * 0.78, z); m.rotation.set(0, 0, -s * Math.PI / 2); g.add(m);
  }
}

export const SAGE_KITCHEN_MODELS = {
  // ① 원목 화이트 싱크대: 원목 조리대 (윗면 0.8 · 왼쪽 뒤에 흰 개수대 · 뒤에 구리빛 수도꼭지) · 흰 몸 (서랍 둘 · 왼쪽 판 문 · 오른쪽 열린 칸 안 갈색 냄비)
  //  조리대 오른쪽 · 왼쪽 앞은 비움 → 올려놓기 (수도꼭지 꼭대기 ≈1.12)
  wood_white_sink: (g, item) => {
    const [TOP, W, SH, BS, FC, POT] = item?.colors ?? ['#d8a870', '#f6f2ea', '#dcd6ca', '#fbf8f2', '#8a5a3a', '#a8784a'];
    const WS = hex(W, -10), zf = 0.4;
    // 받침 · 왼쪽 닫힌 장 · 오른쪽 위 서랍 띠 · 열린 칸 (바닥판 · 오른 옆판 · 뒤판 그늘)
    box(1.84, 0.08, 0.8, SH, 0, 0.04, -0.02, g);
    box(0.96, 0.7, 0.84, W, -0.46, 0.43, -0.02, g);
    box(0.96, 0.2, 0.84, W, 0.46, 0.68, -0.02, g);
    box(0.96, 0.06, 0.84, W, 0.46, 0.11, -0.02, g);
    box(0.06, 0.46, 0.84, W, 0.91, 0.36, -0.02, g);
    box(0.9, 0.46, 0.04, SH, 0.46, 0.36, -0.42, g);
    box(0.84, 0.02, 0.76, hex(SH, -6), 0.44, 0.145, -0.02, g); // 칸 바닥 그늘
    // 앞: 서랍 둘 (오목 줄 · 원목 손잡이) · 왼쪽 판 문 (도드라진 판)
    for (const x of [-0.46, 0.46]) {
      box(0.86, 0.16, 0.025, W, x, 0.67, zf + 0.012, g);
      box(0.3, 0.02, 0.012, WS, x, 0.7, zf + 0.028, g);
      sphere(0.022, TOP, x, 0.65, zf + 0.04, g, 1, 1, 0.7);
    }
    box(0.86, 0.44, 0.025, W, -0.46, 0.34, zf + 0.012, g);
    box(0.7, 0.32, 0.012, WS, -0.46, 0.34, zf + 0.028, g);
    box(0.64, 0.27, 0.012, W, -0.46, 0.34, zf + 0.034, g);
    sphere(0.022, TOP, -0.12, 0.42, zf + 0.05, g, 1, 1, 0.7);
    // 열린 칸 위 물결 장식 띠 · 칸 안 갈색 냄비 (고정 장식)
    box(0.84, 0.03, 0.02, WS, 0.46, 0.565, zf + 0.01, g);
    for (let i = 0; i < 5; i++) sphere(0.07, W, 0.18 + i * 0.14, 0.565, zf, g, 1, 0.38, 0.22);
    potBody(g, 0.46, 0.155, 0.12, 0.17, 0.17, POT, POT, hex(POT, -26), hex(POT, -20));
    // 조리대 (원목 · 아래 0.75 · 윗면 0.8): 왼쪽 뒤 개수대 구멍 (x -0.78~-0.2 · z -0.36~-0.04)
    const shp = roundRectPath(new THREE.Shape(), 0, 0, 1.96, 0.92, 0.03);
    shp.holes.push(roundRectPath(new THREE.Path(), -0.49, 0.2, 0.58, 0.32, 0.05, true));
    flatPlate(shp, 0.05, TOP, 0.75, g, 0.008);
    box(1.9, 0.02, 0.02, hex(TOP, -32), 0, 0.745, 0.45, g); // 조리대 아래 그늘 줄
    // 개수대: 흰 둘레 벽 (윗면 0.8 에 맞춤) · 바닥 (0.6) · 배수구
    const bx = -0.49, bz = -0.2, bw = 0.58, bd = 0.32, t = 0.03, bh = 0.2;
    box(bw, bh, t, BS, bx, 0.8 - bh / 2, bz + bd / 2 - t / 2, g);
    box(bw, bh, t, BS, bx, 0.8 - bh / 2, bz - bd / 2 + t / 2, g);
    for (const s of [-1, 1]) box(t, bh, bd, BS, bx + s * (bw / 2 - t / 2), 0.8 - bh / 2, bz, g);
    box(bw - 0.02, 0.03, bd - 0.02, hex(BS, -18), bx, 0.615, bz, g);
    cylinder(0.026, 0.026, 0.006, '#9a948c', bx + 0.08, 0.632, bz, g, 16);
    // 수도꼭지 (구리빛): 받침 · 세운 관 → 앞으로 굽어 개수대 위 · 끝 꼭지 · 양옆 십자 손잡이
    const fx = bx - 0.02, fz = -0.405;
    cylinder(0.04, 0.045, 0.03, FC, fx, 0.815, fz, g, 18);
    tube([[fx, 0.82, fz], [fx, 0.98, fz], [fx, 1.07, fz + 0.03], [fx, 1.08, fz + 0.12], [fx, 1.02, fz + 0.2]], 0.019, FC, g, 40);
    cylinder(0.024, 0.02, 0.04, hex(FC, -16), fx, 1.0, fz + 0.2, g, 12);
    for (const s of [-1, 1]) {
      bar([fx, 0.86, fz], [fx + s * 0.08, 0.88, fz], 0.012, FC, g, 8);
      bar([fx + s * 0.08, 0.86, fz], [fx + s * 0.08, 0.92, fz], 0.011, FC, g, 8);
      sphere(0.02, hex(FC, 10), fx + s * 0.08, 0.925, fz, g);
    }
  },

  // ② 원목 화이트 키친 아일랜드: 원목 상판 (윗면 0.8 · 둘레 조금 내밈 · 위 비움) · 흰 세로 판자 몸 (앞뒤 · 양옆 모두 홈 줄) · 아래 받침 띠
  wood_white_kitchen_island: (g, item) => {
    const [TOP, TS, W, GR] = item?.colors ?? ['#d8a870', '#b8884e', '#f2eee4', '#d8d2c4'];
    const bw = 1.8, bd = 0.76, y0 = 0.05, y1 = 0.73;
    box(bw - 0.04, y0 + 0.01, bd - 0.04, GR, 0, (y0 + 0.01) / 2, 0, g); // 아래 받침
    box(bw, y1 - y0, bd, W, 0, (y0 + y1) / 2, 0, g); // 몸
    box(bw + 0.02, 0.04, bd + 0.02, W, 0, y1 - 0.01, 0, g); // 상판 아래 띠
    // 세로 판자: 판자 (몸보다 살짝 도드라짐) · 판자 사이 홈 (짙은 줄)
    const planks = [], grooves = [], pw = 0.15, h = y1 - y0 - 0.06, cy = y0 + 0.02 + h / 2;
    const nF = Math.round(bw / pw), nS = Math.round(bd / pw);
    for (const s of [-1, 1]) {
      for (let i = 0; i < nF; i++) {
        const x = -bw / 2 + (i + 0.5) * (bw / nF);
        planks.push(boxGeo(bw / nF - 0.016, h, 0.014, x, cy, s * (bd / 2 + 0.007)));
        if (i) grooves.push(boxGeo(0.012, h, 0.01, x - bw / nF / 2, cy, s * (bd / 2 + 0.005)));
      }
      for (let i = 0; i < nS; i++) {
        const z = -bd / 2 + (i + 0.5) * (bd / nS);
        planks.push(boxGeo(0.014, h, bd / nS - 0.016, s * (bw / 2 + 0.007), cy, z));
        if (i) grooves.push(boxGeo(0.01, h, 0.012, s * (bw / 2 + 0.005), cy, z - bd / nS / 2));
      }
    }
    merged(grooves, GR, g);
    merged(planks, W, g);
    // 아래 걸레받이 띠 (판자 아래)
    for (const s of [-1, 1]) { box(bw + 0.04, 0.05, 0.03, hex(W, -6), 0, y0 + 0.02, s * (bd / 2 + 0.01), g); box(0.03, 0.05, bd + 0.04, hex(W, -6), s * (bw / 2 + 0.01), y0 + 0.02, 0, g); }
    // 원목 상판 (0.75~0.8) · 아래 그늘 테
    box(1.92, 0.025, 0.88, TS, 0, 0.7475, 0, g);
    flatPlate(roundRectPath(new THREE.Shape(), 0, 0, 1.96, 0.92, 0.04), 0.045, TOP, 0.755, g, 0.008);
  },

  // ③ 화이트 미니 냉장고: 둥근 모서리 흰 몸 (윗면 1.45 · 평평 → 올려놓기) · 위 작은 냉동실 문 · 아래 큰 문 · 왼쪽 세로 손잡이 · 작은 발
  white_mini_fridge: (g, item) => {
    const [B, SH, HD] = item?.colors ?? ['#f6f4ee', '#dcd8ce', '#e6e2d8'];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) cylinder(0.025, 0.03, 0.04, SH, sx * 0.3, 0.02, sz * 0.26 - 0.03, g, 12);
    puff(0.76, 1.41, 0.66, 0.07, B, 0, 0.04 + 1.41 / 2, -0.04, g); // 몸 (0.04~1.45)
    // 문: 냉동실 (1.03~1.4) · 냉장실 (0.1~0.99) · 사이 틈 · 문 테 그늘
    const zf = 0.29;
    puff(0.72, 0.37, 0.05, 0.03, B, 0, 1.215, zf, g);
    puff(0.72, 0.89, 0.05, 0.03, B, 0, 0.545, zf, g);
    box(0.7, 0.025, 0.03, SH, 0, 1.01, zf - 0.005, g);
    box(0.68, 0.012, 0.012, hex(SH, 8), 0, 0.12, zf + 0.026, g); // 아래 문 밑 그늘 (고무 패킹)
    // 세로 손잡이 (왼쪽): 받침 둘 · 둥근 막대 · 냉동실은 아래쪽 · 냉장실은 위쪽
    const hx = -0.28, hz = zf + 0.07;
    for (const [y0, y1] of [[1.07, 1.26], [0.68, 0.94]]) {
      for (const y of [y0 + 0.02, y1 - 0.02]) bar([hx, y, zf + 0.02], [hx, y, hz], 0.014, HD, g, 8);
      bar([hx, y0, hz], [hx, y1, hz], 0.02, HD, g, 12);
      sphere(0.02, HD, hx, y0, hz, g); sphere(0.02, HD, hx, y1, hz, g);
    }
    // 위 문 오른쪽 위 작은 표시 (온도 점)
    sphere(0.016, '#a8bc98', 0.27, 1.36, zf + 0.026, g, 1, 1, 0.5);
  },

  // ④ 깅엄 바 스툴: 둥근 베이지 깅엄 방석 (윗면 0.4 · 통통한 가장자리 · 둘레 이음선) · 크림 원목 앉는 판 · 살짝 벌어진 다리 넷 · 발 받침 고리
  gingham_bar_stool: (g, item) => {
    const [CU, CL, LG, SH] = item?.colors ?? ['#d8cca8', '#f2ecda', '#ede4d2', '#c8bc98'];
    // 다리 (판 아래 → 바닥 · 45° 방향 넷) · 발 받침 고리 (높이 0.13)
    const r0 = 0.13, r1 = 0.19, legAt = (y) => r0 + (r1 - r0) * ((0.3 - y) / 0.3);
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2, c = Math.cos(a), s = Math.sin(a);
      bar([c * r0, 0.3, s * r0], [c * r1, 0, s * r1], 0.024, LG, g, 10, 0.028);
    }
    ring(legAt(0.13), 0.013, hex(LG, -10), 0, 0.13, 0, g);
    // 앉는 판 (0.28~0.32) · 판 아래 띠
    cylinder(0.2, 0.2, 0.04, LG, 0, 0.3, 0, g, 32);
    cylinder(0.16, 0.16, 0.03, hex(LG, -12), 0, 0.27, 0, g, 24);
    // 방석 (0.32~0.4): 통통한 둥근 몸 (위에서 비춘 깅엄 무늬) · 둘레 이음선
    const prof = [[0, 0], [0.19, 0], [0.208, 0.008], [0.216, 0.03], [0.21, 0.058], [0.19, 0.074], [0.12, 0.08], [0, 0.08]];
    const geo = new THREE.LatheGeometry(prof.map(([r, y]) => V2(r, y)), 40), pos = geo.attributes.position, uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / 0.44 + 0.5, 0.5 - pos.getZ(i) / 0.44);
    const tex = ginghamTex(CU, CL, 4);
    const cu = new THREE.Mesh(geo, tex ? toonMat({ map: tex, side: THREE.DoubleSide }) : dbl(CU)); cu.position.y = 0.32; g.add(cu);
    ring(0.216, 0.008, SH, 0, 0.35, 0, g);
  },

  // ⑤ 화이트 토스터: 둥근 흰 상자 (너비 0.3 · 높이 0.2) · 위 빵 넣는 구멍 둘 · 오른쪽 옆 누름 손잡이 (홈 · 둥근 머리) · 앞 작은 다이얼 · 작은 발
  white_toaster: (g, item) => {
    const [B, SL, LV] = item?.colors ?? ['#f6f4ee', '#8a8a90', '#c8ccd2'];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) cylinder(0.012, 0.014, 0.012, LV, sx * 0.11, 0.006, sz * 0.06, g, 10);
    puff(0.3, 0.19, 0.18, 0.045, B, 0, 0.012 + 0.095, 0, g); // 몸 (0.012~0.202)
    // 빵 구멍 둘 (가로로 길게): 테 (밝은 회색) · 안 (짙음)
    for (const z of [-0.038, 0.038]) {
      puff(0.21, 0.012, 0.042, 0.006, LV, 0, 0.198, z, g);
      box(0.19, 0.01, 0.024, hex(SL, -30), 0, 0.2, z, g);
    }
    // 옆 누름 손잡이: 세로 홈 · 손잡이 (둥근 머리)
    box(0.012, 0.11, 0.022, SL, 0.152, 0.11, 0.02, g);
    box(0.05, 0.024, 0.04, LV, 0.17, 0.15, 0.02, g);
    sphere(0.016, hex(LV, 14), 0.195, 0.15, 0.02, g, 1, 0.9, 1.1);
    // 앞 다이얼 · 아래 띠
    cylinder(0.022, 0.022, 0.014, LV, 0.09, 0.07, 0.093, g, 16).rotation.x = Math.PI / 2;
    box(0.006, 0.02, 0.008, SL, 0.09, 0.075, 0.1, g);
    box(0.26, 0.012, 0.01, hex(B, -14), 0, 0.03, 0.09, g);
  },

  // ⑥ 플라워 법랑 냄비: 크림 법랑 몸 (둘레 흰 꽃 · 노란 가운데 · 초록 잎) · 세이지 뚜껑 (낮은 돔 · 꼭지) · 양옆 손잡이 (지름 0.36 · 꼭지 꼭대기 ≈0.26)
  flower_enamel_pot: (g, item) => {
    const [P, FL, FC, LF, LD, SD] = item?.colors ?? ['#eef0e6', '#fbf8f2', '#e8c04a', '#7e9a6a', '#7e9e7a', '#5e7e5a'];
    const r = 0.16, h = 0.17;
    potBody(g, 0, 0, 0, r, h, P, LD, SD, SD);
    ring(r * 1.02, 0.006, LD, 0, h - 0.004, 0, g); // 윗테 세이지 띠
    ring(r * 0.99, 0.005, hex(P, -16), 0, 0.012, 0, g); // 바닥 둘레 그늘
    // 둘레 꽃 여섯 (꽃잎 다섯 · 노란 가운데) · 꽃 사이 잎 둘
    const petals = [], centers = [], leaves = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 2, n = [Math.cos(a), 0, Math.sin(a)], y = 0.085 + (i % 2 ? 0.012 : -0.008), R = r + 0.004;
      const tx = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a)); // 둘레 방향
      for (let j = 0; j < 5; j++) {
        const t = (j / 5) * Math.PI * 2 + 0.3, d = 0.022;
        const p = [n[0] * R + tx.x * Math.cos(t) * d, y + Math.sin(t) * d, n[2] * R + tx.z * Math.cos(t) * d];
        petals.push(patchGeo(p, n, 0.02, 0.014, 0.006, t));
      }
      centers.push(patchGeo([n[0] * (R + 0.004), y, n[2] * (R + 0.004)], n, 0.011, 0.011, 0.006));
      const b = a + Math.PI / 6, nb = [Math.cos(b), 0, Math.sin(b)], tb = [-Math.sin(b), 0, Math.cos(b)];
      for (const s of [-1, 1]) leaves.push(patchGeo([nb[0] * R + tb[0] * s * 0.014, 0.07 + s * 0.012, nb[2] * R + tb[2] * s * 0.014], nb, 0.022, 0.009, 0.005, s * 0.6));
    }
    merged(leaves, LF, g); merged(petals, FL, g); merged(centers, FC, g);
  },

  // ⑦ 세이지 저장 용기: 크림 원통 셋 (왼쪽 둘 쌓음 · 오른쪽 하나 옆) · 세이지 뚜껑 (둥근 꼭지) · 앞 잎 무늬 표 (너비 0.32 · 꼭대기 ≈0.27)
  sage_storage_canisters: (g, item) => {
    const [C, LD, LB] = item?.colors ?? ['#f2eee2', '#a8bc98', '#7e9a6a'];
    const leaves = [];
    const can = (x, y, z, r, h) => {
      lathe([[0, 0], [r * 0.94, 0], [r, r * 0.08], [r, h], [0, h]], C, x, y, z, g, 28);
      // 뚜껑: 납작한 판 (조금 넓음) · 낮은 돔 · 꼭지
      cylinder(r * 1.06, r * 1.06, 0.018, LD, x, y + h + 0.009, z, g, 28);
      lathe([[r * 1.0, 0], [r * 0.8, 0.012], [r * 0.4, 0.018], [0, 0.019]], LD, x, y + h + 0.018, z, g, 28);
      sphere(0.013, hex(LD, -20), x, y + h + 0.042, z, g, 1, 0.8, 1);
      // 앞 표: 크림 타원 테 → 잎 둘 (줄기 하나)
      const n = [0, 0, 1], fz = z + r + 0.002, cy = y + h * 0.5;
      leaves.push(patchGeo([x, cy, fz], n, r * 0.42, r * 0.36, 0.004));
      leaves.push(patchGeo([x - 0.012, cy + 0.006, fz + 0.004], n, 0.016, 0.008, 0.004, 0.6), patchGeo([x + 0.012, cy + 0.006, fz + 0.004], n, 0.016, 0.008, 0.004, -0.6), patchGeo([x, cy - 0.008, fz + 0.004], n, 0.003, 0.014, 0.003));
    };
    can(-0.075, 0, -0.02, 0.07, 0.11);
    can(-0.075, 0.129, -0.02, 0.06, 0.09);
    can(0.09, 0, 0.03, 0.065, 0.12);
    // 표 바탕 (옅은 크림 · 첫 조각) 과 잎 (짙은 세이지) 따로 합침
    merged(leaves.filter((_, i) => i % 4 === 0), hex(C, 8), g);
    merged(leaves.filter((_, i) => i % 4 !== 0), LB, g);
  },

  // ⑧ 개구리 케이크: 연잎 접시 (패인 홈 · 잎맥) 위 웃는 개구리 얼굴 케이크 (둥근 돔 · 위로 볼록 눈 둘 · 분홍 볼 · 웃는 입) · 아래 둘레 크림 방울 (너비 0.36 · 높이 ≈0.2)
  frog_cake: (g, item) => {
    const [FR, FS, EW, PU, CH, PL] = item?.colors ?? ['#a8c88a', '#86a86a', '#fbf8f2', '#2a2a2e', '#f2b4a8', '#7ea868'];
    // 연잎 접시: 원에서 앞 오른쪽 쐐기를 파냄 · 두께 0.02 · 잎맥
    const R = 0.175, shp = new THREE.Shape(), a0 = -Math.PI / 4 + 0.22, a1 = -Math.PI / 4 - 0.22;
    shp.moveTo(0.02 * Math.cos(-Math.PI / 4), 0.02 * Math.sin(-Math.PI / 4)); shp.lineTo(R * Math.cos(a0), R * Math.sin(a0));
    shp.absarc(0, 0, R, a0, a1 + Math.PI * 2, false); shp.closePath();
    flatPlate(shp, 0.02, PL, 0, g, 0.005); // 도형 y → -z: 홈이 앞 오른쪽 (+x +z)
    const veins = [];
    for (let i = 0; i < 7; i++) { const a = a0 + 0.35 + i * 0.75; veins.push(boxGeo(0.004, 0.003, R * 0.8, 0, 0.0215, 0)); veins[i].translate(0, 0, R * 0.45); veins[i].rotateY(Math.PI / 2 + a); }
    merged(veins, hex(PL, -22), g);
    // 케이크 몸 (돔) · 아래 둘레 크림 방울
    const y0 = 0.02, cr = 0.12;
    lathe([[0, 0], [cr * 0.96, 0], [cr, 0.02], [cr * 0.99, 0.045], [cr * 0.93, 0.075], [cr * 0.8, 0.1], [cr * 0.58, 0.122], [cr * 0.3, 0.134], [0, 0.138]], FR, 0, y0, 0, g, 40);
    const dots = [];
    for (let i = 0; i < 14; i++) { const t = (i / 14) * Math.PI * 2, gg = new THREE.SphereGeometry(0.016, 10, 8); gg.translate(Math.cos(t) * cr, y0 + 0.012, Math.sin(t) * cr); dots.push(gg); }
    merged(dots, FS, g);
    // 눈: 초록 볼록 둘 · 흰자 · 눈동자 · 반짝
    for (const s of [-1, 1]) {
      const ex = s * 0.055, ey = y0 + 0.13, ez = 0.01;
      sphere(0.042, FR, ex, ey, ez, g, 1, 0.95, 0.95);
      sphere(0.03, EW, ex, ey + 0.006, ez + 0.022, g, 1, 1, 0.8);
      sphere(0.015, PU, ex + s * 0.003, ey + 0.004, ez + 0.044, g, 1, 1.1, 0.6);
      sphere(0.005, '#ffffff', ex - 0.005, ey + 0.012, ez + 0.051, g);
      // 볼 (분홍 · 납작)
      const n = new THREE.Vector3(s * 0.78, 0.2, 0.6).normalize();
      merged([patchGeo([n.x * cr * 0.96, y0 + 0.075, n.z * cr * 0.97], [n.x, n.y, n.z], 0.022, 0.015, 0.006)], CH, g);
    }
    // 웃는 입 (앞 아래로 굽은 짙은 줄)
    const mouth = []; for (let i = 0; i <= 10; i++) { const t = -0.55 + (i / 10) * 1.1, z = Math.cos(t) * cr * 0.96, x = Math.sin(t) * cr * 0.96; mouth.push([x * 0.95, y0 + 0.07 - Math.cos(t * 2.8) * 0.012, z * 0.98 + 0.004]); }
    tube(mouth, 0.0045, hex(PU, 30), g, 24);
  },
};

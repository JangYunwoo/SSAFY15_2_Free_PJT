// 논현 가구 6차 [컨트리 다이닝] 모형: 원목 화이트 다이닝 테이블 · 화이트워시 타원 테이블 · 화이트 컨트리 식기장 · 화이트 윈저 체어 · 밀 이삭 꽃다발
//  좌표: 바닥 가운데 원점 · 정면 +z (kit.js) · 올려놓는 윗면은 shared/items.json surface 높이에 딱 맞춤 (다이닝 0.62 · 타원 0.42 · 식기장 조리대 0.85)
//  원목 상판 (#d8a870 · 그늘 #b8884e) · 크림 흰 몸 (#f2eee4 · #f6f2ea) 은 6차 다른 무리와 같은 색 · 다리는 깎은 둥근 다리 (돌림 윤곽)
//  윈저 체어 · 식기장은 5차 화이트 다이닝 의자 · 장식 식기장과 같은 치수 (앉는 판 0.40 · 조리대 0.85)
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { THREE, box, sphere, cylinder, toonMat } from './kit.js';

const UP = new THREE.Vector3(0, 1, 0);
const V2 = (x, y) => new THREE.Vector2(x, y);
// 색 밝기 조절 (#rrggbb, -255..255)
const hex = (h, d) => { const n = parseInt(h.slice(1), 16), c = (v) => Math.max(0, Math.min(255, v + d)); return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => c(v).toString(16).padStart(2, '0')).join('')}`; };
const dbl = (c) => toonMat({ color: c, side: THREE.DoubleSide });
const matOf = (c) => (typeof c === 'string' ? toonMat(c) : c);
// 결정적 난수 (매번 같은 모양)
const rnd = (i, k = 0) => { const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
// 같은 색 조각 여럿 → 한 덩어리
function merged(geos, color, parent) { const m = new THREE.Mesh(mergeGeometries(geos), matOf(color)); m.castShadow = true; parent.add(m); return m; }
const boxGeo = (w, h, d, x, y, z, ry = 0) => { const geo = new THREE.BoxGeometry(w, h, d); if (ry) geo.rotateY(ry); geo.translate(x, y, z); return geo; };
// 두 점 사이 막대 모양 (합치기용) · r2 는 a 쪽 굵기
function barGeo(a, b, r, r2 = r, seg = 8) {
  const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A), L = d.length();
  const geo = new THREE.CylinderGeometry(r, r2, L, seg);
  geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()));
  geo.translate(A.x + (b[0] - A.x) / 2, A.y + (b[1] - A.y) / 2, A.z + (b[2] - A.z) / 2); return geo;
}
// 깎은 다리 (돌림 윤곽 [[반지름, 높이]] · 바닥 a → 위 b 방향으로 세움) — 합치기용 모양
function turnedGeo(prof, a, b, seg = 14) {
  const geo = new THREE.LatheGeometry(prof.map(([r, y]) => V2(r, y)), seg), top = prof[prof.length - 1][1];
  const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A);
  geo.scale(1, d.length() / top, 1);
  geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()));
  geo.translate(A.x, A.y, A.z); return geo;
}
// 앞(+z)을 보는 판 모양 (도형 xy) 을 두께 t 로 · 뒤 면이 z0
function plate2d(shape, t, color, x, y, z0, parent) {
  const geo = new THREE.ExtrudeGeometry(shape, { depth: t, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 2, curveSegments: 14 });
  const m = new THREE.Mesh(geo, matOf(color)); m.position.set(x, y, z0 + 0.006); m.castShadow = true; parent.add(m); return m;
}
// 바닥에 눕힌 판 (도형 xy → xz · 도형 y 가 -z) · 윗면이 top · 두께 t (모서리 깎음 b 포함)
function slab(shape, t, b, color, top, parent, z = 0) {
  const geo = new THREE.ExtrudeGeometry(shape, { depth: t - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 3, curveSegments: 24 });
  geo.rotateX(-Math.PI / 2); geo.translate(0, top - (t - b), z);
  const m = new THREE.Mesh(geo, matOf(color)); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m;
}
// 둥근 모서리 사각 도형 (가운데 원점)
function rrShape(w, h, r) {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y); return s;
}
// 납작한 둥근 사각 타원 (초타원 · 지수 n) 도형
function ovalShape(a, b, n = 2.6, seg = 72) {
  const s = new THREE.Shape(), e = 2 / n;
  for (let i = 0; i < seg; i++) {
    const t = (i / seg) * Math.PI * 2, c = Math.cos(t), sn = Math.sin(t);
    const x = a * Math.sign(c) * Math.abs(c) ** e, y = b * Math.sign(sn) * Math.abs(sn) ** e;
    if (i) s.lineTo(x, y); else s.moveTo(x, y);
  }
  s.closePath(); return s;
}
// 윗면에 붙인 납작한 줄 (나뭇결): 점 [[x, z]] 를 따라 너비 w · 높이 y (위를 봄)
function ribbonGeo(pts, w, y) {
  const pos = [], idx = [];
  pts.forEach(([x, z], i) => {
    const [px, pz] = pts[Math.max(0, i - 1)], [nx, nz] = pts[Math.min(pts.length - 1, i + 1)];
    const dx = nx - px, dz = nz - pz, L = Math.hypot(dx, dz) || 1, ox = (-dz / L) * w / 2, oz = (dx / L) * w / 2;
    pos.push(x + ox, y, z + oz, x - ox, y, z - oz);
    if (i) { const k = i * 2; idx.push(k - 2, k, k - 1, k - 1, k, k + 1); }
  });
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
  return geo;
}
// 깎은 다리 윤곽: 테이블 (발 · 가는 목 · 둥근 배 · 고리 마디 · 위 네모난 목)
const TABLE_LEG = [[0, 0], [0.036, 0], [0.042, 0.016], [0.036, 0.04], [0.029, 0.08], [0.031, 0.12], [0.046, 0.16], [0.056, 0.205], [0.052, 0.245], [0.036, 0.285], [0.029, 0.315], [0.042, 0.34], [0.034, 0.36], [0.042, 0.38], [0.046, 0.395], [0.046, 0.56], [0, 0.56]];
// 의자 다리 (높이 1 로 맞춤 · 길이에 맞춰 늘림)
const CHAIR_LEG = [[0, 0], [0.021, 0], [0.023, 0.07], [0.019, 0.16], [0.025, 0.32], [0.031, 0.46], [0.025, 0.6], [0.019, 0.68], [0.027, 0.73], [0.021, 0.78], [0.022, 1], [0, 1]];
// 의자 등 기둥 (아래 굵고 위로 가늘게 · 마디 둘)
const CHAIR_POST = [[0, 0], [0.024, 0], [0.026, 0.12], [0.03, 0.2], [0.024, 0.3], [0.02, 0.4], [0.026, 0.46], [0.019, 0.52], [0.018, 0.84], [0.023, 0.9], [0.018, 1], [0, 1]];

export const COUNTRY_DINING_MODELS = {
  // ㉒ 원목 화이트 다이닝 테이블: 원목 상판 (윗면 0.62) · 크림 흰 띠 · 깎은 둥근 다리 넷 (둥근 배 · 고리 마디)
  //  상판 가운데 긴 방향으로 베이지 깅엄 러너 (고정 장식 · 두께 0.004 → 윗면 0.624 까지)
  wood_white_dining_table: (g, item) => {
    const [TOP, TS, LEG, RUN, RUN2] = item?.colors ?? ['#d8a870', '#b8884e', '#f2eee4', '#d8cca8', '#f2ecda'];
    box(1.96, 0.06, 0.96, TOP, 0, 0.59, 0, g); // 상판 0.56~0.62
    box(1.9, 0.016, 0.9, TS, 0, 0.555, 0, g); // 상판 아래 그늘
    // 판자 이음 줄 (상판 위 납작한 줄)
    const seam = new THREE.Mesh(mergeGeometries([-0.25, 0.25].map((z) => ribbonGeo([[-0.95, z], [0.95, z]], 0.008, 0.6203))), toonMat({ color: TS, polygonOffset: true, polygonOffsetFactor: -2 }));
    g.add(seam);
    box(1.72, 0.1, 0.78, LEG, 0, 0.5, 0, g); // 상판 아래 띠 (0.45~0.55)
    box(1.74, 0.018, 0.8, hex(LEG, -16), 0, 0.452, 0, g); // 띠 아래 테
    const legs = [];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) legs.push(turnedGeo(TABLE_LEG, [sx * 0.84, 0, sz * 0.36], [sx * 0.84, 0.56, sz * 0.36], 16));
    merged(legs, LEG, g);
    // 깅엄 러너: 밝은 바탕 · 가로세로 베이지 줄 (반투명 두 겹 → 겹친 곳 진함) · 양 끝 단
    const rw = 1.5, rd = 0.38;
    box(rw, 0.003, rd, RUN2, 0, 0.6215, 0, g);
    const stx = [], stz = [];
    for (let i = 0; i < 13; i++) stz.push(boxGeo(0.055, 0.0004, rd, -rw / 2 + 0.06 + i * 0.115, 0.6232, 0));
    for (let i = 0; i < 4; i++) stx.push(boxGeo(rw, 0.0004, 0.05, 0, 0.6236, -rd / 2 + 0.05 + i * 0.093));
    const ck = toonMat({ color: RUN, transparent: true, opacity: 0.75 });
    merged(stz, ck, g); merged(stx, ck, g);
    merged([-1, 1].map((s) => boxGeo(0.03, 0.0008, rd, s * (rw / 2 - 0.015), 0.6238, 0)), hex(RUN, -24), g);
  },

  // ㉓ 화이트워시 타원 테이블: 낮은 커피 테이블 · 둥근 사각 타원 상판 (윗면 0.42 · 은은한 나뭇결) · 아래 그늘 띠 · 굵은 둥근 다리 넷 (살짝 벌어짐)
  whitewash_oval_table: (g, item) => {
    const [WD, GR, SHD] = item?.colors ?? ['#ede4d6', '#d8ccb8', '#c8bca8'];
    slab(ovalShape(0.948, 0.448, 2.6), 0.064, 0.012, WD, 0.42, g); // 상판 0.356~0.42 (x ±0.96 · z ±0.46)
    slab(ovalShape(0.8, 0.33, 2.6), 0.05, 0.01, hex(SHD, 8), 0.36, g); // 아래 띠
    const legs = [];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) legs.push(barGeo([sx * 0.6, 0.33, sz * 0.19], [sx * 0.64, 0.02, sz * 0.23], 0.055, 0.05, 16));
    merged(legs, WD, g);
    const feet = [];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const f = new THREE.CylinderGeometry(0.046, 0.044, 0.03, 16); f.translate(sx * 0.643, 0.015, sz * 0.233); feet.push(f); }
    merged(feet, SHD, g);
    // 나뭇결: 길게 물결치는 납작한 줄 (상판 안쪽 · 바깥 둘레 따라 짧아짐)
    const lines = [];
    [-0.33, -0.2, -0.07, 0.06, 0.19, 0.31].forEach((z0, i) => {
      const lim = 0.9 * Math.pow(1 - Math.pow(Math.abs(z0) / 0.45, 2.6), 1 / 2.6) - 0.06, x0 = -lim + rnd(i) * 0.25, x1 = lim - rnd(i, 1) * 0.25, pts = [];
      for (let x = x0; x <= x1; x += 0.04) pts.push([x, z0 + 0.012 * Math.sin(x * 5 + i * 1.7)]);
      lines.push(ribbonGeo(pts, 0.007, 0.4203));
    });
    // 옹이 결 (작은 타원 고리 둘)
    for (const [cx, cz, r] of [[-0.42, 0.13, 0.05], [0.5, -0.12, 0.04]]) {
      const pts = []; for (let i = 0; i <= 28; i++) { const t = (i / 28) * Math.PI * 2; pts.push([cx + Math.cos(t) * r * 1.8, cz + Math.sin(t) * r * 0.6]); }
      lines.push(ribbonGeo(pts, 0.006, 0.4203));
    }
    g.add(new THREE.Mesh(mergeGeometries(lines), toonMat({ color: GR, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 })));
  },

  // ㉔ 화이트 컨트리 식기장: 아래 크림 장 (장식 문 둘 · 밀 이삭 새김 · 원목 손잡이) · 원목 조리대 윗면 0.85 (앞쪽 넓게 비움 → 올려놓기)
  //  뒤 얕은 위장: 가운데 열린 칸 (조리대 뒤에 머그 둘) · 물결 띠 선반 위 접시 걸이 (밀 이삭 그린 원목 접시 둘 · 앞 막대) · 곡선 머리판 (꼭대기 ≈1.7)
  white_country_cupboard: (g, item) => {
    const [W, SH, CT, PL, MG] = item?.colors ?? ['#f2eee4', '#d8d2c4', '#d8a870', '#c9965e', '#b8885e'];
    const WS = hex(W, -12), CTS = hex(CT, -32), IN = hex(SH, 10);
    // 아래 장: 받침 · 몸 · 원목 조리대 (윗면 0.85)
    box(0.88, 0.07, 0.8, SH, 0, 0.035, -0.03, g);
    box(0.92, 0.74, 0.84, W, 0, 0.44, -0.03, g);
    box(0.98, 0.04, 0.93, CT, 0, 0.83, 0, g);
    box(0.95, 0.014, 0.02, CTS, 0, 0.806, 0.452, g); // 조리대 아래 그늘 줄
    box(0.9, 0.04, 0.02, WS, 0, 0.775, 0.395, g); // 몸 윗 띠
    // 장식 문 둘: 문 · 오목 테 · 위가 둥근 도드라진 판 · 판 위 밀 이삭 새김 · 원목 손잡이
    const zf = 0.39, archS = new THREE.Shape();
    archS.moveTo(-0.13, -0.24); archS.lineTo(0.13, -0.24); archS.lineTo(0.13, 0.14); archS.quadraticCurveTo(0.13, 0.24, 0, 0.25); archS.quadraticCurveTo(-0.13, 0.24, -0.13, 0.14); archS.closePath();
    const carve = [];
    for (const s of [-1, 1]) {
      const x = s * 0.225;
      box(0.42, 0.6, 0.025, W, x, 0.44, zf + 0.012, g);
      box(0.32, 0.52, 0.012, WS, x, 0.44, zf + 0.026, g);
      plate2d(archS, 0.012, W, x, 0.43, zf + 0.026, g);
      // 밀 이삭 새김: 줄기 · 낟알 (두 줄 엇갈림)
      const cx = x, cz = zf + 0.055;
      carve.push(boxGeo(0.008, 0.2, 0.006, cx, 0.42, cz));
      for (let i = 0; i < 5; i++) for (const k of [-1, 1]) {
        const s2 = new THREE.SphereGeometry(1, 8, 6); s2.scale(0.012, 0.022, 0.006); s2.rotateZ(k * 0.5); s2.translate(cx + k * 0.016, 0.45 + i * 0.03 + (k > 0 ? 0.012 : 0), cz); carve.push(s2);
      }
      sphere(0.024, CT, s * 0.06, 0.44, zf + 0.06, g, 1, 1, 0.7);
    }
    merged(carve, hex(SH, -10), g);
    // 위장 (뒤 · 얕게: z -0.465 ~ -0.235): 안쪽 판 · 옆판 둘 · 물결 띠 선반 · 위 덮개 · 곡선 머리판
    const zb = -0.465, zt = -0.235, zc = (zb + zt) / 2, dp = zt - zb;
    box(0.84, 0.64, 0.03, IN, 0, 1.17, zb + 0.015, g);
    for (const s of [-1, 1]) box(0.045, 0.66, dp, W, s * 0.43, 1.18, zc, g);
    box(0.86, 0.03, dp, W, 0, 1.13, zc, g); // 접시 선반 (윗면 1.145)
    const sc = new THREE.Shape(), sw = 0.41;
    sc.moveTo(-sw, 0.07); sc.lineTo(sw, 0.07); sc.lineTo(sw, 0.0);
    for (let i = 0; i < 6; i++) { const a = sw - (i * 2 * sw) / 6, b = sw - ((i + 1) * 2 * sw) / 6; sc.quadraticCurveTo((a + b) / 2, 0.05, b, 0); }
    sc.closePath();
    plate2d(sc, 0.016, W, 0, 1.045, zt - 0.02, g); // 선반 아래 물결 띠
    box(0.94, 0.035, dp + 0.04, W, 0, 1.48, zc + 0.01, g); // 위 덮개 (1.46~1.5)
    box(0.92, 0.014, 0.02, WS, 0, 1.456, zt + 0.02, g);
    const crown = new THREE.Shape(), cw = 0.45;
    crown.moveTo(-cw, 0); crown.lineTo(cw, 0); crown.lineTo(cw, 0.06);
    crown.bezierCurveTo(cw, 0.12, 0.3, 0.1, 0.22, 0.14); crown.bezierCurveTo(0.14, 0.19, 0.08, 0.2, 0, 0.2);
    crown.bezierCurveTo(-0.08, 0.2, -0.14, 0.19, -0.22, 0.14); crown.bezierCurveTo(-0.3, 0.1, -cw, 0.12, -cw, 0.06); crown.closePath();
    plate2d(crown, 0.024, W, 0, 1.5, zb + 0.07, g); // 머리판 (꼭대기 1.7 + 깎음)
    sphere(0.02, CT, 0, 1.63, zb + 0.11, g, 1, 1, 0.6); // 가운데 원목 점
    // 열린 칸: 조리대 뒤 머그 둘 (손잡이 · 안쪽 그늘 · 앞 밀 이삭 점)
    for (const x of [-0.2, -0.05]) {
      const z = zc + 0.02;
      cylinder(0.042, 0.038, 0.085, MG, x, 0.85 + 0.0425, z, g, 18);
      cylinder(0.034, 0.034, 0.004, hex(MG, -40), x, 0.934, z, g, 16);
      const h = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.007, 6, 14), toonMat(MG)); h.position.set(x + 0.045, 0.892, z); g.add(h);
      sphere(0.014, hex(MG, 40), x, 0.892, z + 0.04, g, 0.6, 1.2, 0.4);
    }
    // 접시 걸이: 세운 원목 접시 둘 (뒤 기댐 · 밝은 테 · 밀 이삭 그림) · 앞 막대
    const sy = 1.145, ear = [];
    for (const x of [-0.2, 0.2]) {
      const r = 0.1, py = sy + r + 0.004, pz = zb + 0.07, tilt = -0.18;
      const p = cylinder(r, r, 0.016, PL, x, py, pz, g, 28); p.rotation.x = Math.PI / 2 + tilt;
      const rim = new THREE.Mesh(new THREE.TorusGeometry(r * 0.8, 0.006, 6, 30), toonMat(hex(PL, -22))); rim.position.set(x, py, pz + 0.012); rim.rotation.x = tilt; g.add(rim);
      // 밀 이삭 그림 (접시 앞면에 낟알 · 줄기 · 판 기울기 따라)
      const pg = new THREE.Group(); pg.position.set(x, py, pz + 0.01); pg.rotation.x = tilt; g.add(pg); pg.updateMatrix();
      const loc = [];
      loc.push(boxGeo(0.006, 0.1, 0.004, 0, -0.03, 0));
      for (let i = 0; i < 4; i++) for (const k of [-1, 1]) { const s2 = new THREE.SphereGeometry(1, 8, 6); s2.scale(0.01, 0.018, 0.004); s2.rotateZ(k * 0.55); s2.translate(k * 0.013, 0.0 + i * 0.022 + (k > 0 ? 0.01 : 0), 0); loc.push(s2); }
      for (const k of [-1, 1]) { const l = new THREE.SphereGeometry(1, 8, 6); l.scale(0.008, 0.026, 0.004); l.rotateZ(k * 0.9); l.translate(k * 0.02, -0.05, 0); loc.push(l); }
      for (const geo of loc) { geo.applyMatrix4(pg.matrix); ear.push(geo); }
      g.remove(pg);
    }
    merged(ear, hex(PL, 46), g);
    box(0.82, 0.016, 0.016, CT, 0, 1.2, zt - 0.04, g); // 접시 앞 막대
  },

  // ㉕ 화이트 윈저 체어: 흰 나무 의자 · 둥근 앉는 판 (윗면 0.40 · 가운데 z 0.05) · 깎은 둥근 다리 넷 (살짝 벌어짐) + H 버팀대
  //  뒤(-z) 윈저 등받이: 깎은 기둥 둘 · 앞으로 감싸는 곡선 윗 가로대 (가운데 솟음) · 세로 살 다섯 (등 꼭대기 ≈0.9)
  white_windsor_chair: (g, item) => {
    const [W, SH] = item?.colors ?? ['#f6f2ea', '#dcd6ca'];
    const sz = 0.05, zf = sz + 0.16, zb = sz - 0.16;
    // 앉는 판 (둥근 모서리 · 윗면 0.40) · 판 아래 띠
    slab(rrShape(0.46, 0.43, 0.1), 0.05, 0.01, W, 0.4, g, sz);
    box(0.4, 0.04, 0.36, SH, 0, 0.335, sz, g);
    // 다리 넷 (판 아래 → 바닥 · 바깥으로 살짝)
    const top = [], bot = [];
    for (const sx of [-1, 1]) for (const [zt, zo] of [[zf, 0.035], [zb, -0.035]]) { top.push([sx * 0.17, 0.355, zt]); bot.push([sx * 0.2, 0, zt + zo]); }
    merged(top.map((t, i) => turnedGeo(CHAIR_LEG, bot[i], t, 12)), W, g);
    // H 버팀대: 옆 둘 (앞뒤 다리 사이) · 가운데 가로
    const at = (i, y) => top[i].map((v, k) => bot[i][k] + (v - bot[i][k]) * (y / 0.355));
    const yS = 0.13, st = [barGeo(at(0, yS), at(1, yS), 0.014), barGeo(at(2, yS), at(3, yS), 0.014)];
    const m0 = at(0, yS).map((v, k) => (v + at(1, yS)[k]) / 2), m1 = at(2, yS).map((v, k) => (v + at(3, yS)[k]) / 2);
    st.push(barGeo(m0, m1, 0.013));
    merged(st, SH, g);
    // 등받이 (판 뒤에서 뒤로 기움): 기둥 · 살 · 윗 가로대
    const bk = new THREE.Group(); bk.position.set(0, 0.38, zb - 0.02); bk.rotation.x = -0.12; g.add(bk);
    const bow = (x) => 0.55 * x * x; // 가로대 곡선 (양 끝이 앞으로)
    const posts = [-1, 1].map((s) => turnedGeo(CHAIR_POST, [s * 0.19, 0, bow(0.19)], [s * 0.2, 0.49, bow(0.2)], 12));
    merged(posts, W, bk);
    for (const s of [-1, 1]) sphere(0.026, W, s * 0.2, 0.525, bow(0.2) + 0.002, bk, 1, 0.8, 1);
    const sp = [];
    for (const x of [-0.12, -0.06, 0, 0.06, 0.12]) sp.push(barGeo([x * 0.9, 0.0, bow(x * 0.9)], [x, 0.44, bow(x)], 0.011, 0.013, 8));
    merged(sp, W, bk);
    // 윗 가로대: 잘게 나눈 상자를 휘게 (윗변 가운데 솟음 · 아랫변 살짝 오목 · 양 끝이 앞으로)
    const rw = 0.23, rg = new THREE.BoxGeometry(2 * rw, 0.06, 0.034, 24, 1, 1);
    { const p = rg.attributes.position; for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), u = x / rw, top = p.getY(i) > 0;
      p.setY(i, top ? 0.49 + 0.04 * (1 - u * u) : 0.43 - 0.012 * (1 - u * u)); p.setZ(i, p.getZ(i) + bow(x));
    } rg.computeVertexNormals(); }
    const rm = new THREE.Mesh(rg, toonMat(W)); rm.castShadow = true; bk.add(rm);
  },

  // ㉖ 밀 이삭 꽃다발: 둥글게 퍼진 밀 이삭 다발 (이삭 34 · 낟알 두 줄 · 수염) · 회녹색 리본 나비매듭 (끈 두 가닥) · 매듭 아래 줄기 묶음 (너비 ≈0.42 · 높이 ≈0.46)
  wheat_bouquet: (g, item) => {
    const [EAR, ES, RB] = item?.colors ?? ['#e2cc96', '#c4aa74', '#6e8a5e'];
    const tie = [0, 0.16, 0];
    // 매듭 아래 줄기: 바닥으로 살짝 퍼짐
    const stems = [];
    for (let i = 0; i < 16; i++) { const t = (i / 16) * Math.PI * 2 + rnd(i) * 0.3, rr = 0.03 + rnd(i, 1) * 0.035; stems.push(barGeo([Math.cos(t) * 0.012, tie[1] + 0.01, Math.sin(t) * 0.012], [Math.cos(t) * rr, 0.002, Math.sin(t) * rr], 0.006, 0.006, 6)); }
    // 위 이삭: 둥근 지붕처럼 퍼진 방향 (해바라기 씨 배열)
    const grains = [[], []], awns = [], N = 34;
    for (let i = 0; i < N; i++) {
      const u = (i + 0.5) / N, pol = Math.acos(1 - u * 0.6), az = i * 2.39996;
      const d = new THREE.Vector3(Math.sin(pol) * Math.cos(az), Math.cos(pol), Math.sin(pol) * Math.sin(az)).normalize();
      const L = 0.075 + rnd(i, 2) * 0.03, base = new THREE.Vector3(...tie).addScaledVector(d, L);
      stems.push(barGeo([tie[0], tie[1] + 0.005, tie[2]], [base.x, base.y, base.z], 0.005, 0.004, 5));
      // 이삭: 낟알 두 줄 엇갈림 (축 d 따라 · 위로 갈수록 작아짐) · 끝 수염 셋
      const q = new THREE.Quaternion().setFromUnitVectors(UP, d), roll = rnd(i, 3) * Math.PI;
      for (let j = 0; j < 7; j++) for (const k of [-1, 1]) {
        const s = new THREE.SphereGeometry(1, 7, 5), f = 1 - j * 0.06;
        s.scale(0.013 * f, 0.02 * f, 0.012 * f); s.rotateZ(k * 0.35); s.translate(k * 0.01 * f, 0.012 + j * 0.014 + (k > 0 ? 0.007 : 0), 0); s.rotateY(roll);
        s.applyQuaternion(q); s.translate(base.x, base.y, base.z); grains[(i + j) % 3 === 0 ? 1 : 0].push(s);
      }
      const tip = base.clone().addScaledVector(d, 0.105);
      for (const k of [-1, 0, 1]) {
        const side = new THREE.Vector3(Math.cos(roll), 0, Math.sin(roll)).applyQuaternion(q);
        const end = tip.clone().addScaledVector(d, 0.04).addScaledVector(side, k * 0.016);
        awns.push(barGeo([tip.x, tip.y, tip.z], [end.x, end.y, end.z], 0.0018, 0.002, 4));
      }
    }
    merged(stems, ES, g);
    merged(grains[0], EAR, g);
    merged(grains[1], ES, g);
    merged(awns, hex(EAR, 14), g);
    // 리본: 감은 띠 둘 · 나비 고리 둘 · 매듭 · 늘어진 끈 둘 (앞 +z)
    const RBm = toonMat(RB), RD = toonMat(hex(RB, -22));
    for (const [y, r] of [[0.15, 0.03], [0.17, 0.028]]) { const t = new THREE.Mesh(new THREE.TorusGeometry(r, 0.01, 8, 24), RBm); t.position.set(0, y, 0); t.rotation.x = Math.PI / 2; g.add(t); }
    for (const s of [-1, 1]) {
      const lp = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.011, 8, 20), RBm);
      lp.position.set(s * 0.034, 0.168, 0.038); lp.scale.set(1.15, 0.7, 1); lp.rotation.set(0, s * 0.4, s * 0.25); g.add(lp);
      const tl = box(0.026, 0.1, 0.008, RD, s * 0.022, 0.1, 0.04, g); tl.rotation.set(0.15, 0, s * 0.3);
    }
    sphere(0.018, RD, 0, 0.162, 0.04, g, 1, 0.9, 0.7);
  },
};

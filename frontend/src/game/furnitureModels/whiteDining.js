// 논현 가구 5차 [화이트 다이닝] 모형: 화이트 다이닝 테이블 · 화이트 다이닝 의자 · 화이트 장식 식기장 · 피크닉 바구니 · 쿠키 그릇 · 유리 저장병 · 푸딩 케이크 스탠드 · 밀크티 잔
//  좌표: 바닥 가운데 원점 · 정면 +z (kit.js) · 올려놓는 윗면은 shared/items.json surface 높이에 딱 맞춤 (테이블 0.62 · 식기장 조리대 0.85)
//  흰 가구 셋은 같은 흰색 (#f6f2ea) · 그늘 (#dcd6ca) · 소품 (tabletop) 은 받침 없이 y = 0 부터 · 칸 가운데 작게
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { THREE, box, sphere, cylinder, toonMat, glass } from './kit.js';

// 시리즈 공통 색 (item.colors 가 없을 때)
const WD = { white: '#f6f2ea', shade: '#dcd6ca' };
const UP = new THREE.Vector3(0, 1, 0);
const V2 = (x, y) => new THREE.Vector2(x, y);
// 색 밝기 조절 (#rrggbb, -255..255)
const hex = (h, d) => { const n = parseInt(h.slice(1), 16), c = (v) => Math.max(0, Math.min(255, v + d)); return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => c(v).toString(16).padStart(2, '0')).join('')}`; };
const dbl = (c) => toonMat({ color: c, side: THREE.DoubleSide });
// 결정적 난수 (매번 같은 모양)
const rnd = (i, k = 0) => { const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
// 돌림 몸체 (윤곽 [[반지름, 높이]] 을 y 축으로 돌림 · 바닥 (x, y, z))
const lathe = (pts, mat, x, y, z, parent, seg = 32) => {
  const m = new THREE.Mesh(new THREE.LatheGeometry(pts.map(([r, h]) => V2(r, h)), seg), typeof mat === 'string' ? dbl(mat) : mat);
  m.position.set(x, y, z); parent.add(m); return m;
};
// 고리 (반지름 R · 굵기 t) — 바닥에 눕힘
const ring = (R, t, color, x, y, z, parent) => {
  const m = new THREE.Mesh(new THREE.TorusGeometry(R, t, 8, 32), typeof color === 'string' ? toonMat(color) : color);
  m.position.set(x, y, z); m.rotation.x = Math.PI / 2; parent.add(m); return m;
};
// 두 점 사이 막대 (다리 · 빨대) · r2 는 a 쪽 굵기
function bar(a, b, r, color, parent, seg = 10, r2 = r) {
  const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A);
  const m = cylinder(r, r2, d.length(), color, A.x + d.x / 2, A.y + d.y / 2, A.z + d.z / 2, parent, seg);
  m.quaternion.setFromUnitVectors(UP, d.normalize()); return m;
}
// 같은 색 작은 조각 여럿 → 한 덩어리 (그물 · 체크 줄 · 쿠키 칩)
function merged(geos, color, parent) {
  const m = new THREE.Mesh(mergeGeometries(geos), typeof color === 'string' ? toonMat(color) : color);
  parent.add(m); return m;
}
const boxGeo = (w, h, d, x, y, z, ry = 0) => { const geo = new THREE.BoxGeometry(w, h, d); if (ry) geo.rotateY(ry); geo.translate(x, y, z); return geo; };
// 납작한 잎 (가운데 p · 방향 dir 로 눕힘)
function leaf(p, dir, len, color, parent) {
  const m = sphere(1, color, ...p, parent);
  m.scale.set(len * 0.38, len * 0.5, len * 0.1);
  m.quaternion.setFromUnitVectors(UP, new THREE.Vector3(...dir).normalize());
  return m;
}
// 앞(+z)을 보는 판 모양 (도형 xy) 을 두께 t 로 · 뒤 면이 z0
function plate2d(shape, t, color, x, y, z0, parent) {
  const geo = new THREE.ExtrudeGeometry(shape, { depth: t, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 2, curveSegments: 14 });
  const m = new THREE.Mesh(geo, toonMat(color)); m.position.set(x, y, z0 + 0.006); m.castShadow = true; parent.add(m); return m;
}

export const WHITE_DINING_MODELS = {
  // ⑬ 화이트 다이닝 테이블: 둥근 모서리 흰 상판 (윗면 0.62 · 위에 아무것도 없음) · 상판 아래 띠 · 살짝 벌어진 가는 다리 넷 · 낮은 H 버팀대
  white_dining_table: (g, item) => {
    const [W, SH] = item?.colors ?? [WD.white, WD.shade];
    box(1.94, 0.05, 0.94, W, 0, 0.595, 0, g); // 상판 0.57~0.62
    box(1.74, 0.07, 0.76, hex(W, -10), 0, 0.535, 0, g); // 상판 아래 띠
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) bar([sx * 0.8, 0.52, sz * 0.31], [sx * 0.86, 0, sz * 0.38], 0.026, W, g, 10, 0.034);
    // 낮은 버팀대: 양 끝 (앞뒤 다리 사이) · 가운데 긴 막대
    for (const sx of [-1, 1]) bar([sx * 0.845, 0.15, -0.36], [sx * 0.845, 0.15, 0.36], 0.018, SH, g, 8);
    bar([-0.845, 0.15, 0], [0.845, 0.15, 0], 0.02, SH, g, 8);
  },

  // ⑭ 화이트 다이닝 의자: 흰 나무 의자 · 앉는 판 윗면 0.40 (가운데 z 0.05) · 뒤(-z) 세로 살 등받이 (살 넷 · 윗 가로대 둥글게) · 가는 다리 넷 + 낮은 버팀대 (등 꼭대기 ≈0.9)
  white_dining_chair: (g, item) => {
    const [W, SH] = item?.colors ?? [WD.white, WD.shade];
    const sz = 0.05, zf = sz + 0.17, zb = sz - 0.18;
    box(0.46, 0.045, 0.43, W, 0, 0.3775, sz, g); // 앉는 판 (윗면 0.40)
    box(0.4, 0.05, 0.37, SH, 0, 0.33, sz, g); // 판 아래 띠
    for (const sx of [-1, 1]) {
      box(0.045, 0.355, 0.045, W, sx * 0.18, 0.1775, zf, g); // 앞다리
      box(0.045, 0.4, 0.045, W, sx * 0.18, 0.2, zb, g); // 뒷다리 (판 아래)
      box(0.028, 0.028, zf - zb, SH, sx * 0.18, 0.12, (zf + zb) / 2, g); // 옆 버팀대
    }
    box(0.34, 0.028, 0.028, SH, 0, 0.16, zf, g); // 앞 버팀대
    // 등받이 (판 뒤에서 살짝 뒤로 기움): 기둥 둘 · 윗 가로대 · 아래 가로대 · 세로 살 넷
    const bk = new THREE.Group(); bk.position.set(0, 0.38, zb); bk.rotation.x = -0.1; g.add(bk);
    for (const sx of [-1, 1]) { box(0.048, 0.54, 0.048, W, sx * 0.18, 0.27, 0, bk); sphere(0.03, W, sx * 0.18, 0.545, 0, bk, 1, 0.6, 1); }
    box(0.44, 0.08, 0.045, W, 0, 0.47, 0, bk);
    box(0.36, 0.04, 0.035, W, 0, 0.12, 0, bk);
    for (const x of [-0.105, -0.035, 0.035, 0.105]) box(0.034, 0.32, 0.022, W, x, 0.28, 0, bk);
  },

  // ⑮ 화이트 장식 식기장: 아래 닫힌 흰 장 (서랍 둘 · 판 문 둘 · 원목 손잡이) · 조리대 윗면 0.85 (앞쪽 넓게 비움 → 올려놓기)
  //  뒤에 둥근 장식 머리판 (곡선 꼭대기 · 테) · 곡선 옆판 둘 · 작은 선반 (윗면 1.25) 에 고정 소품: 세운 접시 둘 · 작은 곰 인형 둘 · 회녹색 통 (꼭대기 ≈1.74)
  white_deco_cupboard: (g, item) => {
    const [W, SH, WOOD, SAGE] = item?.colors ?? [WD.white, WD.shade, '#c9a26a', '#8a9a8e'];
    const WS = hex(W, -10);
    // 아래 장: 받침 · 몸 · 조리대 (윗면 0.85)
    box(0.88, 0.07, 0.8, SH, 0, 0.035, -0.03, g);
    box(0.92, 0.75, 0.84, W, 0, 0.44, -0.03, g);
    box(0.98, 0.04, 0.93, W, 0, 0.83, 0, g);
    box(0.94, 0.025, 0.02, WS, 0, 0.8, 0.455, g); // 조리대 아래 그늘 줄
    // 서랍 둘 · 판 문 둘 (안쪽 도드라진 판) · 손잡이
    const zf = 0.39;
    for (const s of [-1, 1]) {
      box(0.42, 0.13, 0.025, W, s * 0.225, 0.705, zf + 0.012, g);
      sphere(0.022, WOOD, s * 0.225, 0.705, zf + 0.035, g, 1, 1, 0.7);
      box(0.42, 0.5, 0.025, W, s * 0.225, 0.36, zf + 0.012, g);
      box(0.32, 0.38, 0.014, WS, s * 0.225, 0.36, zf + 0.028, g);
      box(0.28, 0.34, 0.012, W, s * 0.225, 0.36, zf + 0.034, g);
      sphere(0.022, WOOD, s * 0.05, 0.42, zf + 0.05, g, 1, 1, 0.7);
    }
    // 머리판: 곡선 꼭대기 (양 어깨 → 가운데 솟음) · 뒤에 조금 큰 그늘 테 판
    const crown = (k) => {
      const s = new THREE.Shape(), w = 0.44 + k, top = 0.88 + k;
      s.moveTo(-w, 0); s.lineTo(w, 0); s.lineTo(w, 0.52 + k);
      s.bezierCurveTo(w, 0.62 + k, 0.3, 0.6 + k, 0.24, 0.7 + k);
      s.bezierCurveTo(0.18, 0.82 + k, 0.08, top, 0, top);
      s.bezierCurveTo(-0.08, top, -0.18, 0.82 + k, -0.24, 0.7 + k);
      s.bezierCurveTo(-0.3, 0.6 + k, -w, 0.62 + k, -w, 0.52 + k);
      s.closePath(); return s;
    };
    const zb = -0.465;
    plate2d(crown(0.022), 0.012, SH, 0, 0.85, zb - 0.01, g);
    plate2d(crown(0), 0.024, W, 0, 0.85, zb, g);
    // 가운데 꽃 모양 장식 (원목 점 · 흰 꽃잎)
    for (let i = 0; i < 6; i++) { const t = (i / 6) * Math.PI * 2; sphere(0.022, WS, Math.cos(t) * 0.03, 1.6 + Math.sin(t) * 0.03, zb + 0.04, g, 1, 1, 0.5); }
    sphere(0.02, WOOD, 0, 1.6, zb + 0.05, g, 1, 1, 0.6);
    // 곡선 옆판 (아래 깊고 위로 갈수록 얕음)
    const sd = new THREE.Shape();
    sd.moveTo(0, 0); sd.lineTo(0.2, 0); sd.lineTo(0.2, 0.05);
    sd.bezierCurveTo(0.2, 0.22, 0.06, 0.26, 0.07, 0.42); sd.bezierCurveTo(0.075, 0.5, 0.05, 0.56, 0.03, 0.6); sd.lineTo(0, 0.6); sd.closePath();
    for (const s of [-1, 1]) {
      const geo = new THREE.ExtrudeGeometry(sd, { depth: 0.035, bevelEnabled: true, bevelThickness: 0.005, bevelSize: 0.005, bevelSegments: 2, curveSegments: 12 });
      geo.rotateY(-Math.PI / 2); geo.translate(0.0175, 0, 0);
      const m = new THREE.Mesh(geo, toonMat(W)); m.position.set(s * 0.42, 0.85, zb + 0.02); m.castShadow = true; g.add(m);
    }
    // 작은 선반 (윗면 1.25) · 아래 받침 띠
    box(0.84, 0.03, 0.17, W, 0, 1.235, zb + 0.105, g);
    box(0.8, 0.03, 0.02, WS, 0, 1.205, zb + 0.18, g);
    // 선반 위 고정 소품: 세운 접시 둘 (뒤 기댐) · 작은 곰 둘 · 회녹색 통
    const sy = 1.25, iz = zb + 0.09;
    for (const [x, r] of [[-0.25, 0.085], [0.27, 0.075]]) {
      const p = cylinder(r, r, 0.014, W, x, sy + r + 0.004, iz - 0.02, g, 24); p.rotation.x = Math.PI / 2 - 0.2;
      const rim = ring(r * 0.72, 0.006, WOOD, x, sy + r + 0.004, iz - 0.011, g); rim.rotation.x = -0.2;
    }
    const bear = (x, sc) => {
      sphere(0.05 * sc, WOOD, x, sy + 0.045 * sc, iz + 0.02, g, 1, 0.95, 0.85); // 몸
      sphere(0.04 * sc, WOOD, x, sy + 0.12 * sc, iz + 0.025, g); // 머리
      for (const s of [-1, 1]) {
        sphere(0.016 * sc, hex(WOOD, -14), x + s * 0.03 * sc, sy + 0.155 * sc, iz + 0.02, g, 1, 1, 0.7); // 귀
        sphere(0.017 * sc, hex(WOOD, -8), x + s * 0.04 * sc, sy + 0.015 * sc, iz + 0.055, g); // 발
      }
      sphere(0.017 * sc, hex(WOOD, 30), x, sy + 0.112 * sc, iz + 0.06, g, 1, 0.8, 0.7); // 주둥이
    };
    bear(-0.1, 1); bear(0.06, 0.85);
    cylinder(0.04, 0.04, 0.09, SAGE, 0.18, sy + 0.045, iz + 0.01, g, 18);
    cylinder(0.043, 0.043, 0.02, hex(SAGE, -18), 0.18, sy + 0.1, iz + 0.01, g, 18);
    sphere(0.012, hex(SAGE, -30), 0.18, sy + 0.115, iz + 0.01, g);
  },

  // ⑯ 피크닉 바구니: 라탄 상자 (엮은 띠 · 세운 살 · 윗테) · 뒤로 열린 뚜껑 (안쪽 빨강 · 분홍 체크 천 · 흰 접시 · 포크 나이프)
  //  안에 체크 천 · 빨간 사과 셋 · 빵 · 샌드위치 (너비 0.44 · 뚜껑 꼭대기 ≈0.48)
  picnic_basket: (g, item) => {
    const [R, RS, CK, CK2, APPLE] = item?.colors ?? ['#d8b880', '#b8985e', '#c85a50', '#f2d8d0', '#d8403a'];
    const W = 0.42, D = 0.28, H = 0.2, t = 0.02;
    // 몸: 바닥 · 네 벽 (엮은 띠: 줄마다 밝고 어두움 번갈아) · 세운 살 · 윗테
    box(W, 0.02, D, RS, 0, 0.01, 0, g);
    const band = [[], []], n = 5;
    for (let i = 0; i < n; i++) {
      const y = 0.02 + (i + 0.5) * ((H - 0.02) / n), h = (H - 0.02) / n - 0.004, k = i % 2;
      for (const s of [-1, 1]) { band[k].push(boxGeo(W, h, t, 0, y, s * (D / 2 - t / 2))); band[k].push(boxGeo(t, h, D - 2 * t, s * (W / 2 - t / 2), y, 0)); }
    }
    merged(band[0], R, g); merged(band[1], hex(R, -12), g);
    const stake = [];
    for (let i = 0; i < 7; i++) { const x = -W / 2 + 0.04 + i * ((W - 0.08) / 6); for (const s of [-1, 1]) stake.push(boxGeo(0.014, H - 0.02, 0.008, x, H / 2 + 0.01, s * (D / 2 + 0.002))); }
    for (let i = 0; i < 4; i++) { const z = -D / 2 + 0.04 + i * ((D - 0.08) / 3); for (const s of [-1, 1]) stake.push(boxGeo(0.008, H - 0.02, 0.014, s * (W / 2 + 0.002), H / 2 + 0.01, z)); }
    merged(stake, RS, g);
    const rim = [];
    for (const s of [-1, 1]) { rim.push(boxGeo(W + 0.02, 0.026, 0.03, 0, H, s * (D / 2))); rim.push(boxGeo(0.03, 0.026, D, s * (W / 2), H, 0)); }
    merged(rim, hex(R, 10), g);
    box(0.05, 0.05, 0.012, RS, 0, H - 0.03, D / 2 + 0.008, g); // 앞 걸쇠
    // 안: 체크 천 (주름) · 사과 셋 · 빵 · 샌드위치
    box(W - 0.05, 0.03, D - 0.05, CK2, 0, H - 0.03, 0, g);
    sphere(0.06, CK, -0.15, H - 0.005, 0.07, g, 1, 0.45, 1); // 천 끝자락
    for (const [x, z, r] of [[0.04, 0.05, 0.048], [0.12, -0.02, 0.045], [0.14, 0.07, 0.042]]) {
      sphere(r, APPLE, x, H + 0.012, z, g, 1, 0.9, 1);
      bar([x, H + 0.012 + r * 0.8, z], [x + 0.008, H + 0.012 + r * 1.2, z], 0.004, '#7a5a3a', g, 6);
      leaf([x + 0.016, H + 0.012 + r * 1.05, z], [1, 0.6, 0], 0.03, '#7ab85a', g);
    }
    const bread = sphere(0.05, '#e8c890', -0.09, H + 0.015, -0.03, g, 1.6, 0.6, 0.75); bread.rotation.y = 0.5;
    const sw = new THREE.Group(); sw.position.set(-0.07, H + 0.01, 0.07); sw.rotation.set(-0.35, 0.3, 0); g.add(sw);
    box(0.1, 0.014, 0.08, '#f6ead2', 0, 0, 0, sw); box(0.1, 0.012, 0.08, '#9ac070', 0, 0.012, 0, sw); box(0.1, 0.014, 0.08, '#f6ead2', 0, 0.024, 0, sw);
    // 뚜껑: 뒤 윗테에 경첩 · 뒤로 젖혀 섬 (안쪽이 앞을 봄)
    const lid = new THREE.Group(); lid.position.set(0, H + 0.01, -D / 2); lid.rotation.x = -1.72; g.add(lid);
    box(W + 0.02, 0.022, D + 0.01, R, 0, 0, D / 2, lid);
    const lr = [];
    for (let i = 0; i < 6; i++) lr.push(boxGeo(W + 0.024, 0.024, 0.006, 0, 0.002, 0.03 + i * 0.045));
    merged(lr, hex(R, -12), lid);
    // 안쪽 체크 천: 바탕 · 가로세로 빨간 줄 (겹친 곳 진하게 보이게 두 겹)
    box(W - 0.03, 0.006, D - 0.03, CK2, 0, -0.013, D / 2, lid);
    const st = [];
    for (let i = 0; i < 6; i++) st.push(boxGeo(0.026, 0.004, D - 0.03, -W / 2 + 0.045 + i * 0.066, -0.017, D / 2));
    for (let i = 0; i < 4; i++) st.push(boxGeo(W - 0.03, 0.004, 0.026, 0, -0.019, 0.045 + i * 0.064));
    merged(st, toonMat({ color: CK, transparent: true, opacity: 0.75 }), lid);
    // 흰 접시 · 포크 나이프 (엇갈려 끈에 고정)
    cylinder(0.075, 0.07, 0.012, '#fbfaf6', 0, -0.026, D / 2, lid, 28);
    ring(0.055, 0.004, CK, 0, -0.033, D / 2, lid);
    for (const s of [-1, 1]) { const c = box(0.016, 0.008, 0.2, '#dfe4e6', s * 0.0, -0.04, D / 2, lid); c.rotation.y = s * 0.7; }
    box(W - 0.04, 0.006, 0.02, RS, 0, -0.045, D / 2 + 0.06, lid); // 고정 끈
  },

  // ⑰ 쿠키 그릇: 둥근 원목 그릇 (윗테 · 안쪽 그늘) · 둥근 쿠키 수북이 (밝은 버터 쿠키 · 진한 쿠키 · 초코 칩) (너비 0.3 · 높이 ≈0.13)
  cookie_bowl: (g, item) => {
    const [BW, CK, CK2] = item?.colors ?? ['#c9a26a', '#e8c890', '#b8864e'];
    lathe([[0, 0], [0.07, 0], [0.075, 0.008], [0.12, 0.03], [0.148, 0.065], [0.15, 0.075], [0.14, 0.076], [0.134, 0.066], [0.11, 0.035], [0.06, 0.02], [0, 0.02]], BW, 0, 0, 0, g, 36);
    ring(0.145, 0.006, hex(BW, 14), 0, 0.075, 0, g);
    // 쿠키 (같은 원판 · 기울여 쌓음) · 위쪽 쿠키에 초코 칩 (한 덩어리)
    const cGeo = new THREE.CylinderGeometry(0.042, 0.042, 0.016, 20), mats = [toonMat(CK), toonMat(CK2)], chips = [];
    const list = [[0, 0.05, 0, 0, 0], [-0.06, 0.055, -0.04, 1, 1], [0.06, 0.055, -0.035, 0, 2], [-0.07, 0.06, 0.04, 0, 3], [0.065, 0.06, 0.045, 1, 4], [0, 0.06, 0.07, 0, 5], [0, 0.065, -0.075, 1, 6],
      [-0.03, 0.085, 0, 1, 7], [0.035, 0.088, 0.015, 0, 8], [0.005, 0.1, -0.03, 0, 9], [0, 0.112, 0.03, 1, 10]];
    for (const [x, y, z, c, i] of list) {
      const m = new THREE.Mesh(cGeo, mats[c]); m.position.set(x, y, z);
      m.rotation.set((rnd(i) - 0.5) * 0.6 + z * 4, rnd(i, 1) * 3, (rnd(i, 2) - 0.5) * 0.6 - x * 4); g.add(m); m.updateMatrix();
      for (let j = 0; j < 4; j++) {
        const a = (j / 4) * Math.PI * 2 + rnd(i, j), r = 0.012 + rnd(i, j + 5) * 0.016;
        const geo = new THREE.SphereGeometry(0.007, 6, 4); geo.scale(1, 0.6, 1); geo.translate(Math.cos(a) * r, 0.009, Math.sin(a) * r); geo.applyMatrix4(m.matrix); chips.push(geo);
      }
    }
    merged(chips, '#6a4a32', g);
  },

  // ⑱ 유리 저장병: 큰 원통 유리병 (두꺼운 바닥 · 입 테) · 흰 가루 (설탕 · 위 볼록) · 유리 뚜껑 (볼록 · 둥근 꼭지) (지름 0.28 · 높이 0.4)
  glass_storage_jar: (g, item) => {
    const [GL, FILL, KNOB] = item?.colors ?? ['#e6eef0', '#fbf8f2', '#dce4e6'];
    // 안 내용물 먼저
    cylinder(0.126, 0.126, 0.19, FILL, 0, 0.016 + 0.095, 0, g, 28);
    sphere(0.126, FILL, 0, 0.206, 0, g, 1, 0.22, 1);
    // 유리: 바닥 · 몸 · 입 테 · 뚜껑 판 · 볼록 뚜껑
    cylinder(0.138, 0.14, 0.016, glass(GL, 0.5), 0, 0.008, 0, g, 32);
    lathe([[0.14, 0.016], [0.142, 0.06], [0.142, 0.28], [0.135, 0.3], [0.128, 0.3], [0.13, 0.28], [0.13, 0.016]], glass(GL, 0.32), 0, 0, 0, g, 36);
    ring(0.138, 0.007, glass(KNOB, 0.55), 0, 0.3, 0, g);
    cylinder(0.15, 0.15, 0.02, glass(KNOB, 0.45), 0, 0.31, 0, g, 32);
    lathe([[0.135, 0], [0.12, 0.025], [0.08, 0.045], [0.03, 0.052], [0, 0.053]], glass(GL, 0.38), 0, 0.32, 0, g, 32);
    cylinder(0.014, 0.018, 0.02, glass(KNOB, 0.6), 0, 0.378, 0, g, 14);
    sphere(0.026, glass(KNOB, 0.65), 0, 0.398, 0, g, 1, 0.85, 1);
  },

  // ⑲ 푸딩 케이크 스탠드: 흰 케이크 스탠드 (발 · 기둥 + 마디 · 넓은 접시 + 테) · 위 흰 크림 푸딩 케이크 (세로 골 · 가운데 구멍 · 위 크림 흐름) · 꼭대기 초록 잎 둘 (높이 0.31)
  pudding_cake_stand: (g, item) => {
    const [ST, CAKE, SH, LF] = item?.colors ?? ['#f6f2ea', '#fbf6ec', '#e6dcc8', '#7ab85a'];
    lathe([[0, 0], [0.085, 0], [0.087, 0.012], [0.06, 0.024], [0.03, 0.04], [0.02, 0.05], [0, 0.05]], ST, 0, 0, 0, g, 36);
    cylinder(0.018, 0.02, 0.1, ST, 0, 0.1, 0, g, 16);
    sphere(0.03, ST, 0, 0.095, 0, g, 1, 0.6, 1);
    lathe([[0, 0.145], [0.035, 0.145], [0.15, 0.158], [0.17, 0.166], [0.17, 0.172], [0, 0.172]], ST, 0, 0, 0, g, 40);
    ring(0.168, 0.006, ST, 0, 0.171, 0, g);
    // 케이크: 돌림 윤곽 (가운데 구멍) 에 세로 골 (반지름을 cos 로 물결)
    const cy = 0.172;
    const prof = [[0.026, 0.11], [0.04, 0.115], [0.075, 0.118], [0.105, 0.108], [0.122, 0.085], [0.13, 0.04], [0.128, 0.006], [0.12, 0], [0.026, 0]];
    const geo = new THREE.LatheGeometry(prof.map(([r, y]) => V2(r, y)), 72);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i), r = Math.hypot(x, z); if (r < 0.03) continue;
      const k = 1 + 0.06 * Math.cos(Math.atan2(z, x) * 12) * Math.min(1, (r - 0.03) / 0.06);
      pos.setX(i, x * k); pos.setZ(i, z * k);
    }
    geo.computeVertexNormals();
    const cake = new THREE.Mesh(geo, dbl(CAKE)); cake.position.y = cy; g.add(cake);
    ring(0.124, 0.007, SH, 0, cy + 0.006, 0, g); // 아래 둘레 그늘 띠
    // 위 크림 흐름: 구멍 둘레 고리 · 바깥으로 흘러내린 방울
    ring(0.05, 0.016, CAKE, 0, cy + 0.118, 0, g);
    for (let i = 0; i < 8; i++) { const t = (i / 8) * Math.PI * 2 + 0.2; sphere(0.02, CAKE, Math.cos(t) * 0.1, cy + 0.098 - (i % 2) * 0.012, Math.sin(t) * 0.1, g, 1, 1.4, 1); }
    cylinder(0.026, 0.026, 0.004, SH, 0, cy + 0.112, 0, g, 16); // 구멍 안 그늘
    // 꼭대기: 크림 방울 · 초록 잎 둘
    sphere(0.026, CAKE, 0, cy + 0.13, 0, g, 1, 0.8, 1);
    for (const s of [-1, 1]) leaf([s * 0.018, cy + 0.15, 0.004], [s, 0.7, 0.25], 0.045, LF, g);
  },

  // ⑳ 밀크티 잔: 손잡이 없는 키 큰 유리잔 (두꺼운 바닥 · 위로 살짝 벌어짐) · 밀크티 (위 거품) · 주황 빨대 (끝 꺾임) (잔 0.2 · 빨대 끝 ≈0.27)
  milk_tea_glass: (g, item) => {
    const [GL, TEA, STRAW] = item?.colors ?? ['#f2f4f2', '#f2e2c4', '#e8a060'];
    // 안 먼저: 밀크티 · 거품 · 빨대
    cylinder(0.058, 0.05, 0.145, TEA, 0, 0.018 + 0.0725, 0, g, 24);
    cylinder(0.059, 0.059, 0.008, hex(TEA, 14), 0, 0.165, 0, g, 24);
    bar([0.008, 0.03, 0.004], [0.03, 0.23, -0.012], 0.008, STRAW, g, 10);
    bar([0.03, 0.23, -0.012], [0.06, 0.265, -0.016], 0.008, STRAW, g, 10);
    // 유리: 두꺼운 바닥 · 몸 (위로 벌어짐) · 입 테
    cylinder(0.054, 0.055, 0.018, glass(GL, 0.5), 0, 0.009, 0, g, 28);
    lathe([[0.055, 0.0], [0.058, 0.06], [0.066, 0.2], [0.06, 0.2], [0.052, 0.06], [0.05, 0.018]], glass(GL, 0.32), 0, 0, 0, g, 32);
    ring(0.064, 0.004, glass(GL, 0.55), 0, 0.2, 0, g);
  },
};

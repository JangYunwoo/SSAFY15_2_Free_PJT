// 논현 가구 모형 [매다는 장식]: 원목 링 펜던트 · 실버 펜던트 (천장 조명) · 나무 새 모빌 (천장) · 뻐꾸기 시계 · 수채화 액자 (벽) · 사진 액자 (탁상)
//  천장걸이: 천장 받침 (y = CEILING_Y) → 줄 → 물건 · 벽걸이: 뒤가 z = -0.5 벽에 납작 · 조명은 glowMat + halo 로 늘 은은히 켜진 모습
import { THREE, box, sphere, cylinder, toonMat, glowMat, halo, CEILING_Y } from './kit.js';

const UP = new THREE.Vector3(0, 1, 0);
const V = (p) => (p.isVector3 ? p : new THREE.Vector3(...p));
const mixC = (a, b, t) => new THREE.Color(a).lerp(new THREE.Color(b), t).getStyle();

// 두 점 사이 막대 (줄 · 사슬)
function bar(a, b, r, color, parent, seg = 8) {
  const A = V(a), B = V(b), d = B.clone().sub(A);
  const m = cylinder(r, r, d.length(), color, 0, 0, 0, parent, seg);
  m.position.copy(A).add(B).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(UP, d.normalize());
  return m;
}
// 천장 받침 (둥근 판 · 작은 목) · 줄 (위 → 아래 끝 y1)
function ceilingCord(g, x, y1, color, base = color, r = 0.006) {
  const T = CEILING_Y;
  cylinder(0.05, 0.05, 0.022, base, x, T - 0.011, 0, g, 20);
  cylinder(0.016, 0.022, 0.045, base, x, T - 0.044, 0, g, 12);
  bar([x, T - 0.06, 0], [x, y1, 0], r, color, g, 6);
}
// 둘레가 도는 두께 있는 고리 (안 반지름 ri · 바깥 ro · 아래 y0 → 위 y1) — 원목 띠
function band(ri, ro, y0, y1, mat, parent, seg = 40) {
  const pts = [[ri, y0], [ro, y0], [ro, y1], [ri, y1], [ri, y0]].map(([r, y]) => new THREE.Vector2(r, y));
  const m = new THREE.Mesh(new THREE.LatheGeometry(pts, seg), mat); parent.add(m); return m;
}
// 캔버스 무늬 (브라우저에서만 · 아니면 null)
function canvasTex(w, h, draw) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
// 앞(+z)을 보는 판 (그림 · 사진 · 문자판)
function plane(w, h, mat, x, y, z, parent) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); m.position.set(x, y, z); parent.add(m); return m;
}
// 네모 액자 테: 바깥 W × H · 테 굵기 t · 두께 d · 가운데 (x, y, z) — 막대 넷 (모서리 둥근 상자)
function frameBars(W, H, t, d, color, x, y, z, parent) {
  box(W, t, d, color, x, y + (H - t) / 2, z, parent);
  box(W, t, d, color, x, y - (H - t) / 2, z, parent);
  box(t, H - t * 2 + 0.004, d, color, x - (W - t) / 2, y, z, parent);
  box(t, H - t * 2 + 0.004, d, color, x + (W - t) / 2, y, z, parent);
}

// ---------- ㉒ 원목 링 펜던트 ----------
//  굵기 다른 원목 띠 셋을 틈을 두고 쌓음 (위 좁음 · 가운데 넓음 · 아래 중간) · 띠 사이 작은 받침 조각 · 위 뚜껑 · 검은 줄
//  띠 안쪽은 은은히 빛남 (틈 · 아래로 빛) · 가운데 전구 · 아래 끝 2.38 · 위 뚜껑 2.73
function woodRingPendant(g, item) {
  const [WD, SH, CORD, LT] = item?.colors ?? ['#e6c090', '#c9a06a', '#2a2a2e', '#fff0d0'];
  const wood = toonMat(WD), inner = toonMat({ color: LT, emissive: LT, emissiveIntensity: 0.45, side: THREE.BackSide });
  const rings = [[0.17, 2.62, 2.71], [0.27, 2.49, 2.585], [0.22, 2.38, 2.46]];
  for (const [r, y0, y1] of rings) {
    band(r - 0.014, r, y0, y1, wood, g, 48);
    // 안쪽 빛 (먼 쪽 안벽만 보임) · 띠 위아래 가장자리 음영 줄
    const lin = new THREE.Mesh(new THREE.CylinderGeometry(r - 0.016, r - 0.016, y1 - y0 - 0.004, 40, 1, true), inner);
    lin.position.y = (y0 + y1) / 2; g.add(lin);
    band(r - 0.001, r + 0.004, y0, y0 + 0.012, toonMat(SH), g, 48);
  }
  // 위 뚜껑 (가운데 구멍 없는 원판) · 줄 잡이
  cylinder(0.17, 0.17, 0.014, WD, 0, 2.703, 0, g, 40);
  cylinder(0.03, 0.034, 0.045, CORD, 0, 2.735, 0, g, 12);
  ceilingCord(g, 0, 2.75, CORD, CORD, 0.007);
  // 띠 사이 받침 조각 (넷씩 · 틈을 이음)
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2, c = Math.cos(a), s = Math.sin(a);
    box(0.026, 0.05, 0.026, SH, c * 0.155, 2.6, s * 0.155, g);
    box(0.026, 0.05, 0.026, SH, c * 0.21, 2.47, s * 0.21, g);
  }
  // 전구 · 빛 번짐 (은은히)
  sphere(0.07, glowMat(LT, 0.8), 0, 2.5, 0, g, 1, 1.1, 1);
  halo(0.5, LT, 0, 2.5, 0.05, g, 0.22);
  halo(0.22, '#ffffff', 0, 2.42, 0.1, g, 0.12);
}

// ---------- ㉓ 실버 펜던트 ----------
//  넓고 얕은 고깔 금속 갓 (작은 목 · 둥근 어깨 · 아래로 벌어짐 · 끝에 말린 테) · 아래 안쪽이 은은히 빛남 · 갓 아래 끝 2.42 · 지름 0.74
function silverPendant(g, item) {
  const [MT, SH, LT] = item?.colors ?? ['#a8acb0', '#868a90', '#fff0d0'];
  const prof = [[0.37, 2.42], [0.35, 2.445], [0.31, 2.49], [0.25, 2.55], [0.18, 2.61], [0.12, 2.655], [0.09, 2.68], [0.085, 2.7], [0.06, 2.72], [0.05, 2.73]];
  const geo = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 56);
  g.add(new THREE.Mesh(geo, toonMat({ color: MT, side: THREE.FrontSide })));
  // 안쪽: 밝은 빛 (아래에서 보이는 면)
  const inner = new THREE.Mesh(geo, toonMat({ color: LT, emissive: LT, emissiveIntensity: 0.4, side: THREE.BackSide }));
  inner.scale.set(0.985, 1, 0.985); g.add(inner);
  // 말린 테 · 어깨 띠 · 꼭지 (목)
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.37, 0.012, 8, 56), toonMat(SH)); rim.rotation.x = Math.PI / 2; rim.position.y = 2.42; g.add(rim);
  const sh = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.01, 8, 32), toonMat(SH)); sh.rotation.x = Math.PI / 2; sh.position.y = 2.69; g.add(sh);
  cylinder(0.05, 0.055, 0.06, MT, 0, 2.755, 0, g, 20);
  sphere(0.05, MT, 0, 2.785, 0, g, 1, 0.4, 1);
  cylinder(0.018, 0.022, 0.03, SH, 0, 2.81, 0, g, 12);
  ceilingCord(g, 0, 2.82, '#4a4a50', SH, 0.007);
  // 전구 (갓 안) · 빛 번짐 (갓 아래로)
  sphere(0.075, glowMat(LT, 0.85), 0, 2.5, 0, g);
  halo(0.5, LT, 0, 2.4, 0.05, g, 0.2);
  halo(0.24, '#ffffff', 0, 2.42, 0.1, g, 0.12);
}

// ---------- ㉘ 나무 새 모빌 ----------
//  천장에서 줄 하나 → 매듭 → 두 갈래 줄이 몸 앞뒤를 잡음 · 날개를 위로 살짝 펼친 원목 새 (몸 길이 0.53 · 날개 폭 ≈ 0.9) · 몸 ≈ 2.3
//  옆모습 · 펼친 날개가 같이 보이게 비스듬히 (y 축 1.0 돌림)
function wingShape(len, wid) {
  const s = new THREE.Shape();
  s.moveTo(0, -wid * 0.5);
  s.bezierCurveTo(len * 0.35, -wid * 0.6, len * 0.8, -wid * 0.35, len, wid * 0.05);
  s.bezierCurveTo(len * 0.85, wid * 0.4, len * 0.4, wid * 0.55, 0, wid * 0.5);
  s.closePath();
  return s;
}
function woodBirdMobile(g, item) {
  const [WD, SH, STR] = item?.colors ?? ['#c9965e', '#a8784a', '#8a8a90'];
  const BY = 2.3, KN = 2.62, RY = 1.0;
  ceilingCord(g, 0, KN, STR, '#c9c4ba', 0.004);
  sphere(0.012, STR, 0, KN, 0, g);
  const bird = new THREE.Group(); bird.position.set(0, BY, 0); bird.rotation.y = RY; bird.scale.setScalar(1.4); g.add(bird);
  const wood = toonMat(WD), shade = toonMat(SH);
  // 몸: 가운데 볼록 · 앞 (+x) 둥근 머리 · 뒤로 가늘어지는 방추형 (x 축으로 눕힘)
  const prof = [[0, -0.2], [0.02, -0.17], [0.04, -0.1], [0.055, -0.02], [0.056, 0.04], [0.05, 0.1], [0.04, 0.14], [0.025, 0.165], [0, 0.175]];
  const body = new THREE.Mesh(new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 20), wood);
  body.rotation.z = -Math.PI / 2; body.scale.set(1, 1, 0.85); bird.add(body);
  sphere(0.048, WD, 0.13, 0.025, 0, bird, 1, 0.95, 0.85); // 머리 (살짝 위로)
  const beak = cylinder(0.0, 0.02, 0.06, SH, 0.19, 0.02, 0, bird, 10); beak.rotation.z = -Math.PI / 2;
  for (const s of [-1, 1]) sphere(0.009, '#3a2a20', 0.15, 0.04, s * 0.036, bird);
  // 꼬리: 납작한 부채 (뒤 끝 · 살짝 위로)
  const tg = new THREE.Group(); tg.position.set(-0.15, 0.005, 0); tg.rotation.z = -0.22; bird.add(tg);
  const tail = new THREE.Mesh(new THREE.ExtrudeGeometry(wingShape(0.14, 0.09), { depth: 0.008, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 2 }), shade);
  tail.geometry.translate(0, 0, -0.004); tail.rotation.set(-Math.PI / 2, Math.PI, 0); tg.add(tail); // 모양 (길이 x · 폭 y) → 눕혀 뒤 (-x) 로
  // 날개: 몸 가운데에서 양옆 (±z) 으로 · 위로 들림 (이면각) · 끝이 살짝 뒤로 쓸림
  const wgeo = new THREE.ExtrudeGeometry(wingShape(0.34, 0.12), { depth: 0.01, bevelEnabled: true, bevelThickness: 0.005, bevelSize: 0.005, bevelSegments: 2 });
  wgeo.translate(0, 0, -0.005);
  for (const s of [-1, 1]) {
    const pivot = new THREE.Group(); pivot.position.set(0, 0.035, s * 0.02); pivot.rotation.x = -s * 0.42; bird.add(pivot);
    const arm = new THREE.Group(); arm.rotation.y = -s * (Math.PI / 2 + 0.22); pivot.add(arm);
    const w = new THREE.Mesh(wgeo, s > 0 ? wood : toonMat(mixC(WD, SH, 0.35))); w.rotation.x = -Math.PI / 2; arm.add(w); // 판을 눕힘 (길이 x)
  }
  // 줄: 매듭에서 두 갈래 → 몸 앞 · 뒤 (돌린 뒤 자리)
  const c = Math.cos(RY) * 1.4, sn = Math.sin(RY) * 1.4;
  for (const x of [0.09, -0.09]) bar([0, KN, 0], [x * c, BY + 0.06, -x * sn], 0.0035, STR, g, 5);
}

// ---------- ㉗ 뻐꾸기 시계 ----------
//  살구빛 원목 몸통 (폭 0.36 · 높이 0.36) · 앞으로 비어져 나온 뾰족 지붕 (두 판 · 앞 박공) · 흰 문자판 (눈금 · 바늘 · 숫자 없음 · 가운데 y 2.0)
//  아래 좁아지는 추 상자 · 사슬 둘 + 솔방울 추 · 진자 하나 (아래 끝 ≈ 1.38) · 뒤는 벽 (z = -0.5)
function cuckooClock(g, item) {
  const [WD, SH, DL, HD] = item?.colors ?? ['#edb08a', '#d4946e', '#fbf6ee', '#3a3a3e'];
  const ZB = -0.5, D = 0.15, ZC = ZB + D / 2, ZF = ZB + D, CY = 2.0;
  // 몸통 · 앞 테 (살짝 밝게)
  box(0.36, 0.36, D, WD, 0, CY, ZC, g);
  box(0.37, 0.025, D + 0.012, SH, 0, CY - 0.18, ZC + 0.004, g);
  // 지붕: 박공 (삼각 판) · 두 지붕판 (앞뒤 길게 · 처마)
  const gab = new THREE.Shape(); gab.moveTo(-0.2, 0); gab.lineTo(0.2, 0); gab.lineTo(0, 0.2); gab.closePath();
  const gm = new THREE.Mesh(new THREE.ExtrudeGeometry(gab, { depth: D - 0.01, bevelEnabled: false }), toonMat(WD));
  gm.position.set(0, CY + 0.18, ZB + 0.005); g.add(gm);
  const RA = Math.PI / 4;
  for (const s of [-1, 1]) {
    const r = box(0.33, 0.035, D + 0.06, SH, s * 0.126, CY + 0.278, ZB + (D + 0.06) / 2, g);
    r.rotation.z = -s * RA;
  }
  sphere(0.022, SH, 0, CY + 0.18 + 0.235, ZB + D / 2 + 0.02, g, 1, 0.8, 1.6); // 용마루 끝
  // 문자판: 테 · 흰 판 · 눈금 12 (3 · 6 · 9 · 12 는 굵게) · 시침 · 분침 · 가운데 꼭지
  cylinder(0.135, 0.135, 0.016, SH, 0, CY, ZF + 0.004, g, 40).rotation.x = Math.PI / 2;
  cylinder(0.122, 0.122, 0.014, DL, 0, CY, ZF + 0.01, g, 40).rotation.x = Math.PI / 2;
  const tick = toonMat(mixC(DL, HD, 0.45));
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6, big = i % 3 === 0;
    const t = box(big ? 0.012 : 0.008, big ? 0.026 : 0.016, 0.004, tick, Math.sin(a) * 0.098, CY + Math.cos(a) * 0.098, ZF + 0.019, g);
    t.rotation.z = -a;
  }
  const hand = (len, w, ang) => { const h = box(w, len, 0.005, HD, 0, 0, 0, g); h.rotation.z = -ang; h.position.set(Math.sin(ang) * len * 0.4, CY + Math.cos(ang) * len * 0.4, ZF + 0.022); };
  hand(0.07, 0.016, -Math.PI * 0.36); // 시침 (10시쯤)
  hand(0.095, 0.011, Math.PI * 0.74); // 분침 (7시 방향 → 앞 사진처럼 "7" 모양)
  sphere(0.012, HD, 0, CY, ZF + 0.026, g, 1, 1, 0.5);
  // 아래 추 상자: 위 넓고 아래로 좁아지는 육각 판 (앞에서 본 모양) · 두께 0.12
  const pen = new THREE.Shape();
  pen.moveTo(-0.14, 0); pen.lineTo(0.14, 0); pen.lineTo(0.12, -0.13); pen.lineTo(0.05, -0.2); pen.lineTo(-0.05, -0.2); pen.lineTo(-0.12, -0.13); pen.closePath();
  const pm = new THREE.Mesh(new THREE.ExtrudeGeometry(pen, { depth: 0.11, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 2 }), toonMat(WD));
  pm.position.set(0, CY - 0.19, ZB + 0.008); g.add(pm);
  // 사슬 둘 · 솔방울 추 (진한 원목) · 가운데 진자 (막대 · 둥근 추)
  for (const [x, y1] of [[-0.075, 1.48], [0.075, 1.56]]) {
    bar([x, CY - 0.33, ZB + 0.075], [x, y1 + 0.075, ZB + 0.075], 0.0045, HD, g, 5);
    cylinder(0.022, 0.026, 0.13, SH, x, y1, ZB + 0.075, g, 12);
    sphere(0.026, SH, x, y1 - 0.065, ZB + 0.075, g, 1, 0.6, 1);
    cylinder(0.012, 0.012, 0.012, HD, x, y1 + 0.068, ZB + 0.075, g, 8);
  }
  bar([0, CY - 0.36, ZB + 0.06], [0, 1.47, ZB + 0.06], 0.006, SH, g, 6);
  cylinder(0.04, 0.04, 0.016, SH, 0, 1.45, ZB + 0.06, g, 24).rotation.x = Math.PI / 2;
}

// ---------- ㉙ 수채화 풍경 액자 ----------
//  금빛 액자 (0.64 × 0.52 · 가운데 1.9) · 안쪽 얇은 턱 · 흰 바탕에 번진 수채 풍경 (하늘 · 나무 둘 · 작은 집 · 풀밭) · 뒤는 벽
function watercolorTex(PB, GR, SK, RF) {
  return canvasTex(256, 200, (x, w, h) => {
    x.fillStyle = PB; x.fillRect(0, 0, w, h);
    const blob = (cx, cy, rx, ry, c, a) => { x.globalAlpha = a; x.fillStyle = c; x.beginPath(); x.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); x.fill(); };
    // 하늘: 번진 파랑 얼룩
    for (let i = 0; i < 9; i++) blob(40 + i * 24 + (i % 2) * 6, 50 + (i % 3) * 8, 34, 22, SK, 0.22);
    // 먼 언덕 · 풀밭
    for (let i = 0; i < 8; i++) blob(i * 36, 150 + (i % 2) * 6, 50, 26, GR, 0.3);
    blob(128, 186, 160, 30, GR, 0.35);
    // 작은 집: 벽 · 지붕 · 창
    x.globalAlpha = 0.85; x.fillStyle = '#f2ead8'; x.fillRect(132, 108, 50, 40);
    x.fillStyle = RF; x.beginPath(); x.moveTo(126, 110); x.lineTo(157, 84); x.lineTo(188, 110); x.closePath(); x.fill();
    x.fillStyle = 'rgba(150,120,100,0.6)'; x.fillRect(150, 124, 13, 24);
    x.fillStyle = 'rgba(168,200,224,0.9)'; x.fillRect(138, 116, 9, 9);
    // 나무 둘: 줄기 · 번진 잎 덩이
    x.globalAlpha = 0.8; x.fillStyle = '#a88a68'; x.fillRect(66, 100, 7, 52); x.fillRect(206, 112, 6, 40);
    for (let i = 0; i < 6; i++) blob(70 + Math.cos(i) * 18, 82 + Math.sin(i * 2) * 14, 24, 22, GR, 0.42);
    for (let i = 0; i < 5; i++) blob(209 + Math.cos(i * 1.7) * 12, 98 + Math.sin(i * 2.3) * 10, 17, 16, GR, 0.45);
    blob(70, 76, 14, 10, '#c8dca8', 0.5);
    // 꽃 점
    for (let i = 0; i < 10; i++) blob(20 + i * 23, 170 + (i % 3) * 7, 3.5, 3, RF, 0.8);
    x.globalAlpha = 1;
  });
}
function watercolorFrame(g, item) {
  const [FR, PB, GR, SK, RF] = item?.colors ?? ['#d9b25a', '#f6f2e6', '#9ab878', '#a8c8e0', '#e8b898'];
  const ZB = -0.5, CY = 1.9, W = 0.64, H = 0.52, T = 0.06, D = 0.045;
  // 뒤판 · 그림 (안쪽 턱 아래로 살짝 들어감)
  box(W - 0.04, H - 0.04, 0.012, mixC(FR, '#8a6a3a', 0.4), 0, CY, ZB + 0.008, g);
  const tex = watercolorTex(PB, GR, SK, RF);
  plane(W - T * 2 + 0.01, H - T * 2 + 0.01, tex ? toonMat({ map: tex }) : toonMat(PB), 0, CY, ZB + 0.02, g);
  // 테: 바깥 막대 넷 · 안쪽 얇은 턱 (진한 금)
  frameBars(W, H, T, D, FR, 0, CY, ZB + D / 2, g);
  frameBars(W - T * 2 + 0.024, H - T * 2 + 0.024, 0.014, 0.02, mixC(FR, '#8a6a3a', 0.3), 0, CY, ZB + 0.024, g);
  // 바깥 테 앞 가운데 홈 줄 (밝게)
  frameBars(W - 0.03, H - 0.03, 0.008, 0.004, mixC(FR, '#ffffff', 0.2), 0, CY, ZB + D + 0.001, g);
}

// ---------- ㉝ 사진 액자 (탁상) ----------
//  작은 짙은 액자 (0.2 × 0.25) 가 뒤로 살짝 기대 섬 · 흑백 사진 (흐린 사람 모양) · 뒤 받침다리 · 바닥 y = 0 부터 · 꼭대기 ≈ 0.25
function photoTex(P) {
  return canvasTex(96, 128, (x, w, h) => {
    const gr = x.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#d8d8da'); gr.addColorStop(1, P); x.fillStyle = gr; x.fillRect(0, 0, w, h);
    // 흐린 사람 모양 (머리 · 어깨) · 옆 기둥 그림자
    x.fillStyle = 'rgba(58,58,62,0.75)'; x.beginPath(); x.ellipse(48, 46, 15, 17, 0, 0, Math.PI * 2); x.fill();
    x.beginPath(); x.moveTo(16, 128); x.quadraticCurveTo(20, 72, 48, 70); x.quadraticCurveTo(76, 72, 80, 128); x.fill();
    x.fillStyle = 'rgba(90,90,96,0.5)'; x.fillRect(4, 10, 10, 118); x.fillRect(82, 18, 10, 110);
    x.fillStyle = 'rgba(255,255,255,0.25)'; x.fillRect(0, 0, w, 8);
  });
}
function photoFrame(g, item) {
  const [FR, P] = item?.colors ?? ['#3a3a3e', '#8a8a90'];
  const W = 0.2, H = 0.25, T = 0.028, D = 0.022, TILT = 0.2;
  // 앞 아래 모서리를 축으로 뒤로 기욺
  const f = new THREE.Group(); f.position.set(0, 0, 0.03); f.rotation.x = -TILT; g.add(f);
  frameBars(W, H, T, D, FR, 0, H / 2, -D / 2, f);
  const tex = photoTex(P);
  plane(W - T * 2 + 0.006, H - T * 2 + 0.006, tex ? toonMat({ map: tex }) : toonMat(P), 0, H / 2, -D / 2 + 0.002, f);
  box(W - 0.01, H - 0.01, 0.008, mixC(FR, '#000000', 0.15), 0, H / 2, -D + 0.002, f); // 뒤판
  // 받침다리: 뒤판 가운데에서 뒤 아래로 바닥까지
  const top = new THREE.Vector3(0, H * 0.62, -D).applyEuler(f.rotation).add(f.position);
  bar([0, top.y, top.z], [0, 0.006, top.z - 0.1], 0.01, FR, g, 8);
  box(0.05, 0.012, 0.03, FR, 0, 0.006, top.z - 0.1, g);
}

export const HANGING_DECOR_MODELS = {
  wood_ring_pendant: woodRingPendant,
  silver_pendant_lamp: silverPendant,
  wood_bird_mobile: woodBirdMobile,
  cuckoo_clock: cuckooClock,
  watercolor_frame: watercolorFrame,
  photo_frame: photoFrame,
};

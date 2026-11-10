// 논현 가구 6차 [거실 · 생활] 모형: 화이트 라디에이터 · 컬러 포스터 액자 · 세이지 다이얼 전화기 · 올리브 개어 둔 옷 · 패턴 종이 쇼핑백 · 스크랩북 · 화이트 털 슬리퍼
//  좌표: 바닥 가운데 원점 · 정면 +z (kit.js) · 라디에이터 · 액자는 벽걸이 (뒤가 z = -0.5 에 납작) · 라디에이터는 바닥에 서서 벽에 붙음
//  소품 (tabletop) 은 받침 없이 y = 0 부터 · 칸 가운데 작게 · 슬리퍼는 밟고 지나감 (flat)
//  작은 조각 (지느러미 홈 · 털 뭉치 · 쪽지 줄) 은 한 메시로 합침 (메시 수 줄임)
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { THREE, box, sphere, cylinder, toonMat } from './kit.js';

const UP = new THREE.Vector3(0, 1, 0);
const V = (p) => (p.isVector3 ? p : new THREE.Vector3(...p));
const dbl = (c) => toonMat({ color: c, side: THREE.DoubleSide });
// 색 밝기 조절 (#rrggbb, -255..255) · 두 색 섞기
const hex = (h, d) => { const n = parseInt(h.slice(1), 16), c = (v) => Math.max(0, Math.min(255, v + d)); return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => c(v).toString(16).padStart(2, '0')).join('')}`; };
const mix = (a, b, t) => `#${new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString()}`;
// 결정적 난수 (매번 같은 모양)
const rnd = (i, k = 0) => { const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };

// 두 점 사이 막대 (관 · 손잡이)
function bar(a, b, r, color, parent, seg = 10) {
  const A = V(a), B = V(b), d = B.clone().sub(A);
  const m = cylinder(r, r, d.length(), color, 0, 0, 0, parent, seg);
  m.position.copy(A).add(B).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(UP, d.normalize());
  return m;
}
// 곡선 관 (끈 · 전화선)
function tube(pts, r, color, parent, seg = 40, rseg = 6) {
  const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(V)), seg, r, rseg, false), typeof color === 'string' ? toonMat(color) : color);
  parent.add(m); return m;
}
// 같은 색 조각 여럿 → 한 메시
function merged(geos, color, parent) {
  const m = new THREE.Mesh(mergeGeometries(geos), typeof color === 'string' ? toonMat(color) : color);
  parent.add(m); return m;
}
// 조각 도형: 상자 · 구 · 원기둥 (자리 · 회전 적용)
const bGeo = (w, h, d, x, y, z, ry = 0) => { const geo = new THREE.BoxGeometry(w, h, d); if (ry) geo.rotateY(ry); geo.translate(x, y, z); return geo; };
const sGeo = (r, x, y, z, sx = 1, sy = 1, sz = 1, seg = 8) => { const geo = new THREE.SphereGeometry(r, seg, Math.max(4, seg - 2)); geo.scale(sx, sy, sz); geo.translate(x, y, z); return geo; };
const cGeo = (r, h, x, y, z, rx = 0, rz = 0, seg = 12) => { const geo = new THREE.CylinderGeometry(r, r, h, seg); if (rx) geo.rotateX(rx); if (rz) geo.rotateZ(rz); geo.translate(x, y, z); return geo; };
// 둥근 모서리 상자 (반지름 r) 메시
function soft(w, h, d, r, color, x, y, z, parent, seg = 3) {
  const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, seg, r), typeof color === 'string' ? toonMat(color) : color);
  m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m;
}
// 캔버스 그림 → 질감 (포스터 · 쇼핑백 무늬)
function canvasTex(w, h, draw) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
// 앞(+z)을 보는 판 (그림 · 무늬)
function plane(w, h, mat, x, y, z, parent) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); m.position.set(x, y, z); parent.add(m); return m;
}

// ---------- ① 화이트 라디에이터 ----------
//  바닥에 서서 벽에 붙음 (뒤 z = -0.5 · 깊이 ≈0.15) · 둥근 끝 세로 지느러미 열 · 위아래 가로 연결관 · 짧은 발 둘 · 오른쪽 아래 밸브 손잡이 + 바닥 관 · 높이 ≈0.73 · 폭 ≈0.8
function whiteRadiator(g, item) {
  const [W, SH] = item?.colors ?? ['#f6f4ee', '#d8d4ca'];
  const ZB = -0.5, zc = ZB + 0.08, N = 10, P = 0.078, FW = 0.058, FD = 0.12, Y0 = 0.11, Y1 = 0.7;
  const xs = Array.from({ length: N }, (_, i) => (i - (N - 1) / 2) * P);
  // 연결관 (지느러미 사이로 보임 · 조금 그늘)
  for (const y of [Y0 + 0.04, Y1 - 0.04]) bar([xs[0] - 0.02, y, zc - 0.01], [xs[N - 1] + 0.02, y, zc - 0.01], 0.024, hex(SH, 6), g, 12);
  // 지느러미: 둥근 상자 몸 + 위아래 둥근 끝 (z 방향 원기둥) → 한 메시 · 앞 가운데 홈 줄 (그늘)
  const fins = [], caps = [], grooves = [];
  for (const x of xs) {
    fins.push(new RoundedBoxGeometry(FW, Y1 - Y0, FD, 2, 0.02).translate(x, (Y0 + Y1) / 2, zc));
    for (const y of [Y0, Y1]) caps.push(cGeo(FW / 2, FD - 0.008, x, y, zc, Math.PI / 2, 0, 16));
    grooves.push(bGeo(0.008, Y1 - Y0 - 0.06, 0.004, x, (Y0 + Y1) / 2, zc + FD / 2 + 0.001));
  }
  merged(fins, W, g).castShadow = true; merged(caps, W, g); merged(grooves, hex(SH, -6), g);
  // 지느러미 위아래 띠 (살짝 볼록한 가로 줄)
  const bands = [];
  for (const x of xs) for (const y of [Y0 + 0.075, Y1 - 0.075]) bands.push(bGeo(FW + 0.006, 0.014, FD + 0.006, x, y, zc));
  merged(bands, hex(W, -8), g);
  // 발 둘 (양 끝 둘째 지느러미 아래)
  for (const x of [xs[1], xs[N - 2]]) { box(0.05, 0.09, 0.11, SH, x, 0.045, zc, g); box(0.07, 0.018, 0.13, hex(SH, -10), x, 0.009, zc, g); }
  // 오른쪽 아래 밸브: 옆으로 나온 관 → 밸브 몸 → 손잡이 (가로 원판 · 둥근 꼭지) · 바닥으로 내려가는 관
  const vx = xs[N - 1] + 0.065;
  bar([xs[N - 1], Y0 + 0.04, zc + 0.01], [vx, Y0 + 0.04, zc + 0.01], 0.016, SH, g, 12);
  sphere(0.024, W, vx, Y0 + 0.04, zc + 0.01, g);
  bar([vx, 0, zc + 0.01], [vx, Y0 + 0.04, zc + 0.01], 0.014, SH, g, 12);
  bar([vx, Y0 + 0.04, zc + 0.01], [vx, Y0 + 0.1, zc + 0.01], 0.01, SH, g, 10);
  cylinder(0.034, 0.034, 0.022, W, vx, Y0 + 0.11, zc + 0.01, g, 18);
  sphere(0.016, hex(W, 6), vx, Y0 + 0.125, zc + 0.01, g, 1, 0.7, 1);
  // 왼쪽 위 공기빼기 꼭지 (작은 관 · 끝)
  bar([xs[0], Y1 - 0.04, zc + 0.01], [xs[0] - 0.05, Y1 - 0.04, zc + 0.01], 0.011, SH, g, 10);
  cylinder(0.016, 0.016, 0.012, hex(SH, -16), xs[0] - 0.055, Y1 - 0.04, zc + 0.01, g, 12).rotation.z = Math.PI / 2;
  // 벽 받침 쇠 (뒤 · 위 연결관 양쪽)
  for (const x of [xs[2], xs[N - 3]]) box(0.03, 0.04, 0.05, SH, x, Y1 - 0.04, ZB + 0.025, g);
}

// ---------- ② 컬러 포스터 액자 ----------
//  옅은 원목 액자 (세로 0.55 × 0.75 · 가운데 1.5) · 흰 여백 판 · 알록달록 소박한 그림 (해 · 구름 · 언덕 · 작은 집 · 꽃) · 글자 없음 · 뒤는 벽
function posterTex(OR, BL, YE, GR) {
  return canvasTex(220, 300, (x, w, h) => {
    const P = mix('#fbf6ea', '#ffffff', 0.2);
    x.fillStyle = P; x.fillRect(0, 0, w, h);
    // 하늘 (위 옅은 파랑 → 아래 더 옅게)
    const sk = x.createLinearGradient(0, 0, 0, 190); sk.addColorStop(0, mix(BL, '#ffffff', 0.15)); sk.addColorStop(1, mix(BL, '#ffffff', 0.55));
    x.fillStyle = sk; x.fillRect(0, 0, w, 200);
    // 해: 둥근 해 · 짧은 빛살
    x.fillStyle = YE; x.beginPath(); x.arc(160, 62, 30, 0, Math.PI * 2); x.fill();
    x.strokeStyle = YE; x.lineWidth = 6; x.lineCap = 'round';
    for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; x.beginPath(); x.moveTo(160 + Math.cos(a) * 38, 62 + Math.sin(a) * 38); x.lineTo(160 + Math.cos(a) * 50, 62 + Math.sin(a) * 50); x.stroke(); }
    // 구름 둘
    x.fillStyle = '#ffffff';
    for (const [cx, cy, k] of [[52, 52, 1], [96, 104, 0.75]]) for (const [dx, dy, r] of [[-16, 4, 14], [0, -4, 18], [17, 4, 13]]) { x.beginPath(); x.arc(cx + dx * k, cy + dy * k, r * k, 0, Math.PI * 2); x.fill(); }
    // 언덕: 뒤 (옅은 초록) · 앞 (초록)
    x.fillStyle = mix(GR, '#ffffff', 0.35); x.beginPath(); x.moveTo(0, 190); x.quadraticCurveTo(70, 130, 150, 176); x.quadraticCurveTo(190, 160, 220, 168); x.lineTo(220, 300); x.lineTo(0, 300); x.fill();
    x.fillStyle = GR; x.beginPath(); x.moveTo(0, 222); x.quadraticCurveTo(110, 170, 220, 214); x.lineTo(220, 300); x.lineTo(0, 300); x.fill();
    // 작은 집: 벽 (주황) · 지붕 (짙은 주황) · 문 · 창 (파랑)
    x.fillStyle = mix(OR, '#ffffff', 0.25); x.fillRect(48, 160, 58, 44);
    x.fillStyle = mix(OR, '#a04a2a', 0.35); x.beginPath(); x.moveTo(40, 162); x.lineTo(77, 128); x.lineTo(114, 162); x.closePath(); x.fill();
    x.fillStyle = mix(OR, '#6a3a20', 0.45); x.fillRect(70, 178, 14, 26);
    x.fillStyle = BL; x.fillRect(54, 170, 11, 11); x.fillRect(90, 170, 11, 11);
    // 나무 하나 (오른쪽 언덕)
    x.fillStyle = '#a88060'; x.fillRect(170, 168, 7, 30);
    x.fillStyle = mix(GR, '#3a5a3a', 0.3); x.beginPath(); x.arc(173, 158, 20, 0, Math.PI * 2); x.fill();
    // 앞 꽃: 줄기 · 둥근 꽃 (주황 · 노랑 · 파랑 번갈아)
    const fc = [OR, YE, BL, OR, YE, OR, BL, YE];
    for (let i = 0; i < 8; i++) {
      const fx = 16 + i * 27, fy = 248 + (i % 3) * 12;
      x.strokeStyle = mix(GR, '#3a5a3a', 0.4); x.lineWidth = 3; x.beginPath(); x.moveTo(fx, fy); x.lineTo(fx, fy + 30); x.stroke();
      x.fillStyle = fc[i];
      for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2; x.beginPath(); x.arc(fx + Math.cos(a) * 6, fy + Math.sin(a) * 6, 5.5, 0, Math.PI * 2); x.fill(); }
      x.fillStyle = '#fff4d0'; x.beginPath(); x.arc(fx, fy, 4, 0, Math.PI * 2); x.fill();
    }
  });
}
function colorPosterFrame(g, item) {
  const [FR, OR, BL, YE, GR] = item?.colors ?? ['#d8a870', '#e8a060', '#7ea8c8', '#e8c04a', '#8ea878'];
  const ZB = -0.5, CY = 1.5, W = 0.55, H = 0.75, T = 0.045, D = 0.035;
  // 뒤판 · 흰 여백 판 · 그림
  box(W - 0.02, H - 0.02, 0.01, hex(FR, -40), 0, CY, ZB + 0.006, g);
  box(W - T * 2 + 0.01, H - T * 2 + 0.01, 0.008, '#f8f4ea', 0, CY, ZB + 0.014, g);
  const tex = posterTex(OR, BL, YE, GR);
  plane(W - T * 2 - 0.07, H - T * 2 - 0.07, tex ? toonMat({ map: tex }) : toonMat(BL), 0, CY, ZB + 0.0185, g);
  // 테: 막대 넷 (모서리 둥근 상자) · 안쪽 얇은 턱 (그늘) · 앞 밝은 줄
  const bars = (w, h, t) => [[w, t, 0, CY + (h - t) / 2], [w, t, 0, CY - (h - t) / 2], [t, h - t * 2 + 0.004, -(w - t) / 2, CY], [t, h - t * 2 + 0.004, (w - t) / 2, CY]];
  for (const [bw, bh, bx, by] of bars(W, H, T)) box(bw, bh, D, FR, bx, by, ZB + D / 2, g);
  merged(bars(W - T * 2 + 0.016, H - T * 2 + 0.016, 0.01).map(([bw, bh, bx, by]) => bGeo(bw, bh, 0.022, bx, by, ZB + 0.022)), hex(FR, -26), g);
  merged(bars(W - 0.026, H - 0.026, 0.006).map(([bw, bh, bx, by]) => bGeo(bw, bh, 0.003, bx, by, ZB + D + 0.001)), hex(FR, 22), g);
}

// ---------- ③ 세이지 다이얼 전화기 (소품) ----------
//  둥근 몸통 (옆에서 본 꼴: 앞이 비스듬히 누운 면 · 뒤 둥근 등) · 납작한 받침 · 앞 비탈에 다이얼 (구멍 열 · 가운데 단추 · 손가락 멈춤쇠)
//  위에 수화기 (손잡이 + 양 끝 컵) · 받침 갈퀴 둘 · 수화기 → 몸통 옆 꼬인 전화선 · 폭 ≈0.33 · 높이 ≈0.23
function sageDialPhone(g, item) {
  const [B, SH, DL] = item?.colors ?? ['#a8bc98', '#86a076', '#e6ece0'];
  const BW = 0.22, BV = 0.014;
  // 받침 (조금 짙게)
  soft(0.29, 0.03, 0.24, 0.012, SH, 0, 0.015, 0.005, g);
  // 몸통: 옆 윤곽 (z, y) 을 폭 BW 로 밀어냄 → 둥근 모서리
  const sh = new THREE.Shape();
  sh.moveTo(-0.09, 0.028); sh.lineTo(0.098, 0.028); sh.lineTo(0.095, 0.058);
  sh.lineTo(0.025, 0.152); sh.quadraticCurveTo(0.012, 0.166, -0.01, 0.166); sh.lineTo(-0.055, 0.166);
  sh.quadraticCurveTo(-0.09, 0.164, -0.094, 0.12); sh.closePath();
  const bg = new THREE.ExtrudeGeometry(sh, { depth: BW, bevelEnabled: true, bevelThickness: BV, bevelSize: BV, bevelSegments: 4, curveSegments: 10 });
  bg.rotateY(-Math.PI / 2); bg.translate(BW / 2, 0, 0);
  const body = new THREE.Mesh(bg, toonMat(B)); body.castShadow = true; g.add(body);
  // 다이얼: 앞 비탈 (0.095, 0.058) → (0.025, 0.152) 가운데 · 비탈 수직 방향으로 눕힌 판
  const nz = 0.094, ny = 0.07, nl = Math.hypot(nz, ny), n = [ny / nl, nz / nl]; // 바깥 방향 (z, y)
  const dc = new THREE.Group();
  dc.position.set(0, 0.105 + n[1] * (BV + 0.002), 0.06 + n[0] * (BV + 0.002)); dc.rotation.x = Math.atan2(n[0], n[1]); g.add(dc);
  cylinder(0.056, 0.058, 0.008, hex(B, -14), 0, 0.002, 0, dc, 28); // 다이얼 바깥 턱
  cylinder(0.05, 0.05, 0.01, DL, 0, 0.008, 0, dc, 28);
  // 손가락 구멍 열 (위 왼쪽 → 시계 방향 · 오른 아래는 비움) → 한 메시
  const holes = [], rims = [];
  for (let i = 0; i < 10; i++) {
    const a = -2.5 + i * 0.47, hx = Math.cos(a) * 0.034, hz = Math.sin(a) * 0.034;
    holes.push(cGeo(0.0085, 0.004, hx, 0.012, hz, 0, 0, 12));
    rims.push(new THREE.TorusGeometry(0.0088, 0.0018, 4, 14).rotateX(Math.PI / 2).translate(hx, 0.0135, hz));
  }
  merged(holes, mix(SH, '#3a4a34', 0.35), dc); merged(rims, hex(DL, -26), dc);
  cylinder(0.017, 0.017, 0.008, B, 0, 0.016, 0, dc, 20); // 가운데 단추
  sphere(0.012, hex(B, 18), 0, 0.02, 0, dc, 1, 0.35, 1);
  box(0.006, 0.006, 0.022, '#c8ccc4', Math.cos(2.2) * 0.046, 0.016, Math.sin(2.2) * 0.046, dc).rotation.y = -2.2; // 멈춤쇠
  // 받침 갈퀴 둘 (몸통 위 양쪽 · 수화기 놓는 자리)
  const TOP = 0.166 + BV;
  for (const s of [-1, 1]) { soft(0.04, 0.03, 0.05, 0.012, B, s * 0.075, TOP + 0.008, -0.03, g); }
  // 수화기: 둥근 손잡이 (살짝 휨) · 양 끝 컵 (아래로 볼록 · 위 납작) · 귀 · 입 구멍 판
  const HY = TOP + 0.045, HZ = -0.03;
  tube([[-0.12, HY - 0.012, HZ], [-0.06, HY + 0.004, HZ], [0, HY + 0.008, HZ], [0.06, HY + 0.004, HZ], [0.12, HY - 0.012, HZ]], 0.021, B, g, 24, 10);
  for (const s of [-1, 1]) {
    const cx = s * 0.135;
    sphere(0.04, B, cx, HY - 0.024, HZ, g, 1, 0.62, 1);
    cylinder(0.04, 0.034, 0.03, B, cx, HY - 0.016, HZ, g, 20);
    cylinder(0.03, 0.03, 0.004, hex(B, -10), cx, HY - 0.044, HZ, g, 18);
    sphere(0.034, hex(B, 8), cx, HY, HZ, g, 1, 0.3, 1);
  }
  // 꼬인 전화선: 왼쪽 컵 아래 → 몸통 왼쪽 옆으로 늘어진 길 + 그 둘레 나선
  const path = new THREE.CatmullRomCurve3([[-0.155, HY - 0.05, HZ + 0.01], [-0.17, 0.11, 0.03], [-0.165, 0.035, 0.07], [-0.145, 0.03, 0.02], [-0.13, 0.06, -0.04]].map(V));
  const NS = 260, fr = path.computeFrenetFrames(NS, false), pts = [];
  for (let i = 0; i <= NS; i++) {
    const p = path.getPointAt(i / NS), a = i * 0.62;
    pts.push(p.add(fr.normals[i].clone().multiplyScalar(Math.cos(a) * 0.0075)).add(fr.binormals[i].clone().multiplyScalar(Math.sin(a) * 0.0075)));
  }
  tube(pts, 0.0026, hex(B, -6), g, 520, 5);
}

// ---------- ④ 올리브 개어 둔 옷 (소품) ----------
//  개어 쌓은 옷 넷 (아래 올리브 · 베이지 · 옅은 베이지 · 위 올리브 니트) · 층마다 조금씩 어긋남
//  층 = 아래 판 + 접어 올린 윗판 (앞 · 옆 턱이 보임) · 윗면 소매 접힌 줄 · 맨 위 니트는 목 둘레 (파인 목 · 테) · 가운데 잎 무늬 · 높이 ≈0.2
function oliveFoldedClothes(g, item) {
  const [OL, BE, LB, SH] = item?.colors ?? ['#7e7a54', '#a8a27a', '#c8bc98', '#5e5a3e'];
  const layers = [[OL, 0.36, 0.05], [BE, 0.35, 0.048], [LB, 0.342, 0.048], [OL, 0.336, 0.054]];
  let y = 0;
  layers.forEach(([C, w, h], i) => {
    const d = 0.26, L = new THREE.Group(), top = i === layers.length - 1;
    L.position.set((rnd(i, 1) - 0.5) * 0.03, y, (rnd(i, 2) - 0.5) * 0.02); L.rotation.y = (rnd(i, 3) - 0.5) * 0.1; g.add(L);
    // 아래 판 (살짝 짙게) · 접어 올린 윗판 (조금 작고 앞으로)
    soft(w, h * 0.56, d, h * 0.22, hex(C, -10), 0, h * 0.28, 0, L, 3);
    soft(w - 0.026, h * 0.56, d - 0.022, h * 0.24, C, 0, h * 0.72, 0.006, L, 3);
    // 윗면 소매 접힌 줄 (옅은 그늘) · 앞 접힘 틈
    const ln = [bGeo(w - 0.06, 0.003, 0.003, 0, h * 0.47, d / 2 - 0.004)];
    for (const s of [-1, 1]) ln.push(bGeo(0.006, 0.002, d - 0.08, s * (w * 0.27), h + 0.0005, 0.01));
    merged(ln, mix(C, SH, 0.45), L);
    if (top) {
      // 파인 목 (뒤 가장자리 반원 그늘) · 목 둘레 테 (앞으로 볼록)
      const nk = new THREE.Mesh(new THREE.CircleGeometry(0.044, 18, Math.PI, Math.PI), toonMat(mix(C, SH, 0.75)));
      nk.rotation.x = -Math.PI / 2; nk.position.set(0, h + 0.0012, -d / 2 + 0.016); L.add(nk);
      const col = new THREE.Mesh(new THREE.TorusGeometry(0.046, 0.009, 8, 22, Math.PI), toonMat(hex(C, 12)));
      col.rotation.x = Math.PI / 2; col.scale.set(1, 1, 0.6); col.position.set(0, h, -d / 2 + 0.016); L.add(col);
      // 가운데 잎 무늬 (줄기 하나 · 잎 다섯)
      box(0.004, 0.002, 0.07, BE, 0, h + 0.001, 0.035, L);
      const lf = [];
      for (let k = 0; k < 5; k++) {
        const s = k === 4 ? 0 : k % 2 ? 1 : -1, lg = sGeo(0.016, 0, 0, 0, 0.45, 0.15, 1, 8);
        lg.rotateY(s * 0.8); lg.translate(s * 0.012, h + 0.0015, 0.065 - Math.floor(k / 2) * 0.026 - (k === 4 ? 0.02 : 0));
        lf.push(lg);
      }
      merged(lf, LB, L);
    }
    y += h - 0.003;
  });
}

// ---------- ⑤ 패턴 종이 쇼핑백 (소품) ----------
//  크라프트 종이 쇼핑백 (폭 0.28 · 깊이 0.13 · 높이 0.34) · 앞뒤 세로 잎 넝쿨 무늬 · 위 접어 넘긴 띠 · 옆 세로 접힘 · 열린 입 (안 그늘) · 끈 손잡이 둘 (앞 · 뒤) · 살짝 비스듬히 · 손잡이 꼭대기 ≈0.47
function bagTex(PA, P1, P2) {
  return canvasTex(140, 170, (x, w, h) => {
    x.fillStyle = PA; x.fillRect(0, 0, w, h);
    // 세로 띠: 넝쿨 (줄기 · 잎 쌍) 과 점 레이스를 번갈아
    for (let c = 0; c < 4; c++) {
      const cx = 18 + c * 35;
      if (c % 2 === 0) {
        x.strokeStyle = P2; x.lineWidth = 2.5; x.beginPath(); x.moveTo(cx, 0); x.lineTo(cx, h); x.stroke();
        x.fillStyle = P2;
        for (let y = 6; y < h; y += 16) for (const s of [-1, 1]) { x.save(); x.translate(cx + s * 6, y + (s > 0 ? 8 : 0)); x.rotate(s * 0.7); x.beginPath(); x.ellipse(0, 0, 7.5, 3.6, 0, 0, Math.PI * 2); x.fill(); x.restore(); }
      } else {
        x.fillStyle = P1;
        for (let y = 4; y < h; y += 12) { x.beginPath(); x.arc(cx, y, 4.2, 0, Math.PI * 2); x.fill(); for (const s of [-1, 1]) { x.beginPath(); x.arc(cx + s * 8, y + 6, 2.4, 0, Math.PI * 2); x.fill(); } }
        x.strokeStyle = P1; x.lineWidth = 1.5; for (const s of [-1, 1]) { x.beginPath(); x.moveTo(cx + s * 13, 0); x.lineTo(cx + s * 13, h); x.stroke(); }
      }
    }
  });
}
function patternPaperShoppingBag(g, item) {
  const [PA, P1, P2, HD] = item?.colors ?? ['#e2d2b2', '#c8b490', '#8ea878', '#c9a26a'];
  const W = 0.28, D = 0.13, H = 0.34, BD = 0.045;
  const b = new THREE.Group(); b.rotation.y = -0.22; g.add(b);
  // 몸통 (윗면은 안 보이게 살짝 아래) · 앞뒤 무늬 판 (위 띠 아래만)
  box(W, H, D, PA, 0, H / 2, 0, b);
  const tex = bagTex(PA, P1, P2);
  for (const s of [-1, 1]) {
    const p = plane(W - 0.012, H - BD - 0.012, tex ? toonMat({ map: tex }) : toonMat(P1), 0, (H - BD) / 2 + 0.002, s * (D / 2 + 0.0015), b);
    if (s < 0) p.rotation.y = Math.PI;
    // 위 접어 넘긴 띠 (살짝 도드라짐) · 띠 아래 그늘 줄
    box(W + 0.002, BD, 0.004, hex(PA, 6), 0, H - BD / 2, s * (D / 2 + 0.002), b);
    box(W - 0.01, 0.004, 0.003, hex(PA, -26), 0, H - BD - 0.002, s * (D / 2 + 0.0025), b);
  }
  // 옆 세로 접힘 (V 홈) · 아래 접힘 줄
  for (const s of [-1, 1]) { box(0.004, H - 0.03, 0.006, hex(PA, -34), s * (W / 2 + 0.001), H / 2 + 0.01, 0, b); box(0.004, 0.004, D - 0.02, hex(PA, -22), s * (W / 2 + 0.001), 0.04, 0, b); }
  // 열린 입: 안 그늘 · 앞뒤 테 (얇은 벽 윗선)
  box(W - 0.014, 0.004, D - 0.014, hex(PA, -70), 0, H + 0.0005, 0, b);
  for (const s of [-1, 1]) box(W, 0.006, 0.008, hex(PA, 10), 0, H, s * (D / 2 - 0.003), b);
  // 끈 손잡이 둘: 위 띠 구멍 둘에서 위로 둥글게 · 구멍 테 (짙게)
  for (const s of [-1, 1]) {
    const z = s * (D / 2 + 0.006), hx = 0.055, hy = H - 0.022;
    tube([[-hx, hy, z], [-hx - 0.006, H + 0.05, z + s * 0.004], [-0.03, H + 0.115, z + s * 0.006], [0.03, H + 0.115, z + s * 0.006], [hx + 0.006, H + 0.05, z + s * 0.004], [hx, hy, z]], 0.0065, HD, b, 30, 7);
    for (const x of [-hx, hx]) { cylinder(0.011, 0.011, 0.004, hex(PA, -60), x, hy, z - s * 0.003, b, 14).rotation.x = Math.PI / 2; sphere(0.009, hex(HD, -10), x, hy, z, b); }
  }
}

// ---------- ⑥ 스크랩북 (소품) ----------
//  펼쳐 눕힌 앨범 (높이 ≈0.04 · 폭 0.46): 세이지 표지 (가장자리 보임) · 양쪽 종이 장 (가운데 골 그늘) · 흰 테 사진 (갈색 · 하늘색) · 쪽지 줄 · 마스킹 테이프 · 잎 스티커 · 가름끈
function scrapbook(g, item) {
  const [CV, PP, PH1, PH2, NL] = item?.colors ?? ['#8ea87a', '#f6f2e6', '#c8a070', '#a8c0d0', '#3a3a3e'];
  const CW = 0.46, CD = 0.32, CT = 0.012;
  // 표지 둘 (양쪽 · 가운데 등 살짝 낮게) · 등
  for (const s of [-1, 1]) { const c = box(CW / 2 - 0.004, CT, CD, CV, s * (CW / 4 + 0.002), CT / 2, 0, g); c.rotation.z = s * 0.02; }
  cylinder(0.012, 0.012, CD - 0.004, hex(CV, -16), 0, 0.006, 0, g, 12).rotation.x = Math.PI / 2;
  // 종이 장 덩이 (양쪽 · 등 쪽이 살짝 낮음) → 윗면 ≈0.036
  const PT = 0.022, Y = CT + PT / 2 + 0.002;
  const pages = [];
  for (const s of [-1, 1]) {
    const pg = new THREE.Group(); pg.position.set(s * 0.108, 0, 0); pg.rotation.z = s * 0.035; g.add(pg);
    box(0.2, PT, CD - 0.024, PP, 0, Y, 0, pg);
    // 종이 결 (옆 · 앞 줄) · 등 쪽 그늘
    box(0.196, 0.003, 0.002, hex(PP, -26), 0, Y - 0.002, (CD - 0.024) / 2 + 0.0005, pg);
    box(0.014, 0.0015, CD - 0.03, hex(PP, -18), -s * 0.093, Y + PT / 2 + 0.0004, 0, pg);
    pages.push(pg);
  }
  const TOP = Y + PT / 2 + 0.0008;
  // 사진: 흰 테 + 사진 (안 위쪽 하늘 · 아래 짙게) · (x, z, 폭, 높이, 각, 색)
  const photo = (pg, x, z, w, d, a, C) => {
    const p = new THREE.Group(); p.position.set(x, TOP, z); p.rotation.y = a; pg.add(p);
    box(w, 0.002, d, '#fdfbf6', 0, 0, 0, p);
    box(w - 0.014, 0.0024, d * 0.62, C, 0, 0.0004, -d * 0.1, p);
    box(w - 0.014, 0.0026, d * 0.2, hex(C, -30), 0, 0.0006, d * 0.12, p);
    sphere(0.008, mix(C, '#ffffff', 0.5), -w * 0.18, 0.001, -d * 0.18, p, 1, 0.2, 1);
  };
  const [L, R] = pages;
  photo(L, -0.02, -0.06, 0.1, 0.09, 0.12, PH1);
  photo(L, 0.035, 0.07, 0.08, 0.07, -0.18, PH2);
  photo(R, 0.02, -0.055, 0.12, 0.1, -0.06, PH2);
  photo(R, -0.04, 0.08, 0.06, 0.06, 0.2, PH1);
  // 쪽지 줄 (짙은 글씨 줄 · 한 메시) · 마스킹 테이프 (옅은 주황) · 잎 스티커 (세이지)
  const nl = [];
  for (let k = 0; k < 3; k++) nl.push(bGeo(0.055 - k * 0.01, 0.0012, 0.0035, -0.05 + (k === 2 ? -0.005 : 0), 0, 0.03 + k * 0.016));
  for (let k = 0; k < 4; k++) nl.push(bGeo(0.07 - (k % 2) * 0.016, 0.0012, 0.0035, 0.045, 0, 0.04 + k * 0.016));
  const NLm = mergeGeometries(nl);
  const nlL = new THREE.Mesh(NLm, toonMat(NL)); nlL.position.set(0.01, TOP + 0.0008, -0.01); L.add(nlL);
  const nlR = new THREE.Mesh(NLm, toonMat(NL)); nlR.position.set(0.0, TOP + 0.0008, 0.0); nlR.scale.set(-1, 1, 1); R.add(nlR);
  box(0.04, 0.002, 0.014, rgbaTape(PH1), -0.02, TOP + 0.0016, -0.104, L).rotation.y = 0.3;
  box(0.036, 0.002, 0.014, rgbaTape(PH1), 0.07, TOP + 0.0016, -0.1, R).rotation.y = -0.4;
  for (const [x, z, a] of [[0.06, 0.07, 0.6], [0.072, 0.095, -0.4]]) { const l = sphere(0.016, CV, x, TOP + 0.0008, z, R, 0.45, 0.1, 1); l.rotation.y = a; }
  sphere(0.012, hex(CV, -20), -0.065, TOP + 0.0008, -0.1, L, 1, 0.12, 1);
  // 가름끈 (등에서 앞으로 늘어짐)
  tube([[0.004, TOP, -0.02], [0.006, TOP, 0.1], [0.012, 0.022, CD / 2 + 0.006], [0.02, 0.006, CD / 2 + 0.03]], 0.004, hex(CV, -34), g, 16, 4).scale.y = 0.6;
}
const rgbaTape = (c) => toonMat({ color: mix(c, '#ffe8d0', 0.45), transparent: true, opacity: 0.85 });

// ---------- ⑦ 화이트 털 슬리퍼 (바닥 · 밟고 지나감) ----------
//  나란한 한 켤레 · 앞코 +z · 옅은 회베이지 밑창 · 털 깔창 · 앞을 덮는 몽실한 털 등 (작은 털 뭉치 덮음 · 뒤꿈치 열림) · 입 둘레 털 테 · 높이 ≈0.09
function whiteFurSlippers(g, item) {
  const [F, SH] = item?.colors ?? ['#fbf8f2', '#dcd6ca'];
  const IN = mix(F, SH, 0.45);
  // 발 모양 (모양 좌표: x 폭 · y 길이, 앞코 y -0.155 → +z) · 털 슬리퍼라 조금 통통
  const sh = new THREE.Shape();
  sh.moveTo(0, -0.158); sh.bezierCurveTo(0.05, -0.158, 0.066, -0.12, 0.064, -0.08); sh.bezierCurveTo(0.06, -0.02, 0.048, 0.02, 0.05, 0.07);
  sh.bezierCurveTo(0.052, 0.13, 0.034, 0.155, 0, 0.155); sh.bezierCurveTo(-0.034, 0.155, -0.052, 0.13, -0.05, 0.07);
  sh.bezierCurveTo(-0.048, 0.02, -0.06, -0.02, -0.064, -0.08); sh.bezierCurveTo(-0.066, -0.12, -0.05, -0.158, 0, -0.158);
  const soleG = new THREE.ExtrudeGeometry(sh, { depth: 0.014, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 2, curveSegments: 10 });
  soleG.rotateX(-Math.PI / 2); soleG.translate(0, 0.006, 0);
  const inG = new THREE.ShapeGeometry(sh, 10); inG.rotateX(-Math.PI / 2); inG.scale(0.88, 1, 0.92);
  const TOP = 0.026, VZ = -0.01, VX = 0.07, VY = 0.056, VL = 0.145;
  // 털 뭉치 자리 (앞 반 돔 겉면 · 공통) → 두 색 (밝음 · 살짝 그늘) 한 메시씩
  const fa = [], fb = [];
  for (let t = 0; t < 5; t++) {
    const th = 0.22 + t * 0.29, cnt = 3 + t * 2;
    for (let k = 0; k < cnt; k++) {
      const ph = 0.12 + (k / (cnt - 1)) * (Math.PI - 0.24) + (rnd(t * 20 + k) - 0.5) * 0.12;
      const px = -Math.cos(ph) * Math.sin(th) * VX, py = Math.cos(th) * VY, pz = Math.sin(ph) * Math.sin(th) * VL;
      const r = 0.024 + rnd(t * 20 + k, 1) * 0.008;
      (rnd(t * 20 + k, 2) > 0.7 ? fb : fa).push(sGeo(r, px * 0.92, TOP + py * 0.92, VZ + pz * 0.95, 1, 0.75, 1, 10));
    }
  }
  // 입 둘레 털 테 뭉치 (반원)
  for (let k = 0; k <= 8; k++) { const a = (k / 8) * Math.PI; fa.push(sGeo(0.022, Math.cos(a) * VX * 1.02, TOP + Math.sin(a) * VY * 1.02, VZ + 0.004, 1, 1, 0.9)); }
  const FA = mergeGeometries(fa), FB = mergeGeometries(fb);
  for (const [s, dz] of [[-1, 0.016], [1, -0.016]]) {
    const sl = new THREE.Group(); sl.position.set(s * 0.092, 0, dz); sl.rotation.y = s * 0.08; g.add(sl);
    sl.add(new THREE.Mesh(soleG, toonMat(SH)));
    const ins = new THREE.Mesh(inG, toonMat(IN)); ins.position.y = TOP + 0.0005; sl.add(ins);
    // 깔창 털 (뒤꿈치 쪽 몽실)
    sphere(0.045, F, 0, TOP, -0.085, sl, 1, 0.22, 1.4);
    // 등: 앞 반 돔 (뒤 열림) + 털 뭉치
    const vamp = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 8, 0, Math.PI, 0, Math.PI / 2), dbl(hex(F, -4)));
    vamp.scale.set(VX, VY, VL); vamp.position.set(0, TOP, VZ); sl.add(vamp);
    sl.add(new THREE.Mesh(FA, toonMat(F)), new THREE.Mesh(FB, toonMat(mix(F, SH, 0.45))));
  }
}

export const SAGE_LIVING_MODELS = {
  white_radiator: whiteRadiator,
  color_poster_frame: colorPosterFrame,
  sage_dial_phone: sageDialPhone,
  olive_folded_clothes: oliveFoldedClothes,
  pattern_paper_shopping_bag: patternPaperShoppingBag,
  scrapbook,
  white_fur_slippers: whiteFurSlippers,
};

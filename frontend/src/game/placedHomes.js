// ============================================================
//  배치형 단독주택 — 섬 위 집 그리기 · 충돌체 · 문 앞 E · 놓을 자리 미리보기 (서버 GET /home-sites · 섬 알림 {t:'home'})
//  모양 세 가지(박공집 · 둥근 오두막 · 비늘 지붕집, shared/home-sites.json styles) · 지붕 · 벽 색은 주인이 고름 · 앞마당 팻말 "OO의 집"
//  넓히기 단계(level): 2단계 왼쪽 · 3단계 오른쪽 곁채 · 4단계부터 2층 (벽이 한 층 높아지고 지붕이 올라감) · 5단계 2층 발코니 — 차지 영역(footprint)은 그대로
//  - 문 앞 E: 내 집이면 들어가기 · 남의 집이면 구경하기 (로그인한 누구나) · 앞마당 오른쪽 우체통 E: 방명록 (남의 집 쓰기 · 내 집 받은 편지)
//  자리 규칙은 homeSites.js (칸 지도는 shared/home-buildable.json — 서버와 같은 파일)
//  - 집 자리(앞마당 포함)의 나무는 숨기고 나무 충돌체도 치움 → 집이 사라지면 되살림
//  - 집이 수백 채여도 가볍게: 같은 모양 · 색 조합의 집은 InstancedMesh 하나로 그림 (그리기 호출 = 쓰인 조합 수)
//    멀리 있는 집(SHOW_R 밖)은 인스턴스에서 빼고 문 앞 E 탐색에서도 숨김 (0.5초마다) · 간판 글씨 텍스처는 가까운 집만 만듦
// ============================================================
import * as THREE from 'three';
import { Merger, vcMat } from './city.js';
import { rbox, toonMat } from './toon.js';
import { signTexture } from './textures.js';
import { HOME_RULES, homeRect, homeDoor, homePoint, homeYaw, roofHex, wallHex, houseStyle, homeSpotError, decodeMask } from './homeSites.js';
import MASK_JSON from '../../../shared/home-buildable.json' with { type: 'json' };

export const HOME_MASK = decodeMask(MASK_JSON);
const W = 4.4, D = 3.4;                    // 몸통 충돌 상자 (세 모양 모두 대략 이 안: 문 쪽 앞 칸 · 기둥만 조금 나옴)
const ANNEX = { x0: 1.9, x1: 2.7, z0: -1.25, z1: 0.95, h: 1.6 }; // 곁채 (넓히기 2 · 3단계 — 몸통 옆, 차지 영역 x ±2.9 안)
const STORY = 2.1;                         // 2층 높이 (4단계부터 벽 · 지붕이 이만큼 올라감)
const lv = (level) => Math.max(1, Math.min(5, Math.round(level) || 1));
const SIGN = { x: -1.95, y: 0.8, z: 2.4, w: 1.1, h: 0.3 }; // 앞마당 왼쪽 팻말 (세 모양 같은 자리)
const MAILBOX = { x: 2.2, z: 2.5, r: 1.1 };                 // 앞마당 오른쪽 우체통 (세 모양 같은 자리 · E 로 방명록)
const GLASS = '#bfe3f2';
const SHOW_R = 110, SIGN_IN = 40, SIGN_OUT = 60, DOOR_R = 30;
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const UP = new THREE.Vector3(0, 1, 0);

// ---------- 모양 (모양 · 색 조합마다 지오메트리 한 번) ----------
const _hsl = {};
const tone = (hex, dl) => { const c = new THREE.Color(hex); c.getHSL(_hsl, THREE.SRGBColorSpace); return `#${c.setHSL(_hsl.h, _hsl.s, Math.min(1, Math.max(0, _hsl.l + dl)), THREE.SRGBColorSpace).getHexString()}`; };
const geo = {};
// 삼각 기둥 (밑변 -0.5~0.5 · 높이 0~1 · 두께 z -0.5~0.5): 박공 벽
const TRI = () => geo.tri ||= (() => { const s = new THREE.Shape(); s.moveTo(-0.5, 0); s.lineTo(0.5, 0); s.lineTo(0, 1); s.closePath(); return new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5).toNonIndexed(); })();
// 반원판: geom(HALF, c, x, y, z, 0, r, 두께, r, -π/2) → 위쪽 반원 · 앞뒤 두께 (아치 문 · 아치 창)
const HALF = () => geo.half ||= new THREE.CylinderGeometry(1, 1, 1, 20, 1, false, -Math.PI / 2, Math.PI).toNonIndexed();
const DISK = () => geo.disk ||= new THREE.CylinderGeometry(1, 1, 1, 14).toNonIndexed(); // 비늘 기와
const OCT = (rt, rb) => geo[`o${rt}_${rb}`] ||= new THREE.CylinderGeometry(rt, rb, 1, 8).rotateY(Math.PI / 8).toNonIndexed(); // 팔각 지붕 단 (평평한 면이 정면)
// 모임지붕: 처마 사각형(±ex, ±ez) 에서 용마루(±rx, h) 까지
function hipGeom(ex, ez, rx, h) {
  const A = [-ex, 0, ez], B = [ex, 0, ez], C = [ex, 0, -ez], E = [-ex, 0, -ez], P = [-rx, h, 0], Q = [rx, h, 0];
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([A, B, Q, A, Q, P, C, E, P, C, P, Q, B, C, Q, E, A, P, A, E, C, A, C, B].flat(), 3));
  g.computeVertexNormals();
  return g;
}
const arch = (M, c, x, y, z, r, d) => M.geom(HALF(), c, x, y, z, 0, r, d, r, -Math.PI / 2);
// 벽 색에서 나온 얇은 판은 plain (하늘색 벽이면 창문으로 바뀌지 않게)
const plate = (M, w, h, d, c, x, y, z, ry = 0) => M.box(w, h, d, c, x, y, z, ry, 0, 0, true);
// 원기둥 벽 위 자리 (중심 cx, cz · 반지름 r · 정면에서 a 만큼 돈 방향)
const onRing = (cx, cz, r, a) => [cx + r * Math.sin(a), cz + r * Math.cos(a)];

// 1) 박공집: 빨간 기와 박공지붕 · 문 위로 앞으로 나온 박공 · 아치 장식 · 크림 문틀 · 돌 아랫단 · 벽등 · 아치 창 · 굴뚝
function gableHouse(M, R, Wc, lift = 0) {
  const H = 2.3, WH = H + lift, top = 0.2 + WH, hw = 2.15, hd = 1.6, trim = '#f1e8d6', stone = '#b3a895', door = tone(R, -0.08);
  const bx = 0.4, bw = 2.3, bf = hd + 0.3; // 문 쪽 앞 칸 (x bx 중심 · 앞면 z bf)
  M.box(4.7, 0.2, 3.6, '#cfc6b6', 0, 0.1, 0);
  M.box(hw * 2, WH, hd * 2, Wc, 0, 0.2 + WH / 2, 0);
  M.box(bw, WH, 0.32, Wc, bx, 0.2 + WH / 2, bf - 0.16);
  M.box(hw * 2 + 0.08, 0.55, hd * 2 + 0.08, stone, 0, 0.475, 0);          // 아랫단 돌
  M.box(bw + 0.08, 0.55, 0.4, stone, bx, 0.475, bf - 0.16);
  M.box(hw * 2 + 0.14, 0.07, hd * 2 + 0.14, trim, 0, 0.78, 0);
  for (const s of [-1, 1]) M.box(0.14, WH, 0.14, trim, s * (hw + 0.02), 0.2 + WH / 2, hd + 0.02); // 모서리 띠
  if (lift) {                                                                // 2층: 층 띠 · 앞 창 두 개 · 옆 창
    M.box(hw * 2 + 0.1, 0.09, hd * 2 + 0.1, trim, 0, 2.56, 0);
    M.box(bw + 0.1, 0.09, 0.42, trim, bx, 2.56, bf - 0.16);
    upperWindow(M, -1.6, 2.5 + lift / 2 + 0.1, hd + 0.02, trim);
    upperWindow(M, bx, 2.5 + lift / 2 + 0.1, bf + 0.02, trim);
    for (const s of [-1, 1]) M.pane(0.06, 0.62, 0.72, GLASS, s * (hw + 0.02), 2.5 + lift / 2 + 0.1, -0.3);
  }
  // 큰 지붕: 용마루는 x 방향 · 처마는 벽 밖으로 ov
  const rise = 1.25, ov = 0.32, drop = ov * rise / hd, half = hd + ov, len = Math.hypot(half, rise + drop), a = Math.atan2(rise, hd);
  M.geom(TRI(), Wc, 0, top, 0, Math.PI / 2, hd * 2, rise, hw * 2);           // 양옆 박공 벽
  for (const s of [-1, 1]) {
    M.box(hw * 2 + 0.6, 0.16, len, R, 0, top + (rise - drop) / 2, s * half / 2, 0, s * a);
    for (const t of [0.28, 0.52, 0.76]) M.box(hw * 2 + 0.64, 0.07, 0.12, tone(R, -0.07), 0, top + rise - t * (rise + drop) + 0.1, s * half * t, 0, s * a); // 기와 줄
    M.box(hw * 2 + 0.62, 0.1, 0.1, tone(R, -0.12), 0, top - drop + 0.02, s * (half - 0.02), 0, s * a);
  }
  // 문 위 박공 (용마루는 z 방향 · 앞면은 삼각 벽)
  const gh = 1.2, gov = 0.22, gdrop = gov * gh / (bw / 2), glen = Math.hypot(bw / 2 + gov, gh + gdrop), b = Math.atan2(gh, bw / 2), gz0 = 0.2;
  M.geom(TRI(), Wc, bx, top, (gz0 + bf) / 2, 0, bw, gh, bf - gz0);
  for (const s of [-1, 1]) {
    const cx = bx + s * (bw / 2 + gov) / 2, cy = top + (gh - gdrop) / 2;
    M.box(glen, 0.16, bf - gz0 + 0.18, R, cx, cy, (gz0 + bf + 0.18) / 2, 0, 0, -s * b);
    M.box(glen + 0.04, 0.2, 0.1, trim, cx, cy + 0.02, bf + 0.24, 0, 0, -s * b); // 박공 테두리 (지붕판 앞)
  }
  M.box(bw + 0.12, 0.14, 0.12, trim, bx, top + 0.02, bf + 0.02);
  // 문틀 · 위 아치 장식 · 문
  arch(M, trim, bx, 2.32, bf + 0.03, 0.82, 0.1);
  arch(M, tone(Wc, -0.05), bx, 2.32, bf + 0.06, 0.66, 0.08);
  M.box(1.8, 0.2, 0.3, trim, bx, 2.3, bf + 0.08);
  for (const s of [-1, 1]) { M.box(0.24, 2.0, 0.24, trim, bx + s * 0.75, 1.2, bf + 0.06); M.box(0.36, 0.26, 0.34, trim, bx + s * 0.75, 0.13, bf + 0.08); }
  M.box(1.06, 1.95, 0.1, door, bx, 1.17, bf + 0.03);
  M.pane(0.62, 0.66, 0.05, '#cfe5c4', bx, 1.6, bf + 0.08);
  for (const i of [-1, 0, 1]) M.box(0.26, 0.42, 0.03, tone(door, -0.07), bx + i * 0.31, 0.66, bf + 0.09);
  M.box(0.07, 0.26, 0.07, '#8d8d8d', bx - 0.38, 1.15, bf + 0.11);           // 손잡이
  M.box(1.6, 0.12, 0.6, '#8f8b84', bx, 0.06, bf + 0.32);                   // 돌계단
  M.box(1.4, 0.1, 0.32, '#a29d95', bx, 0.17, bf + 0.18);
  // 벽등 · 왼쪽 아치 창 · 옆 창 · 굴뚝
  const lx = -0.95, lz = hd + 0.2;
  M.box(0.06, 0.06, 0.22, '#2d2d2d', lx, 2.12, hd + 0.1);
  M.box(0.28, 0.08, 0.28, '#2d2d2d', lx, 2.08, lz); M.box(0.18, 0.06, 0.18, '#2d2d2d', lx, 1.72, lz);
  M.sphere(0.12, '#ffe7a8', lx, 1.9, lz, 1, 1.4, 1);
  M.box(0.96, 0.86, 0.08, trim, -1.6, 1.33, hd + 0.02);
  arch(M, trim, -1.6, 1.76, hd + 0.02, 0.48, 0.08);
  M.pane(0.72, 0.68, 0.06, GLASS, -1.6, 1.32, hd + 0.06);
  arch(M, GLASS, -1.6, 1.68, hd + 0.05, 0.36, 0.06);
  M.box(1.1, 0.08, 0.2, trim, -1.6, 0.86, hd + 0.08);
  for (const s of [-1, 1]) M.pane(0.06, 0.62, 0.72, GLASS, s * (hw + 0.02), 1.4, -0.3);
  M.box(0.55, 1.5, 0.55, '#6e6a66', 1.35, top + 0.95, -0.55);
  M.box(0.66, 0.1, 0.66, '#5a5652', 1.35, top + 1.72, -0.55);
}

// 2) 둥근 오두막: 둥근 벽 두 덩이 · 층층 팔각 지붕 · 검은 굴뚝 · 아치 나무 문 · 나뭇가지 창 · 등잔 · 벽에 박힌 벽돌
function roundHouse(M, R, Wc, lift = 0) {
  const H = 2.3 + lift, top = 0.2 + H, band = tone(Wc, -0.05), brick = tone(R, 0.06), wood = '#c98a2e', sand = '#ead3b2';
  const cx = 0.35, cz = -0.05, r = 1.75, lx = -1.25, lz = 0.15, lr = 1.0;  // 큰 원 · 왼쪽 작은 원
  for (const [x, z, rr, h] of [[cx, cz, r, H], [lx, lz, lr, H - 0.1]]) {
    M.cyl(rr + 0.14, rr + 0.18, 0.2, '#e6dcc8', x, 0.1, z, 24);
    M.cyl(rr, rr, h, Wc, x, 0.2 + h / 2, z, 24);
    M.cyl(rr + 0.03, rr + 0.05, 0.55, band, x, 0.47, z, 24);               // 아랫단
    M.cyl(rr + 0.04, rr + 0.04, 0.16, sand, x, 0.2 + h - 0.08, z, 24);      // 지붕 밑 띠
  }
  if (lift) {                                                                // 2층: 층 띠 · 큰 원에 창 두 개
    M.cyl(r + 0.04, r + 0.04, 0.1, sand, cx, 2.56, cz, 24);
    M.cyl(lr + 0.04, lr + 0.04, 0.1, sand, lx, 2.56, lz, 24);
    for (const a of [-0.25, 0.75]) {
      const [wx, wz] = onRing(cx, cz, r + 0.01, a), [px, pz] = onRing(cx, cz, r + 0.05, a);
      plate(M, 0.84, 0.84, 0.08, tone(Wc, -0.06), wx, 2.5 + lift / 2 + 0.1, wz, a);
      M.pane(0.66, 0.66, 0.06, GLASS, px, 2.5 + lift / 2 + 0.1, pz, a);
    }
  }
  // 지붕: 팔각 세 단 (단 사이 턱)
  const ox = 0.1, oct = (rt, rb, h, c, y) => M.geom(OCT(rt, rb), c, ox, y, 0, 0, 1, h, 0.82); // 앞뒤로 조금 납작 (차지 영역 안)
  oct(2.6, 2.6, 0.14, tone(R, -0.12), top - 0.02);
  oct(1.85, 2.55, 0.72, R, top + 0.41);
  oct(1.95, 1.95, 0.12, tone(R, -0.1), top + 0.8);
  oct(1.15, 1.9, 0.62, tone(R, 0.03), top + 1.12);
  oct(1.25, 1.25, 0.1, tone(R, -0.1), top + 1.45);
  oct(0.3, 1.2, 0.72, tone(R, -0.02), top + 1.85);
  oct(0.38, 0.38, 0.12, tone(R, -0.12), top + 2.2);
  M.cyl(0.2, 0.2, 1.7, '#2c2c30', 1.3, top + 1.15, -0.9, 16);              // 굴뚝
  M.cyl(0.25, 0.25, 0.14, '#1f1f22', 1.3, top + 2.0, -0.9, 16);
  // 아치 나무 문 (큰 원 앞)
  const dx = 0.45, dz = cz + Math.sqrt(r * r - (dx - cx) ** 2);
  plate(M, 1.24, 1.5, 0.1, tone(Wc, -0.08), dx, 0.95, dz);
  arch(M, tone(Wc, -0.08), dx, 1.7, dz, 0.62, 0.1);
  M.box(1.0, 1.5, 0.12, wood, dx, 0.95, dz + 0.04);
  arch(M, wood, dx, 1.7, dz + 0.04, 0.5, 0.12);
  M.pane(0.58, 0.42, 0.05, '#cfe5c4', dx, 1.72, dz + 0.11);
  M.box(0.86, 0.07, 0.03, tone(wood, -0.1), dx, 1.38, dz + 0.11);
  for (const i of [-1, 0, 1]) M.box(0.22, 0.46, 0.03, tone(wood, -0.08), dx + i * 0.27, 0.72, dz + 0.11);
  M.sphere(0.08, '#b08a3e', dx - 0.34, 1.08, dz + 0.14);
  M.box(1.5, 0.14, 0.5, '#ebe1cd', dx, 0.07, dz + 0.35);                   // 계단
  M.box(1.3, 0.12, 0.32, '#f2eadb', dx, 0.2, dz + 0.2);
  // 왼쪽 원: 나뭇가지 창
  const wa = -0.45, [wx, wz] = onRing(lx, lz, lr + 0.01, wa), [px, pz] = onRing(lx, lz, lr + 0.05, wa), [tx, tz] = onRing(lx, lz, lr + 0.09, wa);
  plate(M, 0.84, 0.84, 0.08, tone(Wc, -0.06), wx, 1.4, wz, wa);
  M.pane(0.66, 0.66, 0.06, GLASS, px, 1.4, pz, wa);
  M.box(0.07, 0.72, 0.05, '#a86b32', tx, 1.4, tz, wa); M.box(0.72, 0.07, 0.05, '#a86b32', tx, 1.4, tz, wa);
  // 등잔 자리 (두 원 사이)
  const la = -0.57, [nx, nz] = onRing(cx, cz, r + 0.02, la), [gx, gz] = onRing(cx, cz, r + 0.12, la);
  plate(M, 0.46, 0.52, 0.08, '#f6eddd', nx, 1.7, nz, la);
  M.cyl(0.13, 0.13, 0.3, '#ffb38a', gx, 1.7, gz, 12);
  // 벽에 박힌 벽돌
  for (const [ccx, ccz, rr, as] of [[cx, cz, r, [[-1.25, 1.05], [0.95, 2.05], [1.45, 0.65], [1.0, 1.0]]], [lx, lz, lr, [[-1.05, 1.9], [-0.15, 0.55], [-1.3, 0.75]]]])
    for (const [ba, by] of as) { const [bx2, bz2] = onRing(ccx, ccz, rr + 0.02, ba); M.box(0.3, 0.15, 0.08, brick, bx2, by, bz2, ba); }
}

// 3) 비늘 지붕집: 물고기 비늘 기와 모임지붕 · 문 위 아치 · 통나무 기둥 · 벽돌 아랫단 · 아치 나무 문 · 벽등 · 나무 창
function scallopHouse(M, R, Wc, lift = 0) {
  const base = 0.32, H = 2.2 + lift, top = base + H, hw = 2.1, hd = 1.45, brick = '#8e4a3d', log = '#b26f3a', trim = '#9a6a43', wood = '#c98a2e';
  const ax = 0.2, aw = 1.05, af = hd + 0.4;  // 문 쪽 앞 칸 (x ax ± aw · 앞면 z af)
  M.box(4.6, base, 3.75, brick, 0, base / 2, 0.08);
  M.box(hw * 2, H, hd * 2, Wc, 0, base + H / 2, 0);
  M.box(aw * 2, H - 0.15, af - hd, Wc, ax, base + (H - 0.15) / 2, (hd + af) / 2);
  // 지붕
  const h = 1.3, ov = 0.32, ex = hw + 0.45, ez = hd + ov, rx = ex - 1.1, y0 = top - ov * h / hd, L = Math.hypot(ez, h + ov * h / hd), a = Math.atan2(h + ov * h / hd, ez);
  M.geom(geo.hip ||= hipGeom(ex, ez, rx, h + ov * h / hd), R, 0, y0, 0);
  const ay = top - 0.15;
  for (const s of [-1, 1]) for (let i = 0, d = 0.1; d < L - 0.12; i++, d += 0.27) {
    const y = y0 + d * Math.sin(a), z = s * (ez - d * Math.cos(a)), off = 0.04 + 0.012 * i, w = ex - (ex - rx) * (d / L) - 0.14;
    for (let k = 0, x = -w + (i % 2) * 0.19; x <= w + 1e-6; k++, x += 0.38) {
      if (s > 0 && Math.hypot(x - ax, y - ay) < aw + 0.05) continue; // 아치에 가려짐
      M.geom(DISK(), tone(R, (k + i) % 2 ? 0.03 : -0.02), x, y + off * Math.cos(a), z + s * off * Math.sin(a), 0, 0.23, 0.05, 0.23, s * a);
    }
  }
  // 문 위 아치 (갈색 테 + 벽)
  arch(M, trim, ax, ay, (hd + af) / 2 - 0.02, aw + 0.17, af - hd - 0.04);
  // 정면은 af에 그대로 두고 뒤쪽 벽만 연장: 테두리와 뒷면이 같은 hd에 놓이면 깊이 충돌로 깨져 보인다.
  const archBackOverlap = 0.04;
  arch(M, Wc, ax, ay, (hd + af - archBackOverlap) / 2, aw, af - hd + archBackOverlap);
  for (const s of [-1, 1]) {                                                // 통나무 기둥 (아치 양끝)
    M.cyl(0.15, 0.17, ay + 0.05, log, ax + s * (aw + 0.1), (ay + 0.05) / 2, af + 0.02, 12);
    M.sphere(0.07, tone(log, -0.06), ax + s * (aw + 0.27), 1.9, af + 0.02, 1.4, 0.8, 0.8);
  }
  // 아치 나무 문 · 벽등
  M.box(1.0, 1.45, 0.1, wood, ax, base + 0.72, af + 0.03);
  arch(M, wood, ax, base + 1.45, af + 0.03, 0.5, 0.1);
  arch(M, tone(wood, -0.07), ax, base + 1.45, af + 0.09, 0.36, 0.03);
  for (const s of [-1, 1]) M.box(0.04, 0.95, 0.03, tone(wood, -0.08), ax + s * 0.17, base + 1.1, af + 0.09);
  M.box(0.92, 0.08, 0.03, tone(wood, -0.08), ax, base + 0.6, af + 0.09);
  for (const i of [-1, 0, 1]) M.box(0.24, 0.38, 0.03, tone(wood, -0.06), ax + i * 0.29, base + 0.3, af + 0.09);
  M.sphere(0.09, '#a8843a', ax - 0.33, base + 0.82, af + 0.12);
  M.box(0.56, 0.14, 0.18, '#454b55', ax, top + 0.55, af + 0.05);
  M.box(0.46, 0.05, 0.14, '#fff3cf', ax, top + 0.47, af + 0.08);
  M.box(1.7, 0.16, 0.5, '#9b5545', ax, 0.08, af + 0.3);                     // 벽돌 계단
  // 나무 창 · 옆 창 · 굴뚝
  M.box(0.92, 0.92, 0.08, trim, -1.6, base + 1.15, hd + 0.02);
  M.pane(0.74, 0.72, 0.06, GLASS, -1.6, base + 1.15, hd + 0.06);
  M.box(1.02, 0.08, 0.18, trim, -1.6, base + 0.66, hd + 0.08);
  for (const s of [-1, 1]) M.pane(0.06, 0.6, 0.72, GLASS, s * (hw + 0.02), base + 1.2, -0.3);
  if (lift) {                                                                // 2층: 층 띠 · 앞 창 · 앞 칸 창 · 옆 창
    M.box(hw * 2 + 0.1, 0.09, hd * 2 + 0.1, trim, 0, 2.6, 0);
    upperWindow(M, -1.6, 2.6 + lift / 2, hd + 0.02, trim);
    upperWindow(M, ax, 2.45 + lift / 2, af + 0.02, trim);
    for (const s of [-1, 1]) M.pane(0.06, 0.6, 0.72, GLASS, s * (hw + 0.02), 2.6 + lift / 2, -0.3);
  }
  M.box(0.5, 1.2, 0.5, '#9a9c9f', 1.5, top + 0.85, -0.6);
  M.box(0.6, 0.1, 0.6, '#85878a', 1.5, top + 1.48, -0.6);
}

// 2층 창 (앞을 보는 창틀 · 유리 · 창턱)
function upperWindow(M, x, y, z, frame) {
  M.box(0.92, 0.86, 0.08, frame, x, y, z);
  M.pane(0.74, 0.68, 0.06, GLASS, x, y, z + 0.04);
  M.box(1.02, 0.08, 0.2, frame, x, y - 0.46, z + 0.06);
}
// 곁채 (s: -1 왼쪽 · 1 오른쪽): 낮은 벽 · 바깥으로 기운 외쪽 지붕 · 앞 창
function annex(M, s, R, Wc) {
  const { x0, x1, z0, z1, h } = ANNEX, w = x1 - x0, cx = s * (x0 + x1) / 2, cz = (z0 + z1) / 2, d = z1 - z0;
  M.box(w + 0.1, 0.2, d + 0.1, '#cfc6b6', cx, 0.1, cz);
  M.box(w, h, d, Wc, cx, 0.2 + h / 2, cz);
  M.box(w + 0.04, 0.42, d + 0.04, tone(Wc, -0.08), cx, 0.41, cz);
  const rise = 0.42, run = w + 0.12, len = Math.hypot(run, rise), a = Math.atan2(rise, run);
  M.box(len, 0.12, d + 0.3, R, s * (x0 + run / 2 - 0.05), 0.2 + h + rise / 2, cz, 0, 0, -s * a);
  M.box(0.62, 0.62, 0.06, '#f1e8d6', cx, 1.15, z1 + 0.02);
  M.pane(0.46, 0.46, 0.05, GLASS, cx, 1.15, z1 + 0.05);
}
// 2층 발코니 (5단계): 왼쪽 앞 · 바닥판 · 난간 (front: 그 모양의 앞벽 z)
function balcony(M, front) {
  const x0 = -2.1, x1 = -0.85, y = 2.56 + 0.05, d = 0.62, rail = '#f1e8d6';
  M.box(x1 - x0, 0.1, d, '#cfc6b6', (x0 + x1) / 2, y, front + d / 2);
  M.box(x1 - x0, 0.07, 0.07, rail, (x0 + x1) / 2, y + 0.75, front + d - 0.03);
  for (const s of [x0, x1]) M.box(0.07, 0.07, d, rail, s, y + 0.75, front + d / 2);
  for (let x = x0; x <= x1 + 1e-6; x += (x1 - x0) / 5) M.box(0.05, 0.75, 0.05, rail, x, y + 0.38, front + d - 0.03);
  M.box(0.66, 1.1, 0.06, tone(rail, -0.25), (x0 + x1) / 2, y + 0.6, front + 0.01); // 발코니 문
}
const FRONT = { gable: 1.6, round: 1.12, scallop: 1.45 }; // 발코니가 붙는 앞벽 z (모양별)

const lookKey = (style, roof, wall, level = 1) => `${houseStyle(style)}|${roof}|${wall}|${lv(level)}`; // 모양을 모르는 옛 응답은 기본 모양 · 단계 없으면 1
const BUILD = { gable: gableHouse, round: roundHouse, scallop: scallopHouse };
const shells = new Map();
function shell(style, roof, wall, level = 1) {
  const key = `${style}|${roof}|${wall}|${level}`;
  if (shells.has(key)) return shells.get(key);
  const M = new Merger(), L = lv(level), R = roofHex(roof), Wc = wallHex(wall), lift = L >= 4 ? STORY : 0;
  (BUILD[style] || gableHouse)(M, R, Wc, lift);
  if (L >= 2) annex(M, -1, R, Wc);
  if (L >= 3) annex(M, 1, R, Wc);
  if (L >= 5) balcony(M, FRONT[style] ?? FRONT.gable);
  for (const s of [-1, 1]) M.cyl(0.05, 0.05, SIGN.y + SIGN.h / 2 + 0.1, '#8a6446', SIGN.x + s * 0.5, (SIGN.y + SIGN.h / 2 + 0.1) / 2, SIGN.z - 0.06, 8); // 팻말 기둥
  mailbox(M);
  const g = M.geometry();
  shells.set(key, g);
  return g;
}
// 우체통: 나무 기둥 · 빨간 둥근 지붕 통 · 앞쪽 투입구 · 옆 노란 깃발
function mailbox(M) {
  const { x, z } = MAILBOX, red = '#e0574f';
  M.cyl(0.05, 0.06, 0.86, '#8a6446', x, 0.43, z, 8);
  M.box(0.36, 0.26, 0.52, red, x, 0.98, z);
  arch(M, red, x, 1.11, z, 0.18, 0.52);
  M.box(0.22, 0.04, 0.02, '#5a2623', x, 1.04, z + 0.27);
  M.box(0.03, 0.26, 0.04, '#8a8a8a', x + 0.2, 1.08, z - 0.12);
  M.box(0.03, 0.1, 0.16, '#f4c64e', x + 0.2, 1.17, z - 0.04);
}
// 집마다 정해 둔 앞마당 장식 (집 id 기준 → 옮기거나 이름을 바꿔도 따라감 · 집 로컬 좌표, 문 = +z)
//  MC 종빈 집 (2026-11-22 시연): 문 계단 → 도로까지 회색 징검돌 · 팻말 왼쪽 · 우체통 오른쪽 분홍 꽃 덤불
const YARDS = new Map([['9151fa44-7d1b-41fe-8343-77ef2364668d', { stones: true, bushes: [[-3.3, 2.5], [3.35, 2.5]] }]]);
const BUSH_R = 0.6;
const yardGeoms = new Map();
function yardGeometry(id) {
  if (yardGeoms.has(id)) return yardGeoms.get(id);
  const y = YARDS.get(id), M = new Merger(), GRAY = ['#c9c6bf', '#b8b5ae', '#d6d3cc'];
  if (y.stones) [[0.2, 3.5], [-0.22, 4.55], [0.18, 5.6], [-0.2, 6.65], [0.16, 7.7]].forEach(([x, z], i) => {
    const r = 0.3 + (i % 3) * 0.03;
    M.cyl(r, r + 0.03, 0.07, GRAY[i % 3], x, 0.035, z, 14, 1.15, 0.85);
    M.cyl(r * 0.8, r * 0.8, 0.02, '#e3e0d9', x, 0.08, z, 14, 1.15, 0.85); // 윗면 밝은 테
  });
  for (const [bx, bz] of y.bushes) {
    [[0, 0.42, 0, 0.52], [-0.32, 0.3, 0.12, 0.36], [0.33, 0.3, -0.08, 0.38], [0.05, 0.3, 0.34, 0.34], [-0.08, 0.32, -0.32, 0.34]]
      .forEach(([dx, dy, dz, r], i) => M.sphere(r, i % 2 ? '#6fae5a' : '#5f9e4e', bx + dx, dy, bz + dz));
    for (let i = 0; i < 16; i++) {
      const a = i * 2.4, r = 0.3 + (i % 3) * 0.09, h = 0.35 + (i % 4) * 0.13;
      M.sphere(0.085, i % 3 ? '#ff9ec4' : '#ffd1e3', bx + Math.cos(a) * r, h + 0.15, bz + Math.sin(a) * r);
    }
  }
  const g = M.geometry();
  yardGeoms.set(id, g);
  return g;
}
function yardColliders(h) {
  return (YARDS.get(h.propertyId)?.bushes || []).map(([lx, lz]) => {
    const p = homePoint(h.x, h.z, h.rot, lx * HOME_RULES.scale, lz * HOME_RULES.scale);
    return { type: 'c', x: p.x, z: p.z, r: BUSH_R * HOME_RULES.scale };
  });
}
const wood = () => toonMat('#e9b98f');
// 간판(앞마당 팻말 글씨판)은 집 인스턴스와 따로 섬에 놓음 (집 행렬로 옮김)
function signMesh(text, matrix) {
  const tex = signTexture(text, { w: 72, h: 17, size: 10 }), w = wood();
  const m = new THREE.Mesh(rbox(SIGN.w, SIGN.h, 0.08), [w, w, w, w, toonMat({ map: tex }), w]);
  m.position.set(SIGN.x, SIGN.y, SIGN.z);
  m.applyMatrix4(matrix);
  return m;
}
function disposeSign(m) {
  if (!m) return;
  m.removeFromParent();
  for (const mat of m.material) { mat.map?.dispose(); mat.dispose(); }
}

// 집 몸통 충돌체 (월드 축 사각형)
function bodyRect(h) {
  const s = HOME_RULES.scale, L = lv(h.level), left = L >= 2 ? ANNEX.x1 : W / 2, right = L >= 3 ? ANNEX.x1 : W / 2;
  const ps = [[-left - 0.15, -D / 2 - 0.15], [right + 0.15, D / 2 + 0.15]].map(([lx, lz]) => homePoint(h.x, h.z, h.rot, lx * s, lz * s));
  return { type: 'r', x0: Math.min(ps[0].x, ps[1].x), x1: Math.max(ps[0].x, ps[1].x), z0: Math.min(ps[0].z, ps[1].z), z1: Math.max(ps[0].z, ps[1].z) };
}
const inRect = (r, x, z, pad = 0) => x > r.x0 - pad && x < r.x1 + pad && z > r.z0 - pad && z < r.z1 + pad;
const rectHitsCollider = (r, c) => c.type === 'c'
  ? Math.hypot(Math.max(r.x0 - c.x, 0, c.x - r.x1), Math.max(r.z0 - c.z, 0, c.z - r.z1)) < c.r
  : r.x0 < c.x1 && c.x0 < r.x1 && r.z0 < c.z1 && c.z0 < r.z1;

export class PlacedHomes {
  constructor(world) {
    this.world = world;
    this.items = new Map(); // propertyId → { data, key, matrix, near, sign, collider, interaction, trees }
    this.mine = new Map();  // 내 집 propertyId → spaceId (내 부동산 목록)
    this.batches = new Map(); // 모양 · 색 조합 → { mesh: InstancedMesh, cap }
    this.ghost = null; this.updateT = 0; this.px = null; this.pz = null; this.defer = false;
    this.lifted = null; // 옮기는 중인 내 집 propertyId (lift ~ land)
  }

  /** 서버 목록으로 통째로 맞춤 (인스턴스는 한 번만 다시 채움) */
  setAll(list = []) {
    const keep = new Set(list.map((h) => h.propertyId));
    this.defer = true;
    for (const id of [...this.items.keys()]) if (!keep.has(id)) this.remove(id);
    for (const h of list) this.put(h);
    this.defer = false;
    this.rebuild();
  }
  /** 한 채 넣기 · 바꾸기 (revision 이 더 크거나 처음일 때만) */
  put(h) {
    const old = this.items.get(h.propertyId);
    if (old && old.data.revision >= h.revision) return;
    if (old) this.remove(h.propertyId);
    const w = this.world;
    const matrix = new THREE.Matrix4().compose(new THREE.Vector3(h.x, w.groundY?.(h.x, h.z) || 0, h.z),
      new THREE.Quaternion().setFromAxisAngle(UP, homeYaw(h.rot)), new THREE.Vector3().setScalar(HOME_RULES.scale));
    const near = this.px == null || Math.hypot(h.x - this.px, h.z - this.pz) < SHOW_R;
    const lifted = h.propertyId === this.lifted;
    const collider = bodyRect(h); if (!lifted) w.addCollider(collider);
    const door = homeDoor(h.x, h.z, h.rot);
    const far = lifted || (this.px != null && Math.hypot(h.x - this.px, h.z - this.pz) > DOOR_R);
    const interaction = { x: door.x, z: door.z, r: 1.5, kind: 'placedHome', hidden: far, propertyId: h.propertyId, spaceId: h.spaceId || null, ownerName: h.ownerName, ret: [door.retX, door.retZ], retYaw: door.retYaw, label: '' };
    const box = homePoint(h.x, h.z, h.rot, MAILBOX.x * HOME_RULES.scale, MAILBOX.z * HOME_RULES.scale);
    const post = { x: box.x, z: box.z, r: MAILBOX.r, kind: 'homeMailbox', hidden: far, propertyId: h.propertyId, ownerName: h.ownerName, label: '' };
    w.interactables.push(interaction, post);
    const entry = { data: h, key: lookKey(h.style, h.roof, h.wall, h.level), matrix, near, sign: null, collider, interaction, post, trees: this.hideTrees(homeRect(h.x, h.z, h.rot)), yard: null, yardCols: [] };
    if (YARDS.has(h.propertyId)) {
      entry.yard = new THREE.Mesh(yardGeometry(h.propertyId), vcMat());
      entry.yard.matrixAutoUpdate = false; entry.yard.matrix.copy(matrix); entry.yard.matrixWorldNeedsUpdate = true;
      entry.yard.castShadow = entry.yard.receiveShadow = true; entry.yard.visible = !lifted;
      w.scene.add(entry.yard);
      entry.yardCols = yardColliders(h); if (!lifted) for (const c of entry.yardCols) w.addCollider(c);
    }
    this.items.set(h.propertyId, entry);
    this.label(entry);
    if (!this.defer) this.rebuild();
  }
  remove(id) {
    const e = this.items.get(id); if (!e) return;
    const w = this.world;
    disposeSign(e.sign);
    w.removeCollider(e.collider);
    e.yard?.removeFromParent(); // 지오메트리는 집 id 마다 하나라 그대로 둠 (다시 put 하면 같이 씀)
    for (const c of e.yardCols) w.removeCollider(c);
    for (const it of [e.interaction, e.post]) { const i = w.interactables.indexOf(it); if (i >= 0) w.interactables.splice(i, 1); }
    this.restoreTrees(e.trees);
    this.items.delete(id);
    if (!this.defer) this.rebuild();
  }

  // ---------- 인스턴스 (모양 · 색 조합마다 하나) ----------
  /** 가까운 집만 조합별 InstancedMesh 에 다시 채움 · 안 쓰는 조합은 숨김 */
  rebuild() {
    const groups = new Map();
    for (const e of this.items.values()) if (e.near && e.data.propertyId !== this.lifted) (groups.get(e.key) || groups.set(e.key, []).get(e.key)).push(e);
    for (const [key, b] of this.batches) if (!groups.has(key)) { b.mesh.count = 0; b.mesh.visible = false; }
    for (const [key, list] of groups) {
      const mesh = this.batch(key, list.length);
      list.forEach((e, i) => mesh.setMatrixAt(i, e.matrix));
      mesh.count = list.length; mesh.visible = true;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere(); // 화면 밖 거르기가 인스턴스 전체 범위로 맞게
    }
  }
  batch(key, n) {
    const old = this.batches.get(key);
    if (old && old.cap >= n) return old.mesh;
    const [style, roof, wall, level] = key.split('|');
    let cap = 8; while (cap < n) cap *= 2;
    const mesh = new THREE.InstancedMesh(shell(style, roof, wall, +level), vcMat(), cap);
    mesh.castShadow = mesh.receiveShadow = true;
    if (old) { old.mesh.removeFromParent(); old.mesh.dispose(); } // 지오메트리 · 재질은 같이 쓰므로 인스턴스 버퍼만 버림
    this.world.scene.add(mesh);
    this.batches.set(key, { mesh, cap });
    return mesh;
  }
  /** 내 부동산 목록에서 내 배치형 단독주택 (문 앞 E: 내 집이면 들어가기 · 남의 집이면 구경하기) */
  setMine(mineItems = []) {
    this.mine = new Map(mineItems.filter((m) => m.homeSite).map((m) => [String(m.propertyId), m.spaceId]));
    for (const e of this.items.values()) this.label(e);
  }
  renameMine(name) {
    for (const e of this.items.values()) {
      if (!this.mine.has(String(e.data.propertyId)) || e.data.ownerName === name) continue;
      e.data = { ...e.data, ownerName: name };
      e.interaction.ownerName = e.post.ownerName = name;
      if (e.sign) { disposeSign(e.sign); e.sign = null; }
      this.label(e);
    }
  }
  label(e) {
    const mine = this.mine.has(e.data.propertyId);
    e.interaction.mine = e.post.mine = mine;
    e.interaction.label = mine ? '내 집 들어가기' : `${e.data.ownerName}님의 집 구경하기`;
    e.post.label = mine ? '📮 내 우체통 · 받은 방명록' : `📮 ${e.data.ownerName}님 우체통 · 방명록 쓰기`;
  }
  spaceOf(id) { return this.mine.get(id) || this.items.get(id)?.data.spaceId || null; }
  /** 문 앞 E 자리 ({ ret: [x, z], retYaw } · 나오면 여기) */
  doorOf(id) { return this.items.get(id)?.interaction || null; }
  list() { return [...this.items.values()].map((e) => e.data); }

  // ---------- 나무 숨기기 ----------
  hideTrees(rect) {
    const w = this.world, hidden = [];
    for (const slot of w.treeSlots || []) {
      if (slot.hiddenBy || !inRect(rect, slot.x, slot.z, 0.6)) continue;
      slot.hiddenBy = rect;
      slot.im.setMatrixAt(slot.i, ZERO); slot.im.instanceMatrix.needsUpdate = true;
      slot.shadow.setMatrixAt(slot.si, ZERO); slot.shadow.instanceMatrix.needsUpdate = true;
      const cols = (w.colliders || []).filter((c) => c.type === 'c' && c.decor && c.x === slot.x && c.z === slot.z);
      for (const c of cols) w.removeCollider(c);
      hidden.push({ slot, cols });
    }
    return hidden;
  }
  restoreTrees(hidden = []) {
    for (const { slot, cols } of hidden) {
      slot.hiddenBy = null;
      slot.im.setMatrixAt(slot.i, slot.tree); slot.im.instanceMatrix.needsUpdate = true;
      slot.shadow.setMatrixAt(slot.si, slot.shade); slot.shadow.instanceMatrix.needsUpdate = true;
      for (const c of cols) this.world.addCollider(c);
    }
  }

  /** 0.5초마다: 먼 집은 인스턴스 · 문 앞 탐색에서 빼고, 가까운 집만 간판 텍스처 */
  update(dt, px, pz) {
    this.px = px; this.pz = pz;
    this.updateT -= dt; if (this.updateT > 0) return;
    this.updateT = 0.5;
    let changed = false;
    for (const e of this.items.values()) {
      const d = Math.hypot(e.data.x - px, e.data.z - pz), near = d < SHOW_R, lifted = e.data.propertyId === this.lifted;
      if (near !== e.near) { e.near = near; changed = true; }
      e.interaction.hidden = e.post.hidden = lifted || d > DOOR_R;
      if (lifted) { disposeSign(e.sign); e.sign = null; }
      else if (!e.sign && d < SIGN_IN) { e.sign = signMesh(`${e.data.ownerName}의 집`, e.matrix); this.world.scene.add(e.sign); }
      else if (e.sign && d > SIGN_OUT) { disposeSign(e.sign); e.sign = null; }
    }
    if (changed) this.rebuild();
  }

  // ---------- 옮기는 동안 내 집 들어 올리기 ----------
  //  옛 자리가 걸어 다니며 고르는 길을 막지 않게: 몸통 충돌체 · 겉모습 · 간판 · 문 앞 E 를 뺌 (반투명 새 집만 보임)
  lift(id) {
    this.land();
    const e = this.items.get(id); if (!e) return;
    this.lifted = id;
    this.world.removeCollider(e.collider);
    for (const c of e.yardCols) this.world.removeCollider(c);
    if (e.yard) e.yard.visible = false;
    disposeSign(e.sign); e.sign = null;
    e.interaction.hidden = e.post.hidden = true;
    this.rebuild();
  }
  /** 내려놓기 (그만두면 옛 자리 · 옮겼으면 put 한 새 자리) → 되살린 집의 몸통 충돌체 (없으면 null) */
  land() {
    const e = this.lifted != null && this.items.get(this.lifted);
    this.lifted = null;
    if (!e) return null;
    this.world.addCollider(e.collider);
    for (const c of e.yardCols) this.world.addCollider(c);
    if (e.yard) e.yard.visible = true;
    this.updateT = 0; // 다음 update 에서 문 앞 E · 간판 다시
    this.rebuild();
    return e.collider;
  }

  // ---------- 놓을 자리 ----------
  /** 지을 수 없으면 이유 (homeSites.HOME_SPOT_REASONS 키), 지을 수 있으면 null. ignore: 옮기는 내 집 */
  placementError(x, z, rot, ignore = null) {
    const err = homeSpotError(HOME_MASK, x, z, rot, this.list(), ignore);
    if (err) return err;
    const w = this.world, rect = homeRect(x, z, rot), own = ignore && this.items.get(ignore);
    const seen = new Set();
    for (let gz = Math.floor(rect.z0 / 4); gz <= Math.floor(rect.z1 / 4); gz++) for (let gx = Math.floor(rect.x0 / 4); gx <= Math.floor(rect.x1 / 4); gx++) {
      for (const c of w.cgrid?.get(gx * 1000 + gz) || []) {
        if (seen.has(c) || c.decor || (own && c === own.collider)) continue;
        seen.add(c);
        if (rectHitsCollider(rect, c)) return 'BLOCKED';
      }
    }
    // 문 · 입구 같은 상호작용 자리(다른 집 문 포함)가 집 자리에 걸리면 안 됨
    if (w.interactables.some((it) => !it.hidden && it !== own?.interaction && it !== own?.post && inRect(rect, it.x, it.z, 1))) return 'BLOCKED';
    return null;
  }
  showGhost(x, z, rot, look, ok) {
    const key = lookKey(look.style, look.roof, look.wall, look.level);
    if (!this.ghost || this.ghost.key !== key) {
      this.hideGhost();
      const g = new THREE.Group();
      const mat = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.6, depthWrite: false });
      const [style, roof, wall, level] = key.split('|');
      g.add(new THREE.Mesh(shell(style, roof, wall, +level), mat));
      const f = HOME_RULES.footprint, pad = new THREE.Mesh(new THREE.PlaneGeometry(f.x1 - f.x0, f.z1 - f.z0).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: '#7fcb98', transparent: true, opacity: 0.35, depthWrite: false }));
      pad.position.set((f.x0 + f.x1) / 2, 0.06, (f.z0 + f.z1) / 2); g.add(pad);
      g.scale.setScalar(HOME_RULES.scale);
      this.world.scene.add(g);
      this.ghost = { key, group: g, pad, mat };
    }
    const { group, pad } = this.ghost;
    group.position.set(x, this.world.groundY?.(x, z) || 0, z); group.rotation.y = homeYaw(rot);
    pad.material.color.set(ok ? '#7fcb98' : '#ff6b6b');
  }
  hideGhost() {
    if (!this.ghost) return;
    this.ghost.group.removeFromParent();
    this.ghost.mat.dispose(); this.ghost.pad.material.dispose(); this.ghost.pad.geometry.dispose();
    this.ghost = null;
  }
}

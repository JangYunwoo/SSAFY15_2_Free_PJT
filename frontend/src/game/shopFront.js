// ============================================================
//  동글서울 가게 겉모습 키트 (동숲 상점 느낌): 금속 박공지붕 · 아치 간판 · 물결 테 줄무늬 차양 · 쌍여닫이 문
//  나무 데크 · 깃발 줄 · 문 앞 소품 (칠판 입간판 · 물뿌리개 화분 · 꽃 상자 · 뽑기 기계 · 장바구니 · 카트 · 덩굴 · 벽등)
//  좌표: 건물 가운데 바닥 기준 · 정면은 +z (z = d/2) · M = Merger (city.js) · add(mesh) = 그룹에 붙이기
//  창 유리는 M.pane 이라 밤에 불이 켜짐 (Merger 가 밤 불빛으로 칠함)
// ============================================================
import * as THREE from 'three';
import { rbox, toonMat } from './toon.js';
import { canvasTexture, FONT } from './textures.js';
import { bloom, flowerPot, PETAL, ROUND, LEAF, LEAF_DK, rng } from './flowerKit.js';

const WOOD = '#c98a50', WOOD_DK = '#9a6236', CREAM = '#fff8ec', IRON = '#55504a';
const FLOWERS = ['#ff8fa3', '#ffd166', '#ffffff', '#ff6b6b', '#c3a6ff'];
// 차양 물결 테 한 칸: 위가 곧고 아래가 둥근 반원 판 (두께 1 · 가운데 기준 · 아래로 반지름 1)
export const SCALLOP = (() => {
  const sh = new THREE.Shape(); sh.moveTo(-1, 0); sh.absarc(0, 0, 1, Math.PI, Math.PI * 2, false); sh.lineTo(-1, 0);
  return new THREE.ExtrudeGeometry(sh, { depth: 1, bevelEnabled: false, curveSegments: 14 }).translate(0, 0, -0.5).toNonIndexed();
})();

// ---------- 텍스처 ----------
const stripeCache = {};
function stripeTex(a, b) {
  const key = a + b;
  if (stripeCache[key]) return stripeCache[key];
  const c = document.createElement('canvas'); c.width = 64; c.height = 16;
  const g = c.getContext('2d');
  for (let i = 0; i < 4; i++) { g.fillStyle = i % 2 ? b : a; g.fillRect(i * 16, 0, 16, 16); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.repeat.set(3, 1);
  return (stripeCache[key] = t);
}
// 아치 간판 모양 (아래는 반듯, 위는 둥근 지붕처럼) — 판·글씨가 같은 모양
function archPath(ctx2d, w, h, inset = 0) {
  const x0 = inset, x1 = w - inset, y0 = h - inset, yS = h * 0.42 + inset, top = inset;
  ctx2d.beginPath();
  ctx2d.moveTo(x0, y0); ctx2d.lineTo(x1, y0); ctx2d.lineTo(x1, yS);
  ctx2d.quadraticCurveTo(x1, top, w / 2, top); ctx2d.quadraticCurveTo(x0, top, x0, yS);
  ctx2d.closePath();
}
function archTexture(text, { bg, fg, rim, deco }) {
  const W = 512, H = 230, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  archPath(g, W, H); g.fillStyle = rim; g.fill();
  archPath(g, W, H, 14); g.fillStyle = bg; g.fill();
  archPath(g, W, H, 24); g.strokeStyle = fg; g.globalAlpha = 0.35; g.lineWidth = 3; g.stroke(); g.globalAlpha = 1;
  if (deco) { g.fillStyle = fg; g.font = `48px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(deco, W / 2, 62); }
  const lines = String(text).split('\n'), size = lines.length > 1 ? 54 : 70;
  g.fillStyle = fg; g.font = `${size}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  lines.forEach((ln, i) => {
    const y = (deco ? 150 : 135) + (i - (lines.length - 1) / 2) * (size + 6);
    const mw = g.measureText(ln).width, sx = Math.min(1, (W - 70) / mw);
    g.save(); g.translate(W / 2, y); g.scale(sx, 1); g.fillText(ln, 0, 0); g.restore();
  });
  return canvasTexture(c);
}
// 칠판 입간판 글씨
function chalkTexture(text) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 96;
  const g = c.getContext('2d');
  g.fillStyle = '#2f4a3a'; g.fillRect(0, 0, 128, 96);
  g.fillStyle = '#fffaf0'; g.font = `22px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  String(text).split('\n').forEach((ln, i, a) => g.fillText(ln, 64, 48 + (i - (a.length - 1) / 2) * 26));
  g.strokeStyle = '#ffd166'; g.lineWidth = 3; g.beginPath(); g.moveTo(24, 84); g.lineTo(104, 84); g.stroke();
  return canvasTexture(c);
}

// ---------- 부품 ----------
// 아치 간판: 판(테두리 색, 두께) + 앞면 그림 · (x, y=간판 아래 끝, z)
export function archSign(add, text, { w = 2.6, h = 1.15, x = 0, y = 2.6, z = 1.8, bg = '#fff6dc', fg = '#a8452f', rim = '#a8452f', deco = '' } = {}) {
  const shape = new THREE.Shape();
  shape.moveTo(-w / 2, 0); shape.lineTo(w / 2, 0); shape.lineTo(w / 2, h * 0.58);
  shape.quadraticCurveTo(w / 2, h, 0, h); shape.quadraticCurveTo(-w / 2, h, -w / 2, h * 0.58); shape.closePath();
  const board = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.1, bevelEnabled: false }), toonMat(rim));
  board.position.set(x, y, z - 0.1); add(board);
  const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), toonMat({ map: archTexture(text, { bg, fg, rim, deco }), transparent: true, alphaTest: 0.5 }));
  face.position.set(x, y + h / 2, z + 0.006); add(face);
  return face;
}

// 금속 박공지붕 (용마루가 x 방향) · 골판 이음새 줄 · 박공 벽 · 처마 테
export function metalRoof(M, { w, d, y, col, seam, gable, pitch = 0.42, over = 0.42 }) {
  const hd = d / 2 + over, rise = hd * Math.tan(pitch), L = hd / Math.cos(pitch);
  for (const sz of [-1, 1]) {
    M.box(w + 0.6, 0.12, L, col, 0, y + rise / 2 + 0.06, sz * hd / 2, 0, sz * pitch);
    for (let x = -w / 2; x <= w / 2 + 1e-6; x += 0.38) M.box(0.05, 0.05, L, seam, x, y + rise / 2 + 0.14, sz * hd / 2, 0, sz * pitch); // 이음새
    M.box(w + 0.66, 0.1, 0.1, seam, 0, y + 0.02, sz * (hd + 0.02)); // 처마 테
  }
  M.box(w + 0.7, 0.12, 0.16, seam, 0, y + rise + 0.12, 0); // 용마루
  // 박공 벽 (양옆 세모)
  const tri = new THREE.Shape(); tri.moveTo(-d / 2, 0); tri.lineTo(d / 2, 0); tri.lineTo(0, rise * (d / 2) / hd); tri.closePath();
  const g = new THREE.ExtrudeGeometry(tri, { depth: 0.1, bevelEnabled: false }).rotateY(Math.PI / 2).toNonIndexed();
  for (const sx of [-1, 1]) M.geom(g, gable, sx * (w / 2) - 0.05, y, 0);
  return rise;
}

// 줄무늬 차양 + 물결(반원) 테 · 벽 위 끝 (x, top, zWall) 에서 앞으로 depth 만큼 비스듬히
export function awning(M, add, { x = 0, top, zWall, w, depth = 0.7, slope = 0.38, colors }) {
  const aw = new THREE.Mesh(rbox(w, 0.06, depth), toonMat({ map: stripeTex(colors[0], colors[1]) }));
  aw.position.set(x, top - (depth / 2) * Math.sin(slope), zWall + (depth / 2) * Math.cos(slope)); aw.rotation.x = slope; add(aw);
  const ey = top - depth * Math.sin(slope), ez = zWall + depth * Math.cos(slope), n = Math.max(3, Math.round(w / 0.24));
  for (let i = 0; i < n; i++) M.geom(SCALLOP, colors[i % 2], x - w / 2 + (i + 0.5) * (w / n), ey + 0.01, ez, 0, w / n / 2, 0.1, 0.03); // 물결 테 (반원 판)
  for (const sx of [-1, 1]) M.box(0.04, 0.04, depth, IRON, x + sx * (w / 2 - 0.04), top - (depth / 2) * Math.sin(slope) - 0.05, zWall + (depth / 2) * Math.cos(slope), 0, slope); // 받침살
}

// 쌍여닫이 문: style 'window'(위쪽 네 칸 유리) | 'x'(유리 + X 살) · 문틀 · 손잡이
export function doubleDoor(M, { x = 0, z, w = 1.2, h = 1.85, y0 = 0.2, color, frame = CREAM, style = 'window', glass = '#fff3c4' }) {
  const lw = w / 2 - 0.04;
  M.box(w + 0.2, h + 0.14, 0.1, frame, x, y0 + (h + 0.14) / 2, z); // 문틀
  for (const sx of [-1, 1]) {
    const cx = x + sx * (lw / 2 + 0.02);
    M.box(lw, h, 0.08, color, cx, y0 + h / 2, z + 0.05);
    if (style === 'x') {
      M.pane(lw - 0.16, h * 0.62, 0.04, glass, cx, y0 + h * 0.6, z + 0.09);
      const a = Math.atan2(h * 0.62, lw - 0.16), L = Math.hypot(h * 0.62, lw - 0.16);
      for (const s of [-1, 1]) M.box(0.05, L, 0.03, color, cx, y0 + h * 0.6, z + 0.12, 0, 0, s * (Math.PI / 2 - a));
    } else {
      M.pane(lw - 0.2, h * 0.36, 0.04, glass, cx, y0 + h * 0.7, z + 0.09);
      M.box(lw - 0.2, h * 0.3, 0.03, frame, cx, y0 + h * 0.25, z + 0.1); // 아래 판
    }
    M.box(0.04, 0.26, 0.05, IRON, x + sx * 0.08, y0 + h * 0.48, z + 0.13); // 손잡이
  }
}

// 진열창: 틀 · 유리(밤에 불) · 창턱 꽃 상자 · 안에 진열품 (items: [색, 모양] · 'box' | 'ball' | 'tall')
export function shopWindow(M, { x, y, z, w = 1.2, h = 1.0, frame = CREAM, glass = '#fff3c4', items = [], flowers = true }) {
  M.box(w + 0.16, h + 0.16, 0.08, frame, x, y, z);
  M.pane(w, h, 0.05, glass, x, y, z + 0.04);
  items.forEach(([c, kind], i) => {
    const ix = x - w / 2 + (i + 0.5) * (w / items.length), iz = z - 0.18;
    if (kind === 'ball') M.sphere(0.13, c, ix, y - h / 2 + 0.2, iz);
    else if (kind === 'tall') M.box(0.16, 0.42, 0.14, c, ix, y - h / 2 + 0.28, iz);
    else M.box(0.24, 0.2, 0.16, c, ix, y - h / 2 + 0.17, iz);
  });
  if (flowers) {
    // 창턱 꽃 상자: 나무 상자 · 위 테 · 흙 + 광화문광장과 같은 꽃 (튤립 · 코스모스 · 아네모네 · 장미 · 앞을 봄) · 앞으로 늘어진 잎
    const by = y - h / 2 - 0.14, top = by + 0.09;
    M.box(w + 0.1, 0.18, 0.24, WOOD, x, by, z + 0.16);
    M.box(w + 0.14, 0.035, 0.28, WOOD_DK, x, top, z + 0.16);
    M.box(w, 0.02, 0.18, '#6b4a33', x, top + 0.01, z + 0.16);
    const seed = Math.round(Math.abs(x) * 7 + 3);
    // 꽃은 앞으로 기울여 꽃 얼굴이 길 쪽(보는 사람)을 봄 (위로 뻗으면 창 아래에서 줄기만 보였음)
    flowerPot(M, { x0: x - w / 2 + 0.06, x1: x + w / 2 - 0.06, z0: z + 0.09, z1: z + 0.23, y: top + 0.02, n: 8, k: 0.66, hk: 0.45, seed, kinds: ['tulip', 'cosmos', 'anemone', 'rose'], lean: 1.0 });
    trailingLeaves(M, { x0: x - w / 2, x1: x + w / 2, y: top, z: z + 0.29, seed });
  }
}

// 나무 데크 (정면 앞, 판자 줄 · 앞 끝 테)
export function deck(M, { w, z0, depth = 0.85, y = 0.07 }) {
  M.box(w, y * 2, depth, WOOD, 0, y / 2 + 0.005, z0 + depth / 2);
  for (let i = 1; i < 5; i++) M.box(w, 0.012, 0.025, WOOD_DK, 0, y + 0.012, z0 + (i * depth) / 5);
  M.box(w + 0.04, y * 2 + 0.02, 0.06, WOOD_DK, 0, y / 2 + 0.005, z0 + depth);
}

// 깃발 줄 (x0 → x1, 가운데가 sag 만큼 처짐)
const flagGeo = (() => { const s = new THREE.Shape(); s.moveTo(-0.09, 0); s.lineTo(0.09, 0); s.lineTo(0, -0.18); s.closePath(); return new THREE.ShapeGeometry(s).toNonIndexed(); })();
export function bunting(M, { x0, x1, y, z, sag = 0.18, colors = ['#ff8fa3', '#ffd166', '#7bc8f6', '#a5e07f', '#c3a6ff'] }) {
  const n = Math.max(4, Math.round((x1 - x0) / 0.28));
  for (let i = 0; i <= n; i++) {
    const u = i / n, x = x0 + (x1 - x0) * u, yy = y - sag * 4 * u * (1 - u);
    if (i < n) { const u2 = (i + 1) / n, x2 = x0 + (x1 - x0) * u2, y2 = y - sag * 4 * u2 * (1 - u2); M.box(Math.hypot(x2 - x, y2 - yy), 0.015, 0.015, IRON, (x + x2) / 2, (yy + y2) / 2, z, 0, 0, Math.atan2(y2 - yy, x2 - x)); }
    if (i > 0 && i < n) M.geom(flagGeo, colors[i % colors.length], x, yy, z + 0.01);
  }
}

// ---------- 소품 ----------
export function easel(M, add, { x, z, text = '오늘의\n추천!', ry = 0 }) {
  for (const s of [-1, 1]) M.box(0.05, 0.95, 0.05, WOOD_DK, x + s * 0.22, 0.47, z + 0.08, ry, -0.18);
  M.box(0.05, 0.9, 0.05, WOOD_DK, x, 0.45, z - 0.12, ry, 0.25);
  M.box(0.58, 0.46, 0.05, WOOD, x, 0.82, z + 0.12, ry, -0.18);
  const b = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.38), toonMat({ map: chalkTexture(text) }));
  b.position.set(x, 0.82, z + 0.15); b.rotation.set(-0.18, ry, 0); add(b);
}
export function wateringCan(M, { x, z, col = '#4f8f6a' }) {
  M.cyl(0.13, 0.15, 0.26, col, x, 0.13, z, 12);
  M.box(0.05, 0.05, 0.32, col, x + 0.16, 0.22, z, 0, 0, -0.6);
  M.box(0.2, 0.04, 0.04, col, x - 0.02, 0.33, z);
  M.cyl(0.11, 0.11, 0.02, '#6b4a33', x, 0.255, z, 12); // 흙
  // 물뿌리개에 꽂은 빨강 · 분홍 튤립 셋 (광화문광장 튤립과 같은 꽃잎 컵)
  const r = rng(Math.round(Math.abs(x * 13 + z * 7)) + 5);
  for (const [dx, dz] of [[-0.05, -0.04], [0.05, 0.0], [-0.02, 0.06]]) bloom(M, 'tulip', x + dx, z + dz, 0.9, r, 0.25, 0.85);
}
export function planterBox(M, { x, z, w = 0.9, col = WOOD }) {
  M.box(w, 0.32, 0.36, col, x, 0.16, z);
  M.box(w + 0.04, 0.05, 0.4, WOOD_DK, x, 0.33, z);
  M.box(w - 0.08, 0.02, 0.28, '#6b4a33', x, 0.35, z); // 흙
  flowerPot(M, { x0: x - w / 2 + 0.06, x1: x + w / 2 - 0.06, z0: z - 0.13, z1: z + 0.13, y: 0.36, n: 6, k: 0.8, seed: Math.round(Math.abs(x * 11)) + 2, kinds: ['tulip', 'cosmos', 'anemone', 'rose'] });
  trailingLeaves(M, { x0: x - w / 2, x1: x + w / 2, y: 0.35, z: z + 0.2, seed: 4 });
}
// 상자 앞 가장자리로 늘어진 둥근 잎 (꽃 상자 · 화분 앞면이 밋밋하지 않게)
function trailingLeaves(M, { x0, x1, y, z, seed = 1 }) {
  const r = rng(seed);
  for (let x = x0 + 0.05; x < x1 - 0.02; x += 0.08) {
    const len = 0.045 + r() * 0.03, a = -Math.PI / 2 + (r() - 0.5) * 0.8;
    M.geom(ROUND, r() < 0.5 ? LEAF : LEAF_DK, x + Math.cos(a) * len * 0.6, y - 0.02 + Math.sin(a) * len * 0.6, z + r() * 0.01, -a, len, 0.012, len * 0.6, Math.PI / 2 - 0.25);
  }
}
// 뽑기 기계: 넓은 발 · 기둥 · 몸통 (은색 동전판 · 동전 구멍 · 돌리는 손잡이 · 뽑기 구멍과 덮개) · 은색 테 · 유리 공(속 사탕이 비침) · 뚜껑
//  add 가 있으면 유리를 반투명 메시로 따로 붙임 (Merger 는 한 재질이라 투명이 안 됨) · 없으면 예전처럼 불투명 공
const SILVER = '#d5dae0', SILVER_DK = '#9aa1ab', CANDY = ['#ff6b6b', '#ffd166', '#7bc8f6', '#a5e07f', '#c3a6ff', '#ff8fa3', '#ffffff', '#ff9a5c'];
let glassMat = null;
export function gumball(M, { x, z, col = '#ff6b6b', add = null }) {
  M.cyl(0.17, 0.2, 0.05, col, x, 0.025, z, 18);                  // 발
  M.cyl(0.05, 0.06, 0.48, col, x, 0.29, z, 12);                   // 기둥
  M.cyl(0.08, 0.1, 0.04, SILVER, x, 0.53, z, 14);                 // 기둥 위 이음새
  M.box(0.3, 0.26, 0.3, col, x, 0.68, z);                         // 몸통
  M.box(0.18, 0.13, 0.02, SILVER, x, 0.72, z + 0.155);            // 앞 동전판
  M.box(0.05, 0.012, 0.01, '#3b3b44', x - 0.045, 0.765, z + 0.167); // 동전 구멍
  M.sphere(0.045, SILVER_DK, x + 0.03, 0.71, z + 0.17, 1, 1, 0.35); // 돌리는 손잡이 (판)
  M.box(0.075, 0.016, 0.016, SILVER, x + 0.03, 0.71, z + 0.185);   // 손잡이 막대
  M.box(0.11, 0.07, 0.03, '#3b3b44', x, 0.6, z + 0.155);          // 뽑기 구멍
  M.box(0.11, 0.035, 0.02, SILVER, x, 0.63, z + 0.172, 0, -0.35); // 구멍 덮개 (살짝 들림)
  M.cyl(0.16, 0.165, 0.035, SILVER, x, 0.82, z, 20);              // 유리 받침 테
  // 유리 공 속 사탕: 아래부터 층층이 (공 안쪽에만)
  const R = 0.2, cy = 0.99, ball = 0.04;
  let n = 0;
  for (let y = 0.86; y < cy + 0.04; y += 0.065) {
    const rr = Math.sqrt(Math.max(0, R * R - (y - cy) ** 2)) - ball - 0.012;
    if (rr <= 0) continue;
    const cnt = Math.max(1, Math.floor((2 * Math.PI * rr) / (ball * 2.1)));
    for (let i = 0; i < cnt; i++) { const a = (i / cnt) * Math.PI * 2 + y * 9; M.sphere(ball, CANDY[n++ % CANDY.length], x + Math.cos(a) * rr, y, z + Math.sin(a) * rr); }
    M.sphere(ball, CANDY[n++ % CANDY.length], x, y, z);
  }
  if (add) {
    const glass = new THREE.Mesh(new THREE.SphereGeometry(R, 24, 16), glassMat ||= toonMat({ color: '#e6f6ff', transparent: true, opacity: 0.32, depthWrite: false }));
    glass.position.set(x, cy, z); glass.renderOrder = 2; add(glass);
    M.sphere(0.035, '#ffffff', x - 0.09, cy + 0.08, z + 0.15, 0.7, 1.6, 0.3); // 유리 반짝임
  } else M.sphere(R, '#e6f6ff', x, cy, z);
  M.cyl(0.1, 0.12, 0.06, col, x, cy + R - 0.005, z, 16);          // 뚜껑
  M.sphere(0.04, SILVER, x, cy + R + 0.045, z);                   // 뚜껑 꼭지
}
// 장바구니: 짠 무늬 띠 (진한 줄) · 위 테 · 둥근 손잡이 하나 (기둥 둘 + 가로대) · 속에 접은 옷 두 벌
export function basket(M, { x, z, col = '#ffd166', y = 0 }) {
  const dk = '#' + new THREE.Color(col).multiplyScalar(0.8).getHexString(), lt = '#' + new THREE.Color(col).lerp(new THREE.Color('#ffffff'), 0.35).getHexString();
  M.box(0.42, 0.24, 0.3, col, x, y + 0.12, z);
  for (const h of [0.07, 0.15]) M.box(0.424, 0.014, 0.304, dk, x, y + h, z, 0, 0, 0, true); // 짠 무늬 띠 (얇게)
  for (let i = -2; i <= 2; i++) M.box(0.008, 0.2, 0.303, dk, x + i * 0.08, y + 0.12, z, 0, 0, 0, true); // 세로 살
  M.box(0.44, 0.035, 0.32, lt, x, y + 0.245, z);                   // 위 테
  M.box(0.3, 0.05, 0.2, '#fff8ec', x - 0.02, y + 0.255, z - 0.02, 0.15); // 접은 흰 옷
  M.box(0.24, 0.045, 0.16, '#7bc8f6', x + 0.04, y + 0.28, z + 0.02, -0.2); // 접은 하늘색 옷
  for (const s of [-1, 1]) M.box(0.03, 0.2, 0.03, lt, x + s * 0.13, y + 0.34, z);
  M.box(0.29, 0.03, 0.035, lt, x, y + 0.445, z);                  // 손잡이 가로대
  M.box(0.12, 0.034, 0.04, dk, x, y + 0.445, z);                  // 손잡이 감싼 부분
}
// 쇼핑 카트: 철망 바구니 (바닥 · 모서리 기둥 · 위 테 · 가로 · 세로 살) · 빨간 손잡이 · 아래 받침 선반 · 비스듬한 다리 · 바퀴 넷 (ry 로 통째로 돌림)
export function cart(M, { x, z, ry = 0, y = 0 }) {
  const c = Math.cos(ry), sn = Math.sin(ry), W = '#c9ced6', WD = '#9aa1ab';
  const P = (lx, lz) => [x + lx * c + lz * sn, z - lx * sn + lz * c];
  const bar = (w, h, d, col, lx, yy, lz, rx = 0, rz = 0) => { const [px, pz] = P(lx, lz); M.box(w, h, d, col, px, y + yy, pz, ry, rx, rz, true); };
  const L = 0.56, D2 = 0.19, y0 = 0.42, y1 = 0.74;
  bar(L, 0.02, D2 * 2, WD, 0, y0, 0);                                                      // 바닥
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) bar(0.022, y1 - y0, 0.022, W, sx * L / 2, (y0 + y1) / 2, sz * D2); // 모서리 기둥
  for (const sz of [-1, 1]) { bar(L, 0.024, 0.024, W, 0, y1, sz * D2); for (const yy of [0.52, 0.63]) bar(L, 0.012, 0.012, W, 0, yy, sz * D2); for (let i = -2; i <= 2; i++) bar(0.012, y1 - y0, 0.012, W, i * 0.11, (y0 + y1) / 2, sz * D2); } // 긴 옆면
  for (const sx of [-1, 1]) { bar(0.024, 0.024, D2 * 2, W, sx * L / 2, y1, 0); for (const yy of [0.52, 0.63]) bar(0.012, 0.012, D2 * 2, W, sx * L / 2, yy, 0); for (const lz of [-0.09, 0, 0.09]) bar(0.012, y1 - y0, 0.012, W, sx * L / 2, (y0 + y1) / 2, lz); } // 앞뒤
  for (const sz of [-1, 1]) bar(0.03, 0.26, 0.03, W, L / 2 + 0.06, y1 + 0.06, sz * (D2 - 0.02), 0, -0.45); // 손잡이 기둥
  bar(0.04, 0.04, D2 * 2 + 0.02, '#e85a5a', L / 2 + 0.12, y1 + 0.18, 0);                  // 빨간 손잡이
  for (const sz of [-1, 1]) bar(0.03, 0.42, 0.03, WD, 0.14, 0.24, sz * (D2 - 0.03), 0, 0.5); // 비스듬한 다리
  for (const sz of [-1, 1]) bar(0.5, 0.025, 0.025, WD, 0.02, 0.07, sz * (D2 - 0.03));      // 아래 바퀴 틀
  bar(0.42, 0.015, D2 * 2 - 0.08, W, 0.02, 0.16, 0);                                      // 아래 받침 선반
  for (const lx of [-0.22, 0.24]) for (const sz of [-1, 1]) {                             // 바퀴: 포크 + 검은 바퀴 (세운 원판)
    const [px, pz] = P(lx, sz * (D2 - 0.03));
    M.box(0.03, 0.04, 0.03, WD, px, y + 0.065, pz, ry, 0, 0, true);
    M.sphere(0.04, '#3b3b44', px, y + 0.04, pz, 1, 1, 0.45);
  }
}
export function lantern(M, { x, y, z }) {
  M.box(0.05, 0.05, 0.2, IRON, x, y + 0.2, z - 0.1);
  M.box(0.16, 0.06, 0.16, IRON, x, y + 0.16, z);
  M.pane(0.11, 0.18, 0.11, '#fff1c8', x, y, z);
}
// 처마 따라 늘어진 덩굴: 줄기 마디마다 벽을 보고 난 잎 몇 장 (공 대신 납작한 잎) + 군데군데 다섯 장 꽃잎 분홍 꽃
export function vines(M, { x0, x1, y, z, drop = 0.6 }) {
  const r = rng(Math.round((x1 - x0) * 10) + 1);
  for (let x = x0; x <= x1; x += 0.22) {
    const len = 0.15 + Math.abs(Math.sin(x * 4.1)) * drop;
    for (let t = 0; t <= len; t += 0.09) ivyNode(M, x + Math.sin(t * 9) * 0.03, y - t, z, r, (t * 10 + x) % 0.7 < 0.35);
    if (Math.sin(x * 7.3) > 0.6) wallFlower(M, x, y - len, z + 0.03, '#ff8fa3', r);
  }
}
// 담쟁이 마디 하나: 벽에 붙어 앞(+z)을 보는 둥근 잎 3장 (방향 · 크기 · 색을 조금씩 다르게 · 잎 끝이 아래로)
export function ivyNode(M, x, y, z, r, dark = false) {
  for (let i = 0; i < 3; i++) {
    const a = -Math.PI / 2 + (i - 1) * 1.1 + (r() - 0.5) * 0.6, len = 0.055 + r() * 0.025;
    M.geom(ROUND, (i + (dark ? 1 : 0)) % 2 ? LEAF : LEAF_DK, x + Math.cos(a) * len * 0.7, y + Math.sin(a) * len * 0.7, z + r() * 0.02, -a, len, 0.012, len * 0.62, Math.PI / 2 + (r() - 0.5) * 0.4);
  }
}
// 벽에 핀 작은 꽃: 앞을 보는 둥근 꽃잎 다섯 장 + 노란 가운데
function wallFlower(M, x, y, z, c, r) {
  const a0 = r();
  for (let i = 0; i < 5; i++) { const a = a0 + (i / 5) * Math.PI * 2; M.geom(ROUND, c, x + Math.cos(a) * 0.024, y + Math.sin(a) * 0.024, z, -a, 0.026, 0.008, 0.018, Math.PI / 2); }
  M.geom(ROUND, '#ffd166', x, y, z + 0.008, 0, 0.012, 0.008, 0.012, Math.PI / 2);
}

// ---------- 성수동 붉은 벽돌 창고 (카페거리 · 옷가게가 같은 색·부품을 씀) ----------
export const SEONGSU = { brick: '#a8452f', brickDk: '#8a3726', mortar: '#7a2f22', steel: '#2f3238', roof: '#3a3f4a', cream: '#fff8e6', glass: '#cfe8f3' };
// 벽돌 줄눈: 가운데 (x, z) · 폭 w · 깊이 d 벽 상자를 y0 ~ y1 높이로 감싸는 가로줄
export function brickCourses(M, { x = 0, z = 0, w, d, y0, y1, step = 0.35 }) {
  for (let y = y0 + step; y < y1 - 0.05; y += step) M.box(w + 0.02, 0.04, d + 0.02, SEONGSU.mortar, x, y, z);
}

// ---------- 가게 정면 문·창 색 ----------
//  겉모습(shopFront · shops.js building)과 가게 안 입구 벽(interiorEntrance.js)이 같이 씀 → 한쪽만 바꾸면 안 맞음
//  facade: 겉모습 정면 폭 (창 자리 계산) · single: 외문 (building()) · wx·ww: building() 창 자리·폭
export const FRONTS = {
  realty: { facade: 5, door: '#3f5d8a', doorStyle: 'x', trim: '#fffaf3', glass: '#e6f6ff', awnings: ['#8fd6c0', '#ffffff'] },
  boutique: { facade: 4.4, door: SEONGSU.steel, trim: SEONGSU.steel, glass: SEONGSU.glass, awnings: [SEONGSU.steel, SEONGSU.cream] },
  clinic: { facade: 4.4, door: '#e8768f', trim: '#fffafa', glass: '#e6f6ff', awnings: ['#ff8fa3', '#ffffff'] },
  salon: { facade: 4.4, door: '#8a6bc7', trim: '#ffffff', glass: '#e6f6ff', awnings: ['#c3a6ff', '#ffffff'] },
  furniture: { facade: 4.4, door: '#a9473a', trim: '#fff6e2', glass: '#cfe8f3', awnings: ['#ff8a5c', '#ffe08a'] },
  homedecor: { facade: 4.4, door: '#3f7d6e', trim: '#ffffff', glass: '#e6f6ff', awnings: ['#7fc8b3', '#ffffff'] },
  farmshop: { facade: 5, door: '#8a5a32', trim: '#fff8ec', glass: '#cfe8f3', awnings: ['#6e9e3a', '#ffffff'] },
  home: { facade: 4.4, single: true, wx: 1.45, ww: 1.0, door: '#c99468', trim: '#ffffff', glass: '#bfe6f7' },
};

// ---------- 가게 한 채 ----------
// o: { w, d, h, wall, wainscot, base, roof, seam, trim, door, doorStyle, glass, sign:{text, bg, fg, rim, deco}, awnings:[a, b], scallop?
//      items:[[...],[...]] (왼·오른 창 진열품), bunting, deck, vines }
//  반환: { front, top, rise } (z 정면 · 벽 위 높이 · 지붕 높이)
export function shopFront(M, add, o) {
  const { w, d } = o, h = o.h ?? 2.3, base = 0.2, front = d / 2, top = base + h;
  M.box(w + 0.3, base, d + 0.3, o.base ?? '#e8dcc8', 0, base / 2, 0);
  M.box(w, h, d, o.wall, 0, base + h / 2, 0);
  if (o.wainscot) M.box(w + 0.04, 0.55, d + 0.04, o.wainscot, 0, base + 0.275, 0); // 아래 벽판
  for (const sx of [-1, 1]) M.box(0.16, h, 0.16, o.trim, sx * (w / 2), base + h / 2, front); // 정면 모서리 기둥
  M.box(w + 0.12, 0.14, 0.16, o.trim, 0, top - 0.07, front + 0.02); // 위 테
  if (o.deck !== false) deck(M, { w: w + 0.2, z0: front + 0.08 });
  // 문 · 진열창 · 차양
  doubleDoor(M, { z: front, color: o.door, frame: o.trim, style: o.doorStyle, glass: o.glass, y0: base });
  const wx = Math.min(1.45, w / 2 - 0.85), ww = Math.min(1.25, w / 2 - 1.0);
  for (const [i, sx] of [[0, -1], [1, 1]]) {
    shopWindow(M, { x: sx * wx, y: base + 1.1, z: front + 0.01, w: ww, h: 0.95, frame: o.trim, glass: o.glass, items: o.items?.[i] ?? [] });
    if (o.awnings) awning(M, add, { x: sx * wx, top: base + 1.95, zWall: front + 0.04, w: ww + 0.35, depth: 0.55, colors: o.awnings });
  }
  if (o.doorAwning) awning(M, add, { x: 0, top: base + 2.05, zWall: front + 0.04, w: 1.6, depth: 0.5, colors: o.doorAwning });
  // 지붕 · 간판
  const rise = metalRoof(M, { w, d, y: top, col: o.roof, seam: o.seam ?? o.trim, gable: o.wall });
  if (o.sign) archSign(add, o.sign.text, { w: o.sign.w ?? Math.min(2.8, w * 0.62), h: o.sign.h ?? 1.0, y: top - 0.05, z: front + 0.32, bg: o.sign.bg, fg: o.sign.fg, rim: o.sign.rim, deco: o.sign.deco });
  if (o.bunting !== false) bunting(M, { x0: -w / 2 + 0.1, x1: w / 2 - 0.1, y: top - 0.12, z: front + 0.12 });
  if (o.vines) {
    vines(M, { x0: -w / 2, x1: w / 2, y: top - 0.02, z: front + 0.14 });
    // 정면 모서리 기둥을 타고 오르는 담쟁이 (잎 마디 · 군데군데 꽃)
    const r = rng(17);
    for (const sx of [-1, 1]) for (let y = base + 0.3; y < top; y += 0.1) {
      ivyNode(M, sx * (w / 2 + 0.06) + Math.sin(y * 11) * 0.025, y, front + 0.09, r, y % 0.2 < 0.1);
      if (r() < 0.12) wallFlower(M, sx * (w / 2 + 0.08), y, front + 0.12, '#ff8fa3', r);
    }
  }
  for (const sx of [-1, 1]) lantern(M, { x: sx * 0.95, y: base + 1.75, z: front + 0.12 });
  return { front, top, rise, base };
}

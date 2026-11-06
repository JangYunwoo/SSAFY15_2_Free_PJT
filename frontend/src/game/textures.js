// ============================================================
//  동글서울 텍스처: 캔버스로 그린 부드러운 무늬 (도트 X)
//  잔디 얼룩 · 깅엄 광장 · 줄무늬 천막 · 나무 판자 · Jua 글씨 표지판
// ============================================================
import * as THREE from 'three';
import { rng } from './rng.js';
import { softHex } from './toon.js';
export { rng };

// 주아 → 주아에 없는 한글은 Gothic A1 (크기 맞춤) → 고운돋움 (public/fonts/game-fonts.css)
export const FONT = 'Jua, "Gothic A1", "Gowun Dodum", sans-serif';

/**
 * 캔버스 글씨: 글꼴이 글자 범위별 조각(unicode-range)이라 그 글자가 든 조각을 아직 안 받았으면 받은 뒤 다시 그림
 *  (게임 글에 나오는 글자는 엔진이 시작할 때 미리 받음 · 여기는 주민 이름처럼 나중에 들어오는 글자)
 */
export function redrawWhenFontReady(font, text, redraw) {
  const fonts = typeof document !== 'undefined' ? document.fonts : null;
  if (!fonts?.check || !text || fonts.check(font, text)) return;
  fonts.load(font, text).then(redraw, () => {});
}

export function canvasTexture(canvas, repeat = false) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  if (repeat) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}
function rrect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

// 바닥 색 (잔디는 밝은 연두: 햇살 받은 잔디밭 느낌)
export const GROUND = {
  grass: '#68b947', grassLt: '#80c95c', grassDk: '#529e39',
  sand: '#f2cf86', sandDk: '#e0b35e',
  path: '#e4b273', pathDk: '#cd9550',
  dirt: '#d6a46c', dirtDk: '#c28c55', dirtLt: '#e6bf8c', // 흙길 (무늬 없음 · 농장섬 입구)
  soil: '#b8733f', soilDk: '#965730',
  brickGray: '#d5d4d0', // 밝은 회색 벽돌 바닥 (반포한강공원 · 무늬는 셰이더 groundDetail.brick)
  plaza: '#ecdabb', plazaLine: 'rgba(140,100,62,0.24)', // 보도블록: 연한 돌 바닥 + 옅은 줄눈 (예전 분홍 체크무늬는 뺌)
  plazaDark: '#d2bd98', // 같은 보도블록 진한 색 (차로 표시)
  road: '#d6c1a2', roadDk: '#bba383',
  asphalt: '#8b8f99', asphaltDk: '#7a7e88', // 강변도로 (자동차 전용)
  bed: '#d4a764', forest: '#56a83c',
};

// 16×16 바닥 조각 (미니게임 바닥 tileGround · 달리기 모래)
export function drawTile(ctx, ox, oy, type, r) {
  const G = GROUND;
  const base = { grass: G.grass, sand: G.sand, path: G.path, soil: G.soil, bed: G.bed, plaza: G.plaza, road: G.road }[type] || G.grass;
  ctx.fillStyle = base; ctx.fillRect(ox, oy, 16, 16);
  const blob = (col, a, rw, rh) => { ctx.globalAlpha = a; ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(ox + r() * 16, oy + r() * 16, rw, rh, r() * 3, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1; };
  if (type === 'grass') {
    blob(G.grassLt, 0.6, 3 + r() * 3, 2 + r() * 2);
    ctx.strokeStyle = G.grassDk; ctx.lineWidth = 1; ctx.lineCap = 'round';
    if (r() < 0.6) { const x = ox + 2 + r() * 12, y = oy + 3 + r() * 10; ctx.beginPath(); ctx.moveTo(x - 1.5, y); ctx.lineTo(x - 0.5, y + 2.5); ctx.moveTo(x + 1.5, y); ctx.lineTo(x + 0.5, y + 2.5); ctx.stroke(); }
    if (r() < 0.05) { ctx.fillStyle = ['#ffffff', '#ffd166', '#ff8fa3'][(r() * 3) | 0]; ctx.beginPath(); ctx.arc(ox + 3 + r() * 10, oy + 3 + r() * 10, 1.4, 0, 7); ctx.fill(); }
  } else if (type === 'sand') {
    blob(G.sandDk, 0.5, 2 + r() * 2, 1 + r());
  } else if (type === 'path' || type === 'road') {
    blob(type === 'path' ? G.pathDk : G.roadDk, 0.55, 2.5 + r() * 2, 2 + r() * 1.5);
  } else if (type === 'soil') {
    ctx.strokeStyle = G.soilDk; ctx.lineWidth = 1.5; ctx.lineCap = 'round';
    for (let y = 3; y < 16; y += 5) { ctx.beginPath(); ctx.moveTo(ox + 1, oy + y); ctx.lineTo(ox + 15, oy + y); ctx.stroke(); }
  } else if (type === 'plaza') {
    ctx.fillStyle = G.plazaLine;
    ctx.fillRect(ox, oy, 1, 16); ctx.fillRect(ox, oy, 16, 1);
  }
}

export function dirtSideTexture() {
  const [c, ctx] = makeCanvas(32, 32);
  ctx.fillStyle = '#f3e0b6'; ctx.fillRect(0, 0, 32, 32);
  ctx.fillStyle = GROUND.grass; ctx.fillRect(0, 0, 32, 7);
  return canvasTexture(c, true);
}

// 물: 맑은 하늘색 + 옅은 물빛 얼룩 + 가늘게 휜 반짝이는 물결 (가장자리를 넘는 건 반대편에도 그려 이음매 없이 반복)
export function waterTexture() {
  const [c, ctx] = makeCanvas(128, 128);
  const r = rng(3);
  const wrap = (fn) => { for (const ox of [-128, 0, 128]) for (const oy of [-128, 0, 128]) fn(ox, oy); };
  ctx.fillStyle = '#56bfe8'; ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 7; i++) {
    const x = r() * 128, y = r() * 128, rw = 14 + r() * 18, rh = 6 + r() * 6;
    ctx.fillStyle = r() < 0.5 ? 'rgba(130,214,244,0.45)' : 'rgba(64,170,222,0.35)';
    wrap((ox, oy) => { ctx.beginPath(); ctx.ellipse(x + ox, y + oy, rw, rh, 0, 0, Math.PI * 2); ctx.fill(); });
  }
  ctx.lineCap = 'round';
  for (let i = 0; i < 10; i++) {
    const x = r() * 128, y = r() * 128, len = 8 + r() * 16, bend = 1.5 + r() * 2;
    ctx.strokeStyle = `rgba(255,255,255,${0.45 + r() * 0.35})`; ctx.lineWidth = 1.6 + r() * 1.2;
    wrap((ox, oy) => { ctx.beginPath(); ctx.moveTo(x + ox, y + oy); ctx.quadraticCurveTo(x + ox + len / 2, y + oy - bend, x + ox + len, y + oy); ctx.stroke(); });
  }
  return canvasTexture(c, true);
}

export function plankTexture(base = '#e9b98f', dark = '#c99468', light = '#f3cfa8') {
  const [c, ctx] = makeCanvas(64, 64);
  ctx.fillStyle = softHex(base); ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = softHex(dark);
  for (let y = 15; y < 64; y += 16) ctx.fillRect(0, y, 64, 2);
  for (let row = 0; row < 4; row++) ctx.fillRect((row * 27) % 64, row * 16, 2, 15);
  ctx.globalAlpha = 0.5; ctx.fillStyle = softHex(light);
  for (let row = 0; row < 4; row++) ctx.fillRect(6 + row * 11, row * 16 + 5, 14, 2);
  ctx.globalAlpha = 1;
  return canvasTexture(c, true);
}

// 붉은 갈색 벽돌 바닥 (광화문광장 · 시청 앞마당 · 청계광장 안내소): 한 장 = 1칸 · 벽돌 0.5 × 0.25 칸 어긋나게 쌓기 · 벽돌마다 색을 조금씩 달리
//  2026-10-30: 너무 붉어서 채도를 0.82 배로 낮추고 색상을 4° 갈색 쪽으로 (예전 #c97a58 · #a9604a · #c27050 · #d08563 · #bd6c4f)
export const BRICK_PAVE = Object.freeze({ base: '#bf8462', joint: '#a06a53', shades: Object.freeze(['#b87b5a', '#c68f6d', '#b37759']) });
export function brickPaveTexture(base = BRICK_PAVE.base, joint = BRICK_PAVE.joint) {
  const [c, ctx] = makeCanvas(64, 64), r = rng(11), SH = BRICK_PAVE.shades;
  ctx.fillStyle = softHex(joint); ctx.fillRect(0, 0, 64, 64);
  for (let row = 0; row < 4; row++) for (let i = -1; i < 2; i++) {
    ctx.fillStyle = softHex(r() < 0.55 ? base : SH[(r() * SH.length) | 0]);
    ctx.fillRect(i * 32 + (row % 2) * 16 + 1, row * 16 + 1, 30, 14);
  }
  return canvasTexture(c, true);
}

// 분홍 기와 (원래 동글서울 단독주택 지붕 색)
export function roofTexture() {
  const [c, ctx] = makeCanvas(64, 64);
  ctx.fillStyle = '#ff9fb0'; ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = '#f08a9e';
  for (let y = 0; y < 64; y += 16) for (let x = (y / 16) % 2 ? 0 : 16; x < 64; x += 32) { ctx.beginPath(); ctx.arc(x + 16, y + 16, 15, 0, Math.PI); ctx.fill(); }
  return canvasTexture(c, true);
}

export function stripeTexture(a = '#ff8fa3', b = '#ffffff') {
  const [c, ctx] = makeCanvas(64, 16);
  for (let i = 0; i < 4; i++) { ctx.fillStyle = i % 2 ? softHex(b) : softHex(a); ctx.fillRect(i * 16, 0, 16, 16); }
  return canvasTexture(c, true);
}

// 시계판 (시청 시계탑): 크림색 판 · 짙은 테두리 · 12시간 눈금 (3 · 6 · 9 · 12 는 굵게) · 바늘은 모델이 따로
export function clockFaceTexture() {
  const [c, ctx] = makeCanvas(128, 128);
  ctx.fillStyle = '#fbf3df'; ctx.beginPath(); ctx.arc(64, 64, 60, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#5b4a3a'; ctx.lineWidth = 7; ctx.beginPath(); ctx.arc(64, 64, 56, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#5b4a3a';
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2, big = i % 3 === 0, r0 = big ? 38 : 42;
    ctx.save(); ctx.translate(64 + Math.sin(a) * r0, 64 - Math.cos(a) * r0); ctx.rotate(a);
    ctx.fillRect(big ? -3 : -1.5, 0, big ? 6 : 3, big ? 10 : 6); ctx.restore();
  }
  return canvasTexture(c);
}

// 표지판: 둥근 크림색 판 + 나무 테두리 + Jua 글씨 (작은 크기로 불러도 4배로 크게 그림)
export function signTexture(text, { w = 128, h = 48, bg = '#fff6dc', fg = '#6b4f2e', size = 16 } = {}) {
  const S = 4, [c, ctx] = makeCanvas(w * S, h * S), font = `${size * 1.08}px ${FONT}`;
  const draw = () => {
    ctx.setTransform(S, 0, 0, S, 0, 0); ctx.clearRect(0, 0, w, h);
    const plain = bg === '#c98a46' || bg === '#fff6dc';
    ctx.fillStyle = plain ? '#fff6dc' : softHex(bg); ctx.fillRect(0, 0, w, h);
    const bw = Math.max(2, Math.min(w, h) * 0.07);
    ctx.strokeStyle = plain ? '#d8b88a' : 'rgba(107,79,46,0.35)'; ctx.lineWidth = bw;
    rrect(ctx, bw / 2, bw / 2, w - bw, h - bw, Math.min(w, h) * 0.18); ctx.stroke();
    ctx.fillStyle = fg === '#3f1d0b' ? '#6b4f2e' : fg;
    ctx.font = font;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const lines = String(text).split('\n');
    lines.forEach((ln, i) => {
      const y = h / 2 + (i - (lines.length - 1) / 2) * (size + 2) + 1;
      const mw = ctx.measureText(ln).width, sx = Math.min(1, (w - bw * 3) / mw);
      ctx.save(); ctx.translate(w / 2, y); ctx.scale(sx, 1); ctx.fillText(ln, 0, 0); ctx.restore();
    });
  };
  draw();
  const tex = canvasTexture(c);
  // 그 글자의 글꼴 조각이 아직 없으면 (주민 이름 · 입력한 글) 받은 뒤 다시 그림
  redrawWhenFontReady(font, String(text), () => { draw(); tex.needsUpdate = true; });
  return tex;
}

// 랜드마크 외벽 (부드러운 창문 무늬)
export function wallTexture(kind) {
  const [c, ctx] = makeCanvas(64, 64);
  const P = {
    brick: ['#f2b8a0', '#e8a58c', '#bfe6f7'], tan: ['#f5dcbc', '#e9c9a0', '#bfe6f7'], stucco: ['#fff8ec', '#f1e6d4', '#bfe6f7'],
    apt: ['#fff8ec', '#efe6d8', '#bfe6f7'], glass: ['#bfe0f5', '#a6d0ec', '#e6f6ff'], glass2: ['#bfeee6', '#a5dcd5', '#e9fffb'], glass3: ['#d8e4ef', '#c2d2e2', '#f2f8ff'],
    hanok: ['#fff8ec', '#c99468', '#f6e3c0'], stone: ['#ece4d6', '#ddd2c0', '#9bb4c8'],
  }[kind] || ['#fff8ec', '#efe6d8', '#bfe6f7'];
  ctx.fillStyle = P[0]; ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = P[1]; ctx.fillRect(0, 30, 64, 4); ctx.fillRect(0, 62, 64, 2);
  for (const fy of [6, 38]) for (const fx of [8, 38]) { ctx.fillStyle = P[2]; rrect(ctx, fx, fy, 18, 18, 5); ctx.fill(); ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.fillRect(fx + 4, fy + 4, 4, 8); }
  return canvasTexture(c, true);
}

export function giwaTexture() {
  const [c, ctx] = makeCanvas(64, 64);
  ctx.fillStyle = '#8b9ab0'; ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = '#7a8aa2'; for (let x = 0; x < 64; x += 16) ctx.fillRect(x, 0, 5, 64);
  return canvasTexture(c, true);
}

// ---------- 바닥 디테일 (땅 그림 위에 촘촘히 반복해 겹침) ----------
//  땅 그림은 한 칸에 8px뿐이라 돌 하나하나를 못 그려서, 256px 무늬를 세계 좌표로 반복해 셰이더에서 곱함
//  pave: 광장 보도블록 · cobble: 길 자갈돌 → 흑백 곱하기 값 (128 = 그대로, 셰이더에서 ×2)
//  grass: 잔디 결 · 떨어진 잎 → 색 + 덮는 정도(알파)
export const DETAIL_SPAN = { pave: 3, cobble: 3, grass: 4, brick: 2 }; // 무늬 한 장이 덮는 세계 크기
let DETAIL = null;
export function groundDetail() {
  if (DETAIL) return DETAIL;
  const S = 256, r = rng(7);
  const make = (draw, color) => {
    const [c, g] = makeCanvas(S, S);
    draw(g);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
    return t;
  };
  const gray = (v) => { const n = Math.round(Math.max(0, Math.min(1, v / 2)) * 255); return `rgb(${n},${n},${n})`; };
  // 가장자리를 넘는 돌은 반대편에도 그려서 이음매 없이 반복
  const wrap = (fn) => { for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) fn(ox, oy); };
  const stone = (g, x, y, w, h, rad, tone) => {
    wrap((ox, oy) => {
      g.fillStyle = gray(tone * 0.9); rrect(g, x + ox, y + oy + 1.5, w, h, rad); g.fill();          // 아래쪽 그늘
      g.fillStyle = gray(tone); rrect(g, x + ox, y + oy, w, h - 1.5, rad); g.fill();
      g.fillStyle = gray(tone * 1.07); rrect(g, x + ox + 2, y + oy + 1, w - 4, Math.max(2, h * 0.28), rad * 0.6); g.fill(); // 위쪽 빛
    });
  };
  DETAIL = {
    // 광장: 엇갈려 쌓은 직사각 보도블록 (32×16px = 0.375×0.19칸)
    pave: make((g) => {
      g.fillStyle = gray(0.8); g.fillRect(0, 0, S, S);
      for (let row = 0; row < S / 16; row++) for (let col = 0; col < S / 32; col++) {
        const x = col * 32 + (row % 2) * 16 + 1, y = row * 16 + 1;
        stone(g, x, y, 30, 14, 3, 0.96 + r() * 0.1);
      }
    }),
    // 밝은 회색 벽돌 (반포한강공원 · 도시 공원): 엇갈려 쌓은 벽돌 64×32px = 0.5×0.25칸 · 줄눈이 또렷하게
    brick: make((g) => {
      g.fillStyle = gray(0.72); g.fillRect(0, 0, S, S);
      for (let row = 0; row < S / 32; row++) for (let col = -1; col < S / 64; col++) {
        const x = col * 64 + (row % 2) * 32 + 2, y = row * 32 + 2;
        stone(g, x, y, 60, 28, 2.5, 0.95 + r() * 0.1);
      }
    }),
    // 길: 크기가 조금씩 다른 둥근 자갈돌
    cobble: make((g) => {
      g.fillStyle = gray(0.74); g.fillRect(0, 0, S, S);
      const N = 8, cell = S / N;
      for (let row = 0; row < N; row++) for (let col = 0; col < N; col++) {
        const w = cell - 4 - r() * 6, h = cell - 4 - r() * 6;
        const x = col * cell + (row % 2) * cell * 0.5 + (cell - w) / 2 + (r() - 0.5) * 3, y = row * cell + (cell - h) / 2 + (r() - 0.5) * 3;
        stone(g, x, y, w, h, Math.min(w, h) * 0.38, 0.94 + r() * 0.14);
      }
    }),
    // 잔디: 작은 삼각 풀잎 무늬 (밝은 것·짙은 것을 섞어 잔디밭 결) + 드문드문 떨어진 잎
    grass: make((g) => {
      for (let i = 0; i < 300; i++) {
        const x = r() * S, y = r() * S, light = r() < 0.55, s = 3 + r() * 3, a = (r() - 0.5) * 0.8;
        g.fillStyle = light ? 'rgba(186,232,120,0.42)' : 'rgba(62,138,40,0.26)';
        wrap((ox, oy) => {
          const cx = x + ox, cy = y + oy;
          g.beginPath();
          g.moveTo(cx + Math.sin(a) * s, cy - Math.cos(a) * s);
          g.lineTo(cx - s * 0.55, cy + s * 0.4); g.lineTo(cx + s * 0.55, cy + s * 0.4);
          g.closePath(); g.fill();
        });
      }
      const leaves = ['#e2a23b', '#d9773a', '#f0c24f', '#c9612f'];
      for (let i = 0; i < 14; i++) {
        const x = r() * S, y = r() * S, a = r() * Math.PI, col = leaves[(r() * leaves.length) | 0];
        g.fillStyle = col; g.globalAlpha = 0.9;
        wrap((ox, oy) => { g.beginPath(); g.ellipse(x + ox, y + oy, 4, 2.2, a, 0, Math.PI * 2); g.fill(); });
        g.globalAlpha = 1;
      }
    }, true),
  };
  return DETAIL;
}

// 간판 글씨만 (바탕 투명): 굵고 둥근 Jua 글씨 + 두꺼운 테두리 · 간판 판 위에 겹쳐 붙임 (홍대 인형뽑기 · 코인노래방)
export function letterTexture(text, { w = 160, h = 40, size = 28, fg = '#ffe14f', stroke = '#5a2a86', line = 6 } = {}) {
  const S = 4, [c, ctx] = makeCanvas(w * S, h * S);
  ctx.scale(S, S);
  ctx.font = `${size}px ${FONT}`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const sx = Math.min(1, (w - line * 2) / ctx.measureText(text).width);
  ctx.translate(w / 2, h / 2 + 1); ctx.scale(sx, 1);
  ctx.lineJoin = 'round'; ctx.lineWidth = line; ctx.strokeStyle = stroke; ctx.strokeText(text, 0, 0);
  ctx.fillStyle = fg; ctx.fillText(text, 0, 0);
  return canvasTexture(c);
}

// 홍대 놀이터 그래피티 벽: 파스텔 바탕에 동글동글한 글자·별·하트·물방울 낙서 (씨앗마다 같은 그림)
export function graffitiTexture(seed = 1, { w = 256, h = 96, words = ['HONGDAE', 'PLAY', '홍대'] } = {}) {
  let sd = seed * 9301 + 49297; const r = () => { sd = (sd * 16807) % 2147483647; return (sd - 1) / 2147483646; };
  const [c, ctx] = makeCanvas(w, h);
  const BG = ['#ffd6e0', '#c8f0e0', '#d6e4ff', '#fff1b8'], INK = ['#ff5fa2', '#3fc1c9', '#8a63d2', '#ffb627', '#4caf50', '#ff7043', '#2f7fd8'];
  ctx.fillStyle = BG[seed % BG.length]; ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 9; i++) { ctx.fillStyle = INK[(i + seed) % INK.length] + '55'; ctx.beginPath(); ctx.arc(r() * w, r() * h, 10 + r() * 26, 0, Math.PI * 2); ctx.fill(); } // 번진 물감 얼룩
  for (let i = 0; i < 3; i++) {
    const word = words[(i + seed) % words.length], x = 12 + r() * (w * 0.45), y = 28 + i * 26 + r() * 6, size = 20 + r() * 10;
    ctx.save(); ctx.translate(x, y); ctx.rotate((r() - 0.5) * 0.35);
    ctx.font = `bold ${size}px ${FONT}`; ctx.lineJoin = 'round';
    ctx.lineWidth = 6; ctx.strokeStyle = '#2b2233'; ctx.strokeText(word, 0, 0);
    ctx.fillStyle = INK[(i * 3 + seed) % INK.length]; ctx.fillText(word, 0, 0);
    ctx.restore();
  }
  for (let i = 0; i < 6; i++) { // 별·하트 낙서
    const x = r() * w, y = r() * h, s = 5 + r() * 7; ctx.fillStyle = INK[(i + 2) % INK.length]; ctx.strokeStyle = '#2b2233'; ctx.lineWidth = 2; ctx.beginPath();
    if (i % 2) { for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2 - Math.PI / 2, rr = k % 2 ? s * 0.45 : s; ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } }
    else { ctx.moveTo(x, y + s * 0.8); ctx.bezierCurveTo(x - s * 1.4, y - s * 0.2, x - s * 0.4, y - s * 1.2, x, y - s * 0.3); ctx.bezierCurveTo(x + s * 0.4, y - s * 1.2, x + s * 1.4, y - s * 0.2, x, y + s * 0.8); }
    ctx.closePath(); ctx.fill(); ctx.stroke();
  }
  return canvasTexture(c);
}

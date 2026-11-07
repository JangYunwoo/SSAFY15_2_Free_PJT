// 물고기 2D 모양 — 저장소 안에서 코드로 그린 체형 (외부 그림 · 사진 · 모델을 쓰지 않음, 팀 소유).
//  어종 표의 shape(체형 묶음)마다 옆모습 · 앞모습 경로를 만든다. 색은 fishArt.js 가 입힌다.
//  옆모습: viewBox 0 0 120 60, 머리 = 오른쪽(+X, 3D 규칙과 같음). 앞모습: viewBox 0 0 60 60, 머리가 보는 쪽 = 화면 밖.
//  모르는 shape 는 stream(날렵한 보통 물고기)으로 그린다 — 새 어종이 늘어도 그림이 빠지지 않는다.
//  새우 · 게 · 오징어 · 문어(갑각류 · 두족류)는 creatureSilhouette.js 가 그린다 (3D caughtCreatureMesh.js 와 같은 모양).
import { CREATURE_2D, creatureFront, creatureSide } from './creatureSilhouette.js';

// h: 몸 높이 비율 · len: 몸 길이(꼬리 제외) · tail: 꼬리 크기 · tailKind: fork | crescent | round | square | point
// nose: 주둥이 뾰족함(0 둥금 ~ 1 뾰족) · peak: 가장 높은 곳(0 꼬리 ~ 1 머리) · belly: 배 처짐 · dorsal: 등지느러미 높이
// fin: 등지느러미 모양 · pattern: 무늬 · eyes: side | top | flat · mouth: 입 너비(앞모습, 몸 너비 대비) · aspect: 앞모습 너비/높이
const FAMILY = {
  stream: { h: 0.34, len: 80, tail: 15, tailKind: 'fork', nose: 0.6, peak: 0.55, belly: 0, dorsal: 6, fin: 'small', pattern: 'wavy', aspect: 0.67, mouth: 0.3 },
  slender: { h: 0.22, len: 84, tail: 11, tailKind: 'fork', nose: 0.7, peak: 0.55, belly: 0, dorsal: 4, fin: 'small', pattern: 'stripe', aspect: 0.75, mouth: 0.3 },
  deep: { h: 0.54, len: 72, tail: 15, tailKind: 'fork', nose: 0.4, peak: 0.55, belly: 0.05, dorsal: 8, fin: 'spiny', pattern: 'none', aspect: 0.4, mouth: 0.35 },
  stout: { h: 0.4, len: 78, tail: 14, tailKind: 'square', nose: 0.45, peak: 0.6, belly: 0.08, dorsal: 7, fin: 'spiny', pattern: 'line', aspect: 0.72, mouth: 0.4 },
  grouper: { h: 0.46, len: 78, tail: 13, tailKind: 'round', nose: 0.3, peak: 0.6, belly: 0.12, dorsal: 7, fin: 'spiny', pattern: 'spots', aspect: 0.72, mouth: 0.62, lips: true },
  tuna: { h: 0.42, len: 82, tail: 19, tailKind: 'crescent', nose: 0.75, peak: 0.5, belly: 0.04, dorsal: 7, fin: 'sickle', pattern: 'wavy', aspect: 0.83, mouth: 0.28 },
  round: { h: 0.64, len: 62, tail: 11, tailKind: 'round', nose: 0.2, peak: 0.55, belly: 0.22, dorsal: 5, fin: 'small', pattern: 'spines', aspect: 0.9, mouth: 0.18, tiny: true },
  ribbon: { h: 0.13, len: 100, tail: 4, tailKind: 'point', nose: 0.9, peak: 0.7, belly: 0, dorsal: 3, fin: 'long', pattern: 'none', aspect: 0.45, mouth: 0.4 },
  eel: { h: 0.17, len: 98, tail: 6, tailKind: 'point', nose: 0.5, peak: 0.7, belly: 0, dorsal: 3, fin: 'long', pattern: 'none', aspect: 0.93, mouth: 0.45 },
  flat: { h: 0.6, len: 70, tail: 12, tailKind: 'round', nose: 0.25, peak: 0.5, belly: 0, dorsal: 4, fin: 'frill', pattern: 'freckles', eyes: 'flat', aspect: 0.2, mouth: 0.6 },
  catfish: { h: 0.3, len: 84, tail: 12, tailKind: 'round', nose: 0.1, peak: 0.75, belly: 0.08, dorsal: 5, fin: 'small', pattern: 'none', aspect: 1.25, mouth: 0.75, whiskers: 'long' },
  carp: { h: 0.42, len: 76, tail: 15, tailKind: 'fork', nose: 0.3, peak: 0.55, belly: 0.08, dorsal: 7, fin: 'tall', pattern: 'scales', aspect: 0.63, mouth: 0.28, whiskers: 'short' },
  shark: { h: 0.3, len: 86, tail: 18, tailKind: 'crescent', nose: 0.85, peak: 0.55, belly: 0.05, dorsal: 10, fin: 'sickle', pattern: 'spots', aspect: 0.85, mouth: 0.45 },
  goby: { h: 0.3, len: 76, tail: 11, tailKind: 'round', nose: 0.1, peak: 0.75, belly: 0.12, dorsal: 6, fin: 'double', pattern: 'freckles', eyes: 'top', aspect: 0.86, mouth: 0.5 },
};
// 갑각류 · 두족류: 체형 값은 앞모습 무늬 칸에만 쓴다 (모양은 creatureSilhouette.js)
for (const shape of CREATURE_2D) FAMILY[shape] = { ...FAMILY.stream, pattern: 'none', creature: true };

export const FISH_SHAPES = Object.keys(FAMILY);

/** shape 의 체형 값 (모르는 shape 는 stream) */
export const familyOf = (shape) => FAMILY[shape] || FAMILY.stream;
export const knownShape = (shape) => (FAMILY[shape] ? shape : 'stream');

const r1 = (n) => Math.round(n * 10) / 10;
const pt = (p) => `${r1(p[0])} ${r1(p[1])}`;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** 점들을 부드러운 곡선(Catmull-Rom → 3차 베지어)으로. move=false 면 앞 경로에 이어 붙인다 */
function curve(points, move = true) {
  let d = move ? `M${pt(points[0])}` : `L${pt(points[0])}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)], p1 = points[i], p2 = points[i + 1], p3 = points[Math.min(points.length - 1, i + 2)];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${pt(c1)} ${pt(c2)} ${pt(p2)}`;
  }
  return d;
}

// 꼬리(u=0)부터 주둥이(u=1)까지 몸 두께 (0~1) — 3D(caughtFishMesh.js)와 같은 식
function profile(u, f) {
  const stalk = 0.2;
  if (u <= f.peak) return stalk + (1 - stalk) * Math.sin((u / f.peak) * Math.PI / 2);
  const k = (u - f.peak) / (1 - f.peak);
  return Math.max(0, Math.pow(Math.max(0, Math.cos(k * Math.PI / 2)), 0.35 + f.nose * 0.9));
}

const range = (n, a = 0, b = 1, ease = 1) => Array.from({ length: n + 1 }, (_, i) => a + (b - a) * (1 - Math.pow(1 - i / n, ease)));

/**
 * 입체 물고기용 옆모습 윤곽 (viewBox 0 0 120 60 좌표, 머리 = 오른쪽): 꼬리(u=0) → 주둥이(u=1) 마디마다 등 · 배 높이.
 * 3D(caughtFishMesh.js)가 이 윤곽을 앞모습 너비 비율(aspect)로 부풀려 몸을 만든다 — 2D 옆모습 · 앞모습과 같은 체형.
 * { samples: [{ u, x, top, bot }], base, head, len, cy, aspect, eyes }
 */
export function fishSideOutline(shape, steps = 16) {
  const f = familyOf(shape);
  const half = f.h * 30;
  const cy = 31 - half * f.belly * 0.6;
  const head = 113, base = head - f.len;
  const mid = (u) => cy + half * 0.12 * u * u;
  const samples = range(steps, 0, 1, 1.5).map((u) => {
    const r = profile(u, f);
    return { u, x: base + u * f.len, top: mid(u) - half * r, bot: mid(u) + half * r * (1 + f.belly) };
  });
  return { samples, base, head, len: f.len, cy, aspect: f.aspect, eyes: fishSilhouette(shape).eyes };
}

/**
 * 옆모습 경로들 (viewBox 0 0 120 60, 머리 = 오른쪽).
 * { body, back, belly, tail, fin(등지느러미 묶음), fins[], rays, pectoral, gill, mouth, shine, pattern, eyes[[x,y,r]], blush[[x,y,r]], whiskers, lips }
 */
export function fishSilhouette(shape) {
  if (FAMILY[shape]?.creature) return creatureSide(shape);
  const f = familyOf(shape);
  const half = f.h * 30;
  const cy = 31 - half * f.belly * 0.6;
  const head = 113, base = head - f.len;
  const X = (u) => base + u * f.len;
  const R = (u) => profile(u, f);
  const mid = (u) => cy + half * 0.12 * u * u; // 주둥이 쪽이 살짝 내려온다
  const topY = (u) => mid(u) - half * R(u);
  const botY = (u) => mid(u) + half * R(u) * (1 + f.belly);
  const us = range(26, 0, 1, 1.5);
  const top = us.map((u) => [X(u), topY(u)]);
  const bot = us.map((u) => [X(u), botY(u)]);
  const rev = (a) => [...a].reverse();

  const body = `${curve(top)} ${curve(rev(bot), false)} Z`;
  const back = `${curve(top)} ${curve(rev(us).map((u) => [X(u), mid(u) - half * R(u) * 0.12]), false)} Z`;
  const belly = `${curve(bot)} ${curve(rev(us).map((u) => [X(u), mid(u) + half * R(u) * 0.38]), false)} Z`;

  // 꼬리 (몸 뒤에 그린다)
  const s = Math.max(1.4, half * R(0)), t = f.tail, x0 = base + 2, tc = mid(0);
  const tails = {
    fork: `M${pt([x0, tc - s])} C${pt([base - t * 0.4, tc - s * 1.4])} ${pt([base - t * 0.8, tc - t * 0.7])} ${pt([base - t, tc - t * 0.95])} Q${pt([base - t * 0.82, tc - t * 0.3])} ${pt([base - t * 0.5, tc])} Q${pt([base - t * 0.82, tc + t * 0.3])} ${pt([base - t, tc + t * 0.95])} C${pt([base - t * 0.8, tc + t * 0.7])} ${pt([base - t * 0.4, tc + s * 1.4])} ${pt([x0, tc + s])} Z`,
    crescent: `M${pt([x0, tc - s])} C${pt([base - t * 0.3, tc - s * 1.2])} ${pt([base - t * 0.7, tc - t * 0.8])} ${pt([base - t * 0.95, tc - t * 1.05])} Q${pt([base - t * 0.55, tc - t * 0.35])} ${pt([base - t * 0.42, tc])} Q${pt([base - t * 0.55, tc + t * 0.35])} ${pt([base - t * 0.95, tc + t * 1.05])} C${pt([base - t * 0.7, tc + t * 0.8])} ${pt([base - t * 0.3, tc + s * 1.2])} ${pt([x0, tc + s])} Z`,
    round: `M${pt([x0, tc - s])} C${pt([base - t * 0.4, tc - t * 0.8])} ${pt([base - t * 1.15, tc - t * 0.75])} ${pt([base - t * 1.1, tc])} C${pt([base - t * 1.15, tc + t * 0.75])} ${pt([base - t * 0.4, tc + t * 0.8])} ${pt([x0, tc + s])} Z`,
    square: `M${pt([x0, tc - s])} C${pt([base - t * 0.4, tc - s * 1.5])} ${pt([base - t * 0.8, tc - t * 0.75])} ${pt([base - t, tc - t * 0.8])} Q${pt([base - t * 0.88, tc])} ${pt([base - t, tc + t * 0.8])} C${pt([base - t * 0.8, tc + t * 0.75])} ${pt([base - t * 0.4, tc + s * 1.5])} ${pt([x0, tc + s])} Z`,
    point: `M${pt([x0 + 2, tc - s - 0.5])} Q${pt([base - t * 0.6, tc - s * 0.6])} ${pt([base - t, tc])} Q${pt([base - t * 0.6, tc + s * 0.6])} ${pt([x0 + 2, tc + s + 0.5])} Z`,
  };
  const tail = tails[f.tailKind] || tails.fork;
  const rays = [];
  if (f.tailKind !== 'point') for (const k of [-0.55, 0, 0.55]) rays.push(`M${pt([base, tc + k * s * 0.6])} L${pt([base - t * 0.62, tc + k * t * 0.62])}`);

  // 지느러미: edge 위 u1(앞)에서 솟아 uTip 끝을 지나 u0(뒤)으로 내려온다. sign -1 = 등, +1 = 배
  const edge = (sign) => (sign < 0 ? topY : botY);
  const fin = (sign, u0, u1, uTip, d) => {
    const e = edge(sign), tip = [X(uTip), e(uTip) + sign * d];
    rays.push(...[0.3, 0.6].map((k) => {
      const u = u0 + (u1 - u0) * (0.25 + k * 0.6);
      return `M${pt([X(u), e(u) - sign * 0.5])} L${pt([X(u) - 1.2, e(u) + sign * d * 0.62 * (1 - Math.abs(u - uTip) / (u1 - u0 + 0.01))])}`;
    }));
    return `M${pt([X(u1), e(u1) - sign * 1.2])} C${pt([X(u1) - 1, e(u1) + sign * d * 0.6])} ${pt([tip[0] + 3, tip[1]])} ${pt(tip)} C${pt([tip[0] - 2.2, tip[1] - sign * 0.2])} ${pt([X(u0) + 1, e(u0) + sign * d * 0.35])} ${pt([X(u0), e(u0) - sign * 1.2])} Z`;
  };
  const spiny = (sign, u0, u1, d) => {
    const e = edge(sign), n = 4, split = u0 + (u1 - u0) * 0.62;
    const pts = [`M${pt([X(u1), e(u1) - sign * 1.2])}`];
    for (let i = 0; i < n; i++) {
      const u = u1 - ((u1 - split) * (i + 0.5)) / n;
      const hgt = d * (0.75 + 0.35 * Math.sin(((i + 1) / n) * Math.PI * 0.8));
      pts.push(`L${pt([X(u) - 1.2, e(u) + sign * hgt])} L${pt([X(u - (u1 - split) / n / 2), e(u) + sign * hgt * 0.62])}`);
      rays.push(`M${pt([X(u), e(u) - sign * 0.5])} L${pt([X(u) - 1, e(u) + sign * hgt * 0.8])}`);
    }
    const um = (split + u0) / 2;
    pts.push(`Q${pt([X(um) + 2, e(um) + sign * d * 1.15])} ${pt([X(u0), e(u0) - sign * 1.2])} Z`);
    return pts.join(' ');
  };
  const band = (sign, u0, u1, d, scallop) => {
    const e = edge(sign), list = range(14, u0, u1);
    const outer = list.map((u, i) => [X(u), e(u) + sign * d * Math.sqrt(Math.max(0.15, R(u))) * (scallop && i % 2 ? 0.72 : 1) * (u === u0 || u === u1 ? 0.2 : 1)]);
    const inner = rev(list).map((u) => [X(u), e(u) - sign * 1.2]);
    return `${curve(outer)} ${curve(inner, false)} Z`;
  };

  const d = f.dorsal, fins = [];
  if (f.fin === 'small') fins.push(fin(-1, 0.38, 0.6, 0.42, d));
  if (f.fin === 'tall') fins.push(fin(-1, 0.3, 0.64, 0.58, d * 1.1));
  if (f.fin === 'double') fins.push(fin(-1, 0.52, 0.68, 0.56, d), fin(-1, 0.28, 0.48, 0.33, d * 0.8));
  if (f.fin === 'spiny') fins.push(spiny(-1, 0.26, 0.74, d));
  if (f.fin === 'sickle') {
    fins.push(fin(-1, 0.5, 0.64, 0.53, d * 0.75), fin(-1, 0.3, 0.4, 0.26, d * 1.5));
    for (const u of [0.07, 0.12, 0.17, 0.22]) {
      for (const sign of [-1, 1]) {
        const e = edge(sign);
        fins.push(`M${pt([X(u + 0.025), e(u + 0.025) - sign * 0.6])} L${pt([X(u) - 1.2, e(u) + sign * 2.2])} L${pt([X(u - 0.02), e(u - 0.02) - sign * 0.6])} Z`);
      }
    }
  }
  if (f.fin === 'long') fins.push(band(-1, 0.02, 0.78, d), band(1, 0.02, 0.5, d * 0.85));
  if (f.fin === 'frill') fins.push(band(-1, 0.04, 0.84, d * 1.4, true), band(1, 0.04, 0.72, d * 1.4, true));
  const anal = [];
  if (f.fin === 'sickle') anal.push(fin(1, 0.3, 0.4, 0.26, d * 1.3));
  else if (!['long', 'frill'].includes(f.fin)) {
    anal.push(fin(1, 0.22, 0.36, 0.25, d * 0.6));
    if (!f.tiny) anal.push(fin(1, 0.52, 0.62, 0.53, d * 0.55));
  }

  // 머리 쪽: 아가미 · 가슴지느러미 · 눈 · 입 · 볼
  const ug = 0.74;
  const gh = half * R(ug);
  const gill = `M${pt([X(ug) + 0.5, mid(ug) - gh * 0.62])} Q${pt([X(ug) + gh * 0.32 + 1.5, mid(ug)])} ${pt([X(ug) - 0.5, mid(ug) + gh * 0.66])}`;
  const ps = clamp(half / 8.5, 0.55, 1.25), py = mid(0.68) + half * R(0.68) * 0.22, px = X(0.7);
  const pectoral = `M${pt([px, py])} C${pt([px - 4 * ps, py - 3.2 * ps])} ${pt([px - 9 * ps, py - 1.5 * ps])} ${pt([px - 10 * ps, py + 2 * ps])} C${pt([px - 8 * ps, py + 4.4 * ps])} ${pt([px - 3 * ps, py + 3.2 * ps])} ${pt([px, py])} Z`;
  const ue = f.eyes === 'top' ? 0.85 : 0.86;
  const er = clamp(half * 0.25, 2.5, 4.8);
  let eyes;
  if (f.eyes === 'flat') eyes = [[X(0.87), topY(0.87) + er * 1.5, er], [X(0.8) - er * 0.4, topY(0.8) + er * 1.05, er * 0.85]];
  else if (f.eyes === 'top') eyes = [[X(ue), topY(ue) + er * 0.9, er]];
  else eyes = [[X(ue), mid(ue) - half * R(ue) * 0.38, er]];
  const nose = [X(1), mid(1)];
  const mw = f.mouth > 0.5 ? 0.12 : f.tiny ? 0.035 : 0.07;
  const mouth = `M${pt([nose[0] - 0.4, nose[1] + 0.3])} Q${pt([X(1 - mw * 0.6), mid(1) + half * 0.14 + 1])} ${pt([X(1 - mw), mid(1 - mw) + half * 0.06])}`;
  const blush = f.eyes === 'flat' ? [] : [[X(0.9) - 1, mid(0.9) + half * R(0.9) * 0.32 + 0.6, er * 0.75]];
  const shine = `M${pt([X(0.3), topY(0.3) + half * R(0.3) * 0.36])} Q${pt([X(0.5), topY(0.5) + half * 0.16])} ${pt([X(0.68), topY(0.68) + half * R(0.68) * 0.34])}`;

  // 무늬 (몸 안쪽 · 색은 fishArt 가 정함)
  const pattern = [];
  const inBody = (u, v) => [X(u), mid(u) + half * R(u) * v]; // v: -1 등 ~ 1 배
  if (f.pattern === 'spots' || f.pattern === 'freckles') {
    const dots = [[0.3, -0.35], [0.42, 0.1], [0.5, -0.5], [0.58, -0.05], [0.36, 0.45], [0.66, 0.38], [0.22, -0.05], [0.47, 0.55], [0.62, -0.55]];
    const rr = f.pattern === 'spots' ? clamp(half * 0.11, 1.1, 2.2) : clamp(half * 0.07, 0.8, 1.5);
    for (const [u, v] of dots) { const [x, y] = inBody(u, v); pattern.push(`M${r1(x - rr)} ${r1(y)} a${rr} ${rr} 0 1 0 ${r1(rr * 2)} 0 a${rr} ${rr} 0 1 0 ${r1(-rr * 2)} 0`); }
  }
  if (f.pattern === 'wavy') {
    for (const v of [-0.62, -0.42]) {
      const list = range(10, 0.2, 0.66).map((u, i) => [X(u), mid(u) + half * R(u) * (v + (i % 2 ? 0.1 : -0.06))]);
      pattern.push(curve(list));
    }
  }
  if (f.pattern === 'stripe' || f.pattern === 'line') pattern.push(curve(range(10, 0.1, 0.72).map((u) => [X(u), mid(u) - half * R(u) * 0.05])));
  if (f.pattern === 'scales') {
    for (const u of [0.28, 0.38, 0.48, 0.58]) {
      for (const v of [-0.45, 0, 0.45]) {
        const [x, y] = inBody(u + (v === 0 ? 0.05 : 0), v), sz = half * R(u) * 0.24;
        pattern.push(`M${pt([x, y - sz])} Q${pt([x - sz * 1.1, y])} ${pt([x, y + sz])}`);
      }
    }
  }
  if (f.pattern === 'spines') {
    for (const [u, v] of [[0.35, 0.55], [0.45, 0.72], [0.55, 0.62], [0.65, 0.78], [0.4, 0.3], [0.6, 0.35], [0.5, 0.88]]) {
      const [x, y] = inBody(u, v);
      pattern.push(`M${pt([x - 0.8, y + 0.8])} L${pt([x + 0.8, y - 0.8])} M${pt([x - 0.8, y - 0.8])} L${pt([x + 0.8, y + 0.8])}`);
    }
  }

  let whiskers = '';
  if (f.whiskers === 'long') whiskers = `M${pt([X(0.98), mid(0.98) + 1.6])} C${pt([X(1) + 4, mid(1) + 2])} ${pt([X(1) + 5.5, mid(1) + 8])} ${pt([X(1) + 3, mid(1) + 13])} M${pt([X(0.95), mid(0.95) + 2.8])} C${pt([X(0.97), mid(1) + 7])} ${pt([X(0.95), mid(1) + 11])} ${pt([X(0.9), mid(1) + 13.5])} M${pt([X(0.985), mid(0.985) - 1])} C${pt([X(1) + 4, mid(1) - 3])} ${pt([X(1) + 6, mid(1) - 4])} ${pt([X(1) + 6.5, mid(1) - 7])}`;
  if (f.whiskers === 'short') whiskers = `M${pt([X(0.985), mid(0.985) + 1.2])} q2 2.5 1 5 M${pt([X(0.955), mid(0.955) + 2])} q1 2.5 -0.5 4.5`;

  return {
    body, back, belly, tail, rays: rays.join(' '), fin: fins.join(' '), fins, anal, gill, pectoral, eyes, mouth, blush, shine,
    pattern: pattern.join(' '), patternKind: f.pattern, whiskers, lips: !!f.lips, eye: eyes[0],
  };
}

/**
 * 앞모습 경로들 (viewBox 0 0 60 60, 물고기가 화면을 본다). 좌우 짝이 있는 건 오른쪽만 주고 fishArt 가 거울로 그린다.
 * { body, tail, dorsal, ventral, pectoral, eyes[[x,y,r]], mirrorEyes, mouth{cx,cy,rx,ry}, blush, back, belly, shine, pattern, whiskers }
 */
export function fishFront(shape) {
  if (FAMILY[shape]?.creature) return creatureFront(shape);
  const f = familyOf(shape);
  const cx = 30;
  const ry = clamp(9 + f.h * 24, 10, 20), rx = ry * f.aspect;
  const cy = 30 + (f.fin === 'frill' ? 0 : 1);
  const by = cy + ry * (1 + f.belly * 0.5);
  const body = `M${pt([cx, cy - ry])} C${pt([cx + rx * 0.72, cy - ry])} ${pt([cx + rx, cy - ry * 0.55])} ${pt([cx + rx, cy - ry * 0.05])} C${pt([cx + rx, cy + ry * 0.5])} ${pt([cx + rx * 0.55, by])} ${pt([cx, by])} C${pt([cx - rx * 0.55, by])} ${pt([cx - rx, cy + ry * 0.5])} ${pt([cx - rx, cy - ry * 0.05])} C${pt([cx - rx, cy - ry * 0.55])} ${pt([cx - rx * 0.72, cy - ry])} ${pt([cx, cy - ry])} Z`;
  const back = `M${pt([cx - rx - 1, cy - ry * 0.12])} Q${pt([cx, cy - ry * 0.36])} ${pt([cx + rx + 1, cy - ry * 0.12])} V${r1(cy - ry - 2)} H${r1(cx - rx - 1)} Z`;
  const belly = `M${pt([cx - rx - 1, cy + ry * 0.32])} Q${pt([cx, cy + ry * 0.5])} ${pt([cx + rx + 1, cy + ry * 0.32])} V${r1(by + 2)} H${r1(cx - rx - 1)} Z`;
  // 꼬리: 몸 뒤로 위아래가 삐죽 (몸 높이 대비 옆모습 꼬리 크기)
  const T = f.tailKind === 'point' ? 0 : Math.max(ry * 1.02, ry * (f.tail * 1.9) / (f.h * 60));
  const tail = T ? `M${pt([cx, cy - T])} Q${pt([cx + 2.4, cy])} ${pt([cx, cy + T])} Q${pt([cx - 2.4, cy])} ${pt([cx, cy - T])} Z` : '';
  const dh = clamp(ry * (f.dorsal * (f.fin === 'sickle' ? 1.5 : 1)) / (f.h * 30), 2.5, 9);
  const blade = (y0, h, lean = 0.6) => `M${pt([cx - 1.7, y0])} Q${pt([cx - 1.2, y0 + h * 0.6])} ${pt([cx + lean, y0 + h])} Q${pt([cx + 1.7, y0 + h * 0.45])} ${pt([cx + 1.7, y0])} Z`;
  const dorsal = blade(cy - ry + 2.5, -(dh + 2.5));
  // 배 쪽은 긴 지느러미(장어 · 갈치 · 넙치)만 칼날처럼 — 짧은 배지느러미는 앞에서 보면 다리처럼 보여 그리지 않는다
  const ventral = ['long', 'frill'].includes(f.fin) ? blade(by - 2, dh * 0.8 + 2, -0.4) : '';
  const ps = clamp(ry / 14, 0.6, 1.2);
  const pxa = cx + rx * 0.9, pya = cy + ry * 0.15;
  const pectoral = f.fin === 'frill' ? ''
    : `M${pt([pxa, pya - 1.5 * ps])} C${pt([pxa + 4 * ps, pya - 2 * ps])} ${pt([pxa + 7.5 * ps, pya + 1 * ps])} ${pt([pxa + 7 * ps, pya + 5 * ps])} C${pt([pxa + 4.5 * ps, pya + 5 * ps])} ${pt([pxa + 1.5 * ps, pya + 3 * ps])} ${pt([pxa - 0.5, pya + 1.5 * ps])} Z`;
  const er = clamp(Math.min(rx * 0.75, ry) * 0.3, 2.2, 4.8);
  let eyes, mirrorEyes = true;
  if (f.eyes === 'flat') { eyes = [[cx + rx + er * 0.35, cy - ry * 0.48, er], [cx + rx + er * 0.25, cy - ry * 0.12, er * 0.9]]; mirrorEyes = false; }
  else if (f.eyes === 'top') eyes = [[cx + rx * 0.34, cy - ry * 0.72, er]];
  else eyes = [[cx + rx * 0.82, cy - ry * 0.24, er]];
  const mrx = Math.max(1.4, rx * f.mouth), mouth = { cx, cy: cy + ry * (f.eyes === 'flat' ? 0.15 : 0.3), rx: mrx, ry: Math.max(1, mrx * (f.tiny ? 0.9 : 0.42)), lips: !!f.lips };
  const blush = f.eyes === 'flat' ? [] : [[cx + rx * 0.58, cy + ry * 0.08, Math.min(er * 0.75, rx * 0.25)]];
  const shine = `M${pt([cx - rx * 0.62, cy - ry * 0.1])} Q${pt([cx - rx * 0.6, cy - ry * 0.68])} ${pt([cx - rx * 0.12, cy - ry * 0.84])}`;
  const pattern = [];
  if (f.pattern === 'spots' || f.pattern === 'freckles') {
    const rr = f.pattern === 'spots' ? clamp(rx * 0.1, 0.9, 1.8) : 0.8;
    for (const [a, b] of [[-0.45, -0.5], [0.2, -0.62], [-0.15, 0.05], [0.5, -0.05], [-0.6, 0.25], [0.15, 0.62], [-0.3, 0.75]]) {
      const x = cx + rx * a, y = cy + ry * b;
      pattern.push(`M${r1(x - rr)} ${r1(y)} a${rr} ${rr} 0 1 0 ${r1(rr * 2)} 0 a${rr} ${rr} 0 1 0 ${r1(-rr * 2)} 0`);
    }
  }
  if (f.pattern === 'spines') {
    for (const [a, b] of [[-0.5, 0.55], [0.5, 0.55], [-0.2, 0.8], [0.2, 0.8], [-0.75, 0.2], [0.75, 0.2]]) {
      const x = cx + rx * a, y = cy + ry * b;
      pattern.push(`M${pt([x - 0.8, y + 0.8])} L${pt([x + 0.8, y - 0.8])} M${pt([x - 0.8, y - 0.8])} L${pt([x + 0.8, y + 0.8])}`);
    }
  }
  if (f.pattern === 'wavy') pattern.push(`M${pt([cx - rx * 0.6, cy - ry * 0.55])} q${r1(rx * 0.3)} -2 ${r1(rx * 0.6)} 0 t${r1(rx * 0.6)} 0`);
  let whiskers = '';
  const mx = mouth.cx + mouth.rx * 0.9, my = mouth.cy;
  if (f.whiskers === 'long') whiskers = `M${pt([mx, my])} C${pt([mx + 6, my - 2])} ${pt([mx + 11, my - 1.5])} ${pt([mx + 14, my + 2.5])} M${pt([mx - 1, my + 1])} C${pt([mx + 4, my + 2.5])} ${pt([mx + 7, my + 5])} ${pt([mx + 8, my + 8.5])}`;
  if (f.whiskers === 'short') whiskers = `M${pt([mx - 0.5, my + 0.5])} q1.2 2.2 0.4 4.4`;
  return { body, back, belly, tail, dorsal, ventral, pectoral, eyes, mirrorEyes, mouth, blush, shine, pattern: pattern.join(' '), whiskers, cx, cy, rx, ry };
}

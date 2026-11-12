// 물고기가 아닌 수산생물 2D 모양 (새우 · 게 · 오징어 · 문어) — fishSilhouette.js 가 shape 로 고른다.
//  3D(caughtCreatureMesh.js)와 같은 비율 · 같은 방향: 옆모습 viewBox 0 0 120 60 머리(앞) = 오른쪽, 두족류는 외투막 끝 = 오른쪽 · 팔 = 왼쪽.
//  게 옆모습은 3D 도감 그림처럼 위에서 본 모양 (옆에서는 다리만 보여서).
//  돌려주는 칸은 물고기와 같다 (fishArt.js 가 같은 방법으로 칠함): body · back · belly · tail · fins[] · anal[] · rays · gill · pectoral
//   · eyes[[x,y,r]] · mouth · blush · shine · pattern · patternKind · whiskers(더듬이 · 다리 선) · lips · eye

const r1 = (n) => Math.round(n * 10) / 10;
const pt = (x, y) => `${r1(x)} ${r1(y)}`;
const ellipse = (cx, cy, rx, ry) => `M${pt(cx - rx, cy)} A${r1(rx)} ${r1(ry)} 0 1 0 ${pt(cx + rx, cy)} A${r1(rx)} ${r1(ry)} 0 1 0 ${pt(cx - rx, cy)} Z`;
// 굵기가 있는 다리 · 팔: 점들을 따라 w0 → w1 로 가늘어지는 띠
function limb(points, w0, w1) {
  const n = points.length, left = [], right = [];
  for (let i = 0; i < n; i++) {
    const [x, y] = points[i], [ax, ay] = points[Math.max(0, i - 1)], [bx, by] = points[Math.min(n - 1, i + 1)];
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1, w = (w0 + (w1 - w0) * (i / (n - 1))) / 2;
    left.push([x - (dy / len) * w, y + (dx / len) * w]); right.push([x + (dy / len) * w, y - (dx / len) * w]);
  }
  return `M${left.map(([x, y]) => pt(x, y)).join(' L')} L${right.reverse().map(([x, y]) => pt(x, y)).join(' L')} Z`;
}
const line = (pts) => `M${pts.map(([x, y]) => pt(x, y)).join(' L')}`;

function shrimpSide() {
  const body = `M18 33 C22 28 30 23 44 21 C60 19 80 18 96 21 C104 23 108 27 108 30 C106 35 98 38 86 39 C70 40 48 40 30 39 C22 38 18 36 18 33 Z`;
  const back = `M18 33 C22 28 30 23 44 21 C60 19 80 18 96 21 C104 23 108 27 108 30 C96 27 70 26 44 27 C32 28 24 30 18 33 Z`;
  const belly = `M24 38 C40 37 70 36 104 33 C100 37 92 39 82 39.5 C64 40 44 40 30 39.5 Z`;
  const tail = `M20 33 L4 24 C2 30 2 38 5 43 L20 36 Z`;
  const segs = [30, 38, 46, 54, 62].map((x) => `M${x} ${r1(21.5 + Math.abs(x - 60) * 0.03)} Q${x - 2} 30 ${x} 39`).join(' ');
  const legs = [70, 76, 82, 88, 94].map((x, i) => limb([[x, 38.5], [x + 1, 45], [x - 1 - i * 0.5, 51]], 1.4, 0.7));
  const swim = [32, 40, 48, 56].map((x) => limb([[x, 39], [x - 2, 44]], 1.4, 0.8));
  const rostrum = limb([[100, 22], [110, 18], [118, 16]], 2.2, 0.4);
  return {
    body, back, belly, tail, fins: [...legs, rostrum], anal: swim, rays: '', gill: 'M80 20 Q78 30 82 38.5', pectoral: '',
    eyes: [[104, 24.5, 3]], mouth: '', blush: [[100, 32, 2.4]], shine: 'M40 24 Q62 21 86 22',
    pattern: segs, patternKind: 'segments', whiskers: 'M107 27 C114 22 118 12 112 4 M106 28 C116 26 119 20 119 14', lips: false, eye: [104, 24.5, 3],
  };
}

function crabSide() {
  // 위에서 본 게 (머리 = 오른쪽): 넓은 등딱지 · 양옆 다리 넷 · 앞 집게 둘
  const body = ellipse(60, 30, 22, 17);
  const legs = [];
  for (const side of [-1, 1]) {
    [50, 56, 62, 68].forEach((x, i) => legs.push(limb([[x - 2, 30 + side * 14], [x - 6 - i, 30 + side * 22], [x - 14 - i * 2, 30 + side * 27]], 2.6, 1.2)));
    legs.push(limb([[76, 30 + side * 11], [86, 30 + side * 16], [94, 30 + side * 13]], 3, 2.6));
  }
  const claws = [-1, 1].map((side) => `${ellipse(99, 30 + side * 12, 7, 4.2)} ${limb([[103, 30 + side * 10.5], [110, 30 + side * 9]], 2.4, 0.8)} ${limb([[103, 30 + side * 13.5], [109, 30 + side * 13]], 2.2, 0.8)}`);
  return {
    body, back: ellipse(60, 27, 19, 11), belly: '', tail: '', fins: [...legs, ...claws], anal: [], rays: '', gill: 'M48 22 Q60 30 48 38', pectoral: '',
    eyes: [[80, 26, 2.6], [80, 34, 2.6]], mouth: '', blush: [], shine: 'M50 20 Q62 16 72 20',
    pattern: 'M66 18 Q60 30 66 42', patternKind: 'line', whiskers: 'M79 26 L76 27 M79 34 L76 33', lips: false, eye: [80, 26, 2.6],
  };
}

function squidSide(round) {
  // 외투막 끝(오른쪽) → 머리 → 팔(왼쪽)
  const body = round
    ? 'M40 30 C40 21 52 16 70 16 C90 16 104 22 104 30 C104 38 90 44 70 44 C52 44 40 39 40 30 Z'
    : 'M40 30 C40 24 50 21 62 21 C82 21 102 25 116 30 C102 35 82 39 62 39 C50 39 40 36 40 30 Z';
  const back = round ? 'M40 30 C40 21 52 16 70 16 C90 16 104 22 104 30 C90 26 60 25 40 30 Z' : 'M40 30 C40 24 50 21 62 21 C82 21 102 25 116 30 C100 28 70 27 40 30 Z';
  const head = 'M30 30 C30 25 36 23 42 24 C44 27 44 33 42 36 C36 37 30 35 30 30 Z';
  const arms = [-6, -3, 0, 3, 6].map((dy, i) => limb([[32, 30 + dy * 0.5], [22, 30 + dy * 0.9], [12 + i, 30 + dy * 1.3]], 2.6, 0.6));
  const tent = [limb([[31, 30], [16, 31], [4, 33]], 1.4, 0.8), `${ellipse(4, 33.5, 3, 1.6)}`];
  const fins = round ? [ellipse(72, 14, 9, 5), ellipse(72, 46, 9, 5)] : ['M88 25 L110 16 L116 30 Z', 'M88 35 L110 44 L116 30 Z'];
  return {
    body: `${body} ${head}`, back, belly: '', tail: '', fins: [...fins, ...arms, ...tent], anal: [], rays: '', gill: 'M44 23 Q46 30 44 37', pectoral: '',
    eyes: [[37, 29, 3.4]], mouth: '', blush: [], shine: round ? 'M56 21 Q72 18 88 21' : 'M56 25 Q78 23 100 27',
    pattern: 'M60 26 a1 1 0 1 0 2 0 a1 1 0 1 0 -2 0 M74 24 a1 1 0 1 0 2 0 a1 1 0 1 0 -2 0 M86 27 a1 1 0 1 0 2 0 a1 1 0 1 0 -2 0 M68 33 a1 1 0 1 0 2 0 a1 1 0 1 0 -2 0',
    patternKind: 'freckles', whiskers: '', lips: false, eye: [37, 29, 3.4],
  };
}

function octopusSide() {
  const body = 'M58 28 C58 14 72 8 88 9 C104 10 114 18 114 28 C114 38 104 44 88 44 C76 44 66 40 62 36 C58 34 58 31 58 28 Z M54 22 Q64 19 73 25 L73 44 Q63 49 54 44 Z';
  const back = 'M58 28 C58 14 72 8 88 9 C104 10 114 18 114 28 C100 22 76 22 58 28 Z';
  const arms = [];
  for (let i = 0; i < 5; i++) {
    const sway = i % 2 ? 3 : -3, y = 26 + i * 4;
    arms.push(limb([[62, y], [46, y + 2 + sway], [30, y + 3 - sway], [16, y + 4 + sway * 0.6], [6, y + 2 - sway]], 5.5, 0.9));
  }
  return {
    body, back, belly: '', tail: '', fins: arms, anal: [], rays: '', gill: '', pectoral: '',
    eyes: [[64, 25, 3.6]], mouth: '', blush: [[68, 32, 2.4]], shine: 'M76 13 Q92 10 106 16',
    pattern: 'M80 18 a2 1.5 0 1 0 4 0 a2 1.5 0 1 0 -4 0 M94 22 a2 1.5 0 1 0 4 0 a2 1.5 0 1 0 -4 0 M86 32 a2 1.5 0 1 0 4 0 a2 1.5 0 1 0 -4 0 M100 34 a2 1.5 0 1 0 4 0 a2 1.5 0 1 0 -4 0',
    patternKind: 'spots', whiskers: '', lips: false, eye: [64, 25, 3.6],
  };
}

// 앞모습 (viewBox 0 0 60 60): fishFront 와 같은 칸
function front(shape) {
  const base = { tail: '', dorsal: '', ventral: '', pectoral: '', blush: [], back: '', belly: '', shine: '', pattern: '', whiskers: '', mirrorEyes: true, cx: 30, cy: 30 };
  if (shape === 'crab') {
    return { ...base, rx: 24, ry: 9, body: ellipse(30, 32, 24, 9), back: ellipse(30, 30, 22, 6),
      pectoral: `${limb([[50, 34], [56, 28], [58, 22]], 3, 1.6)} ${ellipse(55, 40, 5, 3.6)}`,
      ventral: [[44, 38], [38, 40]].map(([x, y]) => limb([[x, y], [x + 8, y + 8], [x + 12, y + 16]], 2.6, 1.2)).join(' '),
      eyes: [[35, 20, 2.6]], whiskers: 'M34 26 L35 22', mouth: { cx: 30, cy: 35, rx: 3, ry: 1.2 } };
  }
  if (shape === 'shrimp') {
    return { ...base, rx: 10, ry: 13, body: ellipse(30, 31, 10, 13), back: ellipse(30, 24, 9, 6), tail: 'M30 16 L24 6 L36 6 Z',
      ventral: [[33, 42], [36, 41]].map(([x, y]) => limb([[x, y], [x + 4, y + 8], [x + 5, y + 14]], 1.6, 0.8)).join(' '),
      eyes: [[37, 24, 2.8]], whiskers: 'M34 30 C44 26 52 16 50 4', mouth: { cx: 30, cy: 36, rx: 2, ry: 1 } };
  }
  if (shape === 'squid') {
    return { ...base, rx: 12, ry: 12, body: ellipse(30, 26, 12, 12), back: ellipse(30, 21, 11, 6), dorsal: 'M24 15 L30 2 L36 15 Z',
      ventral: [24, 28, 32, 36].map((x) => limb([[x, 36], [x + (x - 30) * 0.3, 48], [x + (x - 30) * 0.5, 57]], 2.4, 0.8)).join(' '),
      eyes: [[39, 28, 3.6]], mouth: { cx: 30, cy: 37, rx: 2.2, ry: 1.2 } };
  }
  return { ...base, rx: 14, ry: 13, body: ellipse(30, 22, 14, 13), back: ellipse(30, 17, 13, 7),
    ventral: [18, 24, 30, 36, 42].map((x, i) => limb([[x, 32], [x + (x - 30) * 0.4, 44], [x + (x - 30) * 0.7 + (i % 2 ? 3 : -3), 56]], 4.4, 1)).join(' '),
    eyes: [[39, 28, 3.6]], blush: [[37, 34, 2.2]], mouth: { cx: 30, cy: 34, rx: 2, ry: 1.2 } };
}

const SIDES = { shrimp: shrimpSide, crab: crabSide, squid: () => squidSide(false), octopus: octopusSide };
export const CREATURE_2D = Object.keys(SIDES);
export const creatureSide = (shape) => SIDES[shape]();
export const creatureFront = (shape) => front(shape);

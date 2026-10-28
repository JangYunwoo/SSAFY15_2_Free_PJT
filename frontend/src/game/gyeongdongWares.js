// 농부의마켓 노점 진열품 (데이터만 · three 없이): 노점마다 물건 목록을 만들고, 그리기(gyeongdongWareModels)와 검사(wareChecks)가 같이 씀
//  좌표: 노점 좌표계 (gyeongdongMarket frame: 노점 가운데 원점 · 앞 = +z · 배율 1.5 전 모델 단위)
//  물건 하나 = { id, type, render, p, rot, s, color, shape, on, in, hang, inner, top, … }
//   render: 'inst' (종류마다 인스턴싱 · 가까이 / 멀리 모델) · 'merge' (판매대와 같이 한 덩어리) · 'glass' (투명) · 'card' (가격표 그림판) · 'none'
//   p · rot · s: 그리는 자리 (모델 원점 · 오일러 XYZ · 배율)
//   shape: 검사용 몸통 { t: 'sphere' | 'ell' | 'cyl' | 'box' | 'cap' } — 그 물건이 차지하는 부피 (모델이 이 안에 들어가게 만듦)
//   on: 받치는 것 id 목록 (닿아 있어야 함) · in: 담긴 그릇 id (그릇 안쪽 inner 안에 있어야 함, 그릇 벽과는 겹침 검사 안 함)
//   hang: { by: 줄 · 고리 id } 매달린 물건 · 줄은 hang: { bar: 막대 id }
//   stem: { a, b, in } 꽃줄기 (a = 병 · 양동이 안 아래 끝, b = 꽃송이 밑)
import { WARE_SIZE as Z } from './gyeongdongWareSizes.js';

export const COUNTER = Object.freeze({ top: 0.81, hw: 1.125, hd: 0.46 });
const T = COUNTER.top;
export const BAR = Object.freeze({ y: 1.7, z: -0.36, r: 0.022, x: 1.0 }); // 뒤 기둥 사이 가로 막대 (건어물 · 잡화가 걺)

function rng(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const hash = (s) => [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
const r3 = (v) => Math.round(v * 10000) / 10000;

class Stall {
  constructor(id) { this.id = id; this.items = []; this.n = 0; this.rand = rng(hash(id)); }
  add(it) { it.id ||= `${this.id}:${it.type}:${this.n++}`; it.rot ||= [0, 0, 0]; it.s ||= [1, 1, 1]; it.on ||= []; this.items.push(it); return it; }
  /** 같은 물건도 조금씩: 색은 밝기 · 색조를 살짝 흔든 배율 (흰색 근처 = 모델 색 그대로) */
  jitter(k = 0.06) { const r = this.rand; return [1 - k + r() * k * 1.4, 1 - k + r() * k * 1.4, 1 - k + r() * k * 1.4].map((v) => r3(Math.min(1.06, v))); }
  pick(list) { return list[Math.floor(this.rand() * list.length)]; }
  ry() { return r3(this.rand() * Math.PI * 2); }
}

// ── 판매대 · 기둥 · 차양 (모든 노점 같음, 그리기는 gyeongdongMarket addStall) ──
function structure(st, bar = false) {
  st.add({ id: 'counter', type: 'counter', render: 'none', shape: { t: 'box', c: [0, 0, 0], w: 2.25, h: T, d: 0.92 }, support: true, fixed: true });
  for (const dx of [-1, 1]) for (const dz of [-1, 1]) st.add({ id: `post${dx}${dz}`, type: 'post', render: 'none', shape: { t: 'box', c: [dx * 1.0, 0, dz * 0.36], w: 0.08, h: 1.86, d: 0.08 }, fixed: true });
  st.add({ id: 'awning', type: 'awning', render: 'none', shape: { t: 'box', c: [0, 1.79, 0], w: 2.35, h: 0.16, d: 1.22 }, fixed: true });
  st.add({ id: 'ground', type: 'ground', render: 'none', shape: { t: 'box', c: [0, -0.2, 0], w: 6, h: 0.2, d: 6 }, support: true, ground: true, fixed: true });
  if (bar) st.add({ id: 'bar', type: 'bar', render: 'merge', shape: { t: 'cap', a: [-BAR.x, BAR.y, BAR.z], b: [BAR.x, BAR.y, BAR.z], r: BAR.r }, support: true, fixed: true });
}

// ── 그릇 · 받침 (한 덩어리로 그림) ──
/** 나무 상자: 바깥 w × h × d · 벽 두께 · 바닥 두께. inner = 담는 칸 (위는 열림). */
function crate(st, x, y, z, w, h, d, on, color = '#b77b42') {
  const t = 0.025, f = 0.02;
  return st.add({ type: 'crate', render: 'merge', params: { w, h, d, t, f, color }, shape: { t: 'box', c: [x, y, z], w, h, d }, on: [on],
    inner: { t: 'box', c: [x, y + f, z], w: w - 2 * t, h: 1, d: d - 2 * t, open: true }, floor: y + f, support: true });
}
/** 둥근 그릇 (바구니 · 소쿠리 · 양동이 · 화분 · 통): 바깥 반지름 r · 높이 h · 벽 두께 t · 바닥 두께 f. */
function round(st, kind, x, y, z, r, h, on, { t = 0.015, f = 0.015, color, extra } = {}) {
  return st.add({ type: kind, render: kind === 'glass' ? 'glass' : 'merge', params: { r, h, t, f, color, ...extra }, shape: { t: 'cyl', c: [x, y, z], r, h }, on: [on],
    inner: { t: 'cyl', c: [x, y + f, z], r: r - t, h: 1, open: true }, floor: y + f, rim: y + h, support: true });
}
function slab(st, type, x, y, z, w, h, d, on, params = {}, ry = 0) {
  return st.add({ type, render: 'merge', params: { w, h, d, ...params }, shape: { t: 'box', c: [x, y, z], w, h, d, ry }, on: [on], top: y + h, support: true });
}

// ── 쌓기: 큰 것이 아래 · 위는 아래 물건 사이 홈에 ──
/** 공 모양 물건을 아래 공들에 얹을 높이: 닿는 것 중 가장 높은 곳. */
function restOn(x, z, r, below) {
  let y = -Infinity, touch = [];
  for (const b of below) {
    const dh = Math.hypot(x - b.c[0], z - b.c[2]), rr = r + b.r;
    if (dh >= rr) continue;
    const yy = b.c[1] + Math.sqrt(rr * rr - dh * dh);
    if (yy > y + 1e-9) { y = yy; touch = [b]; } else if (Math.abs(yy - y) < 1e-6) touch.push(b);
  }
  return { y, touch };
}
/** 상자 안 피라미드: 바닥 nx × nz 줄 → 위층은 네 개(한 줄이면 두 개) 사이 홈에 · maxLayers 층. */
function pyramid(st, box, kind, nx, nz, maxLayers = 4) {
  const R = Z.fruit[kind].r, gap = 2 * R, out = [];
  const x0 = box.shape.c[0] - ((nx - 1) * gap) / 2, z0 = box.shape.c[2] - ((nz - 1) * gap) / 2;
  let layer = [];
  for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
    const r = r3(R * (0.94 + st.rand() * 0.06));
    layer.push(fruit(st, kind, x0 + i * gap, box.floor + r, z0 + k * gap, r, [box.id], box.id, i, k));
  }
  out.push(...layer);
  for (let L = 1, gx = nx, gz = nz; L < maxLayers; L++) {
    const next = [], ngx = Math.max(1, gx - 1), ngz = Math.max(1, gz - 1);
    if (gx === 1 && gz === 1) break;
    const at = (i, k) => layer.find((f) => f.gi === i && f.gk === k);
    for (let i = 0; i < ngx; i++) for (let k = 0; k < ngz; k++) {
      const sup = [at(i, k), at(i + (gx > 1 ? 1 : 0), k), at(i, k + (gz > 1 ? 1 : 0)), at(i + (gx > 1 ? 1 : 0), k + (gz > 1 ? 1 : 0))].filter((v, j, a) => v && a.indexOf(v) === j);
      const cx = sup.reduce((s, f) => s + f.shape.c[0], 0) / sup.length, cz = sup.reduce((s, f) => s + f.shape.c[2], 0) / sup.length;
      const r = r3(R * (0.92 + st.rand() * 0.06));
      const { y, touch } = restOn(cx, cz, r, sup.map((f) => f.shape));
      next.push(fruit(st, kind, cx, y, cz, r, sup.map((f) => f.id), box.id, i, k, touch.length));
    }
    out.push(...next); layer = next; gx = ngx; gz = ngz;
  }
  return out;
}
/** 둥근 소쿠리 위 한 무더기: 가운데 하나 + 여섯 둘레 → 홈 셋 → 꼭대기 하나. */
function mound(st, tray, kind) {
  const R = Z.fruit[kind].r, cx = tray.shape.c[0], cz = tray.shape.c[2], base = [];
  const put = (x, z, sup, j) => { const r = r3(R * (0.93 + st.rand() * 0.07)); const { y } = sup.length ? restOn(x, z, r, sup.map((f) => f.shape)) : { y: tray.floor + r }; return fruit(st, kind, x, y, z, r, sup.length ? sup.map((f) => f.id) : [tray.id], tray.id, j, 0); };
  base.push(put(cx, cz, [], 0));
  for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2 + 0.3; base.push(put(cx + Math.cos(a) * 2 * R, cz + Math.sin(a) * 2 * R, [], k + 1)); }
  const mid = [0, 2, 4].map((k) => { const s = [base[0], base[k + 1], base[k + 2]]; return put(s.reduce((v, f) => v + f.shape.c[0], 0) / 3, s.reduce((v, f) => v + f.shape.c[2], 0) / 3, s, 10 + k); });
  const top = put(mid.reduce((v, f) => v + f.shape.c[0], 0) / 3, mid.reduce((v, f) => v + f.shape.c[2], 0) / 3, mid, 20);
  return [...base, ...mid, top];
}
function fruit(st, kind, x, y, z, r, on, inId, gi, gk) {
  const s = r / Z.fruit[kind].r;
  // 꼭지가 위로 · 조금씩 기울고 돌아감 (아래층은 덜)
  const tilt = 0.25 * st.rand();
  return Object.assign(st.add({ type: kind, render: 'inst', p: [r3(x), r3(y), r3(z)], rot: [r3((st.rand() - 0.5) * tilt), st.ry(), r3((st.rand() - 0.5) * tilt)], s: [s, s, s], color: st.jitter(),
    shape: { t: 'sphere', c: [r3(x), r3(y), r3(z)], r }, on, in: inId }), { gi, gk });
}

// ── 꽃 ──
const PASTEL = { cream: '#fff1d2', peach: '#ffc6a3', coral: '#ff9b86', pink: '#ffc4d2', yellow: '#fff0a2', white: '#ffffff', leaf: '#cfe6ae' };
const FLOWER_COLORS = {
  tulip: ['coral', 'peach', 'pink', 'cream', 'yellow'],
  hyacinth: ['pink', 'cream', 'peach', 'white'],
  daisy: ['white', 'cream'],
  pompom: ['cream', 'pink', 'yellow', 'peach', 'white'],
  cosmos: ['pink', 'white', 'coral', 'peach'],
};
const tint = (name, st) => { const c = PASTEL[name]; const n = parseInt(c.slice(1), 16), j = st.jitter(0.04); return [((n >> 16) & 255) / 255 * j[0], ((n >> 8) & 255) / 255 * j[1], (n & 255) / 255 * j[2]].map((v) => r3(Math.min(1, v))); };

/** 꽃 한 송이: 줄기 a(그릇 안) → b(송이 밑), 송이 가운데는 b 에서 줄기 방향으로 반지름만큼. */
function flower(st, kind, a, b, holder, scale = 1) {
  const R = Z.bloom[kind].r * scale, d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...d), u = d.map((v) => v / L);
  const c = b.map((v, i) => r3(v + u[i] * R * Z.bloom[kind].lift));
  // 줄기 방향으로 기울인 회전 (y 축 → u): x · z 축 기울기
  const rx = r3(Math.atan2(u[2], u[1])), rz = r3(-Math.atan2(u[0], Math.hypot(u[1], u[2])));
  const stem = st.add({ type: 'stem', render: 'inst', p: a.map(r3), rot: [rx, 0, rz], s: [1, r3(L), 1], color: st.jitter(0.05), stem: { a: a.map(r3), b: b.map(r3), in: holder }, shape: null, in: holder });
  const bloom = st.add({ type: kind, render: 'inst', p: c, rot: [rx, st.ry(), rz], s: [scale, scale, scale], color: tint(st.pick(FLOWER_COLORS[kind]), st),
    shape: { t: 'sphere', c, r: r3(R) }, on: [stem.id], in: null, bloomOf: stem.id });
  return { stem, bloom };
}
/** 병 · 양동이에 꽂은 꽃: 가운데 한 송이 + 둘레 n 송이 (송이끼리 닿지 않게 둘레 반지름을 정함), 줄기는 입구 안으로 모임. */
function vaseFlowers(st, vase, kinds, n, height, scale = 1) {
  const [vx, , vz] = vase.shape.c, mouth = vase.rim, inR = vase.inner.r;
  const R = Math.max(...kinds.map((k) => Z.bloom[k].r)) * scale * 1.06;
  const ring = Math.max(R / Math.sin(Math.PI / n), 0.75 * inR);
  const out = [];
  const spot = (x, y, z, kind) => {
    // 줄기 아래 끝: 그릇 안 깊이 (입구 아래 · 송이 쪽으로 조금) → 입구에서 줄기가 가운데로 모임
    const dx = x - vx, dz = z - vz, dl = Math.hypot(dx, dz) || 1, off = Math.min(inR * 0.3, dl * 0.15), deep = Math.min(0.13, mouth - vase.floor - 0.012);
    const a = [vx + (dx / dl) * off * (dl > 0.001 ? 1 : 0), mouth - deep, vz + (dz / dl) * off * (dl > 0.001 ? 1 : 0)];
    const b = [x, y - Z.bloom[kind].r * scale * Z.bloom[kind].lift, z];
    out.push(flower(st, kind, a, b, vase.id, scale));
  };
  const y0 = mouth + height, phase = st.rand() * Math.PI; // 둘레는 고르게 (송이끼리 같은 간격)
  // 가운데 송이는 둘레 송이와 닿지 않을 만큼 위로 (둘레 높이 흔들림 ±0.1R 포함)
  const up = Math.sqrt(Math.max(0, (2.08 * R) ** 2 - ring ** 2)) + R * 0.12;
  spot(vx, y0 + up, vz, kinds[0]);
  for (let k = 0; k < n; k++) {
    const ang = (k / n) * Math.PI * 2 + phase;
    spot(vx + Math.cos(ang) * ring, y0 - R * 0.1 + st.rand() * R * 0.2, vz + Math.sin(ang) * ring, kinds[(k + 1) % kinds.length]);
  }
  return out;
}

// ── 가격표: 작은 칠판 카드 (받침 다리 + 판) · 글씨는 그림판 칸 번호 ──
function card(st, x, z, label, on, y = T, ry = 0) {
  return st.add({ type: 'card', render: 'card', params: { label }, p: [x, y, z], rot: [0, ry, 0], shape: { t: 'box', c: [x, y, z], w: 0.15, h: 0.13, d: 0.05, ry }, on: [on] });
}
export const CARD_LABELS = ['1,000원', '2,000원', '3,000원', '5,000원', '한 바구니', '오늘 특가', '싱싱해요', '국산'];

// ════════════════════════ 노점마다 ════════════════════════
const BUILD = {
  flower(st) {
    structure(st);
    // 판매대 뒤줄: 함석 양동이 셋 · 유리병 둘 (번갈아)
    const back = [['bucket', -0.74], ['glass', -0.4], ['bucket', -0.06], ['glass', 0.28], ['bucket', 0.62]];
    const sets = [[['tulip', 'tulip'], 6], [['hyacinth'], 3], [['pompom', 'daisy'], 6], [['tulip'], 3], [['cosmos', 'pompom'], 6]];
    back.forEach(([kind, x], i) => {
      const v = kind === 'bucket' ? round(st, 'bucket', x, T, -0.27, 0.1, 0.17, 'counter', { t: 0.012 }) : round(st, 'glass', x, T, -0.27, 0.062, 0.2, 'counter', { t: 0.008, f: 0.02 });
      vaseFlowers(st, v, sets[i][0], sets[i][1], kind === 'bucket' ? 0.2 : 0.2);
    });
    // 판매대 앞: 포장지로 싼 꽃다발 셋을 비스듬히 눕힘 (크라프트 · 연분홍 · 크라프트)
    [[-0.6, 0.5, '#d9b07a'], [0, -0.35, '#f7c9d4'], [0.6, 0.42, '#d9b07a']].forEach(([x, ry, paper], i) => {
      const L = Z.bouquet.len, rr = Z.bouquet.r, z = 0.24, c = Math.cos(ry), s = Math.sin(ry);
      const a = [x - c * L / 2, T + rr, z + s * L / 2], b = [x + c * L / 2, T + rr, z - s * L / 2];
      st.add({ type: 'bouquet', render: 'merge', params: { paper, kinds: [['tulip', 'daisy', 'pompom'], ['hyacinth', 'cosmos', 'tulip'], ['pompom', 'tulip', 'daisy']][i] }, p: [x, T, z], rot: [0, ry, 0],
        shape: { t: 'cap', a: a.map(r3), b: b.map(r3), r: rr }, on: ['counter'] });
    });
    card(st, -0.3, 0.42, 3, 'counter'); card(st, 0.27, 0.42, 2, 'counter', T, 0.12);
    // 옆 바닥: 계단식 나무 선반 (서쪽 · 뒤로 갈수록 높게) + 흙이 보이는 화분
    const sx = -1.6, steps = [[0.12, 0.12], [0.26, -0.05], [0.4, -0.22]];
    steps.forEach(([h, z], k) => {
      const step = slab(st, 'step', sx, 0, z, 0.52, h, 0.17, 'ground', { color: k % 2 ? '#a26c41' : '#b07849' });
      step.id = `step${k}`;
      [-0.13, 0.13].forEach((dx, j) => {
        const pot = round(st, 'pot', sx + dx, h, z, 0.065, 0.1, step.id, { t: 0.01, f: 0.02 });
        const kinds = [['tulip'], ['pompom'], ['daisy'], ['cosmos'], ['hyacinth'], ['tulip']][k * 2 + j];
        // 흙(그릇 안 위) 에 심음: 송이 하나 + 작은 송이 하나
        const soil = pot.rim - 0.015;
        pot.soil = soil;
        const top = soil + 0.14 + st.rand() * 0.03;
        flower(st, kinds[0], [sx + dx, soil - 0.02, z], [sx + dx + 0.012, top, z + 0.008], pot.id, 0.9);
      });
    });
    // 바닥 양동이: 판매대 앞 양옆 (긴 꽃)
    [[-1.45, 0.42, ['tulip', 'hyacinth']], [1.42, 0.36, ['cosmos', 'daisy']]].forEach(([x, z, kinds]) => {
      const b = round(st, 'bucket', x, 0, z, 0.12, 0.24, 'ground', { t: 0.012 });
      vaseFlowers(st, b, kinds, 6, 0.3, 1.05);
    });
    card(st, -1.82, 0.4, 0, 'ground', 0);
    return [[-1.88, -1.32, -0.32, 0.6], [1.28, 1.56, 0.22, 0.5]]; // 바닥 진열 충돌 칸 (x0, x1, z0, z1)
  },

  fruit(st) {
    structure(st);
    // 뒤: 판매대 위 받침 단 + 상자 셋 (사과 · 배 · 감) — 상자 위는 피라미드
    const riser = slab(st, 'riser', 0, T, -0.27, 1.86, 0.1, 0.34, 'counter', { color: '#9b6a42' });
    [['apple', -0.62], ['pear', 0], ['persimmon', 0.62]].forEach(([kind, x]) => {
      const c = crate(st, x, riser.top, -0.27, 0.6, 0.15, 0.32, riser.id);
      const R = Z.fruit[kind].r;
      pyramid(st, c, kind, Math.floor((0.6 - 0.05) / (2 * R)), Math.floor((0.32 - 0.05) / (2 * R)), 4);
    });
    // 앞: 대나무 소쿠리에 한 무더기씩 (귤 · 복숭아 · 사과)
    [['tangerine', -0.6, 0.15], ['peach', 0, 0.165], ['apple', 0.6, 0.165]].forEach(([kind, x, r]) => mound(st, round(st, 'sokuri', x, T, 0.25, r, 0.04, 'counter', { t: 0.012, f: 0.012 }), kind));
    card(st, -0.3, 0.4, 4, 'counter', T, -0.1); card(st, 0.3, 0.4, 6, 'counter', T, 0.12);
    // 판매대 앞 바닥: 귤 · 복숭아 상자 (낮은 받침 위)
    [['tangerine', -0.62], ['peach', 0.62]].forEach(([kind, x]) => {
      const c = crate(st, x, 0, 0.78, 0.52, 0.16, 0.36, 'ground', '#c08a50');
      const R = Z.fruit[kind].r;
      pyramid(st, c, kind, Math.floor((0.52 - 0.05) / (2 * R)), Math.floor((0.36 - 0.05) / (2 * R)), 3);
    });
    card(st, 0, 0.92, 2, 'ground', 0);
    return [[-0.92, 0.92, 0.58, 0.98]];
  },

  vegetable(st) {
    structure(st);
    // 배추: 상자에 세워서 (겉잎 벌어짐)
    const cc = crate(st, -0.6, T, -0.26, 0.5, 0.14, 0.34, 'counter');
    for (let i = 0; i < 3; i++) for (let k = 0; k < 2; k++) {
      const x = -0.6 + (i - 1) * 0.145, z = -0.26 + (k - 0.5) * 0.145, s = 0.94 + st.rand() * 0.06;
      st.add({ type: 'cabbage', render: 'inst', p: [r3(x), cc.floor, r3(z)], rot: [0, st.ry(), 0], s: [s, s, s], color: st.jitter(0.05), shape: { t: 'cyl', c: [r3(x), cc.floor, r3(z)], r: r3(Z.cabbage.r * s), h: r3(Z.cabbage.h * s) }, on: [cc.id], in: cc.id });
    }
    // 무: 깊은 바구니에 세워 잎이 밖으로
    const bk = round(st, 'basket', 0.55, T, -0.24, 0.17, 0.1, 'counter', { t: 0.015, f: 0.015 }); // 얕은 바구니: 흰 몸통이 테 위로
    [[0, 0], ...[0, 1, 2, 3, 4, 5].map((k) => [Math.cos(k * 1.047) * 0.077, Math.sin(k * 1.047) * 0.077])].forEach(([dx, dz]) => {
      const s = 0.95 + st.rand() * 0.05, x = r3(0.55 + dx), z = r3(-0.24 + dz);
      const rd = st.add({ type: 'radish', render: 'inst', p: [x, bk.floor, z], rot: [0, st.ry(), 0], s: [s, s, s], color: st.jitter(0.04), shape: { t: 'cyl', c: [x, bk.floor, z], r: r3(Z.radish.r * s), h: r3(Z.radish.h * s) }, on: [bk.id], in: bk.id });
      // 잎 다발 (모델은 무와 한 몸 · 검사는 따로: 이웃 무 잎끼리 겹치지 않게)
      st.add({ type: 'radishLeaf', render: 'none', shape: { t: 'cyl', c: [x, r3(bk.floor + Z.radish.h * s), z], r: r3(0.032 * s), h: r3(0.16 * s) }, on: [rd.id] });
    });
    // 대파: 고무줄로 묶어 판매대에 눕힘 (둘)
    [0.28, 0.37].forEach((z) => {
      const r = Z.onion.r, x = -0.45 + (st.rand() - 0.5) * 0.04, L = Z.onion.len;
      st.add({ type: 'onion', render: 'inst', p: [r3(x), T + r, z], rot: [0, r3((st.rand() - 0.5) * 0.04), 0], s: [1, 1, 1], color: st.jitter(0.04), shape: { t: 'cap', a: [r3(x - L / 2 + r), T + r, z], b: [r3(x + L / 2 - r), T + r, z], r }, on: ['counter'] });
    });
    // 빨간 고추: 소쿠리에 수북이 (둥근 더미 위에 고추)
    const sk = round(st, 'sokuri', 0.45, T, 0.24, 0.17, 0.04, 'counter', { t: 0.012, f: 0.012 });
    const heap = st.add({ type: 'pepperHeap', render: 'merge', params: { rx: 0.13, ry: 0.07 }, shape: { t: 'ell', c: [0.45, r3(sk.floor + 0.07), 0.24], rx: 0.13, ry: 0.07, rz: 0.13 }, on: [sk.id], in: sk.id, support: true });
    peppers(st, heap, 80, sk);
    card(st, -0.05, 0.4, 0, 'counter', T, 0.1);
    // 옆 바닥 상자: 호박 (둘 + 위에 하나)
    const pc = crate(st, 1.45, 0, 0.25, 0.5, 0.15, 0.36, 'ground', '#c08a50');
    const pumps = [-0.105, 0.105].map((dx) => { const r = Z.pumpkin.r * (0.96 + st.rand() * 0.04), x = r3(1.45 + dx); return st.add({ type: 'pumpkin', render: 'inst', p: [x, r3(pc.floor + r), 0.25], rot: [0, st.ry(), 0], s: [r / Z.pumpkin.r, r / Z.pumpkin.r, r / Z.pumpkin.r], color: st.jitter(0.05), shape: { t: 'sphere', c: [x, r3(pc.floor + r), 0.25], r: r3(r) }, on: [pc.id], in: pc.id }); });
    { const r = Z.pumpkin.r * 0.85, { y } = restOn(1.45, 0.25, r, pumps.map((p) => p.shape)); st.add({ type: 'pumpkin', render: 'inst', p: [1.45, r3(y), 0.25], rot: [0, st.ry(), 0], s: [0.85, 0.85, 0.85], color: st.jitter(0.05), shape: { t: 'sphere', c: [1.45, r3(y), 0.25], r: r3(r) }, on: pumps.map((p) => p.id), in: pc.id }); }
    card(st, 1.45, 0.5, 2, 'ground', 0);
    return [[1.18, 1.72, 0.05, 0.62]];
  },

  dry(st) {
    structure(st, true);
    // 북어: 끈으로 엮어 뒤 막대에 매달기 (네 줄 · 줄마다 셋)
    [-0.66, -0.22, 0.22, 0.66].forEach((x) => {
      const top = BAR.y + BAR.r, bottom = 1.0;
      const rope = st.add({ type: 'rope', render: 'merge', params: { r: 0.007 }, shape: { t: 'cap', a: [x, top, BAR.z], b: [x, bottom, BAR.z], r: 0.007 }, hang: { bar: 'bar' } });
      [1.62, 1.4, 1.18].forEach((y, k) => {
        const L = Z.pollack.len, r = Z.pollack.r, dz = 0.006 + r; // 줄 앞에 매듭으로 묶음
        st.add({ type: 'pollack', render: 'inst', p: [x, y, r3(BAR.z + dz)], rot: [0, r3((k % 2 ? 0.25 : -0.25) + (st.rand() - 0.5) * 0.2), 0], s: [1, 1, 1], color: st.jitter(0.05),
          shape: { t: 'cap', a: [x, r3(y - r), r3(BAR.z + dz)], b: [x, r3(y - L + r), r3(BAR.z + dz)], r }, hang: { by: rope.id, at: [x, y, BAR.z] } });
      });
    });
    // 멸치: 넓은 소쿠리 둘에 펼쳐 담기
    [-0.5, 0.5].forEach((x) => {
      const sk = round(st, 'sokuri', x, T, 0.16, 0.21, 0.035, 'counter', { t: 0.012, f: 0.012 });
      const pts = [];
      for (let t = 0; t < 900 && pts.length < 60; t++) {
        const a = st.rand() * Math.PI * 2, d = Math.sqrt(st.rand()) * (sk.inner.r - 0.03), px = x + Math.cos(a) * d, pz = 0.16 + Math.sin(a) * d;
        if (pts.some(([qx, qz]) => Math.hypot(qx - px, qz - pz) < 0.05)) continue;
        pts.push([px, pz]);
        const ry = st.ry();
        st.add({ type: 'anchovy', render: 'inst', p: [r3(px), sk.floor, r3(pz)], rot: [0, ry, 0], s: [1, 1, 1], color: st.jitter(0.06), shape: { t: 'box', c: [r3(px), sk.floor, r3(pz)], w: Z.anchovy.len, h: Z.anchovy.h, d: Z.anchovy.w, ry }, on: [sk.id], in: sk.id });
      }
    });
    // 김: 묶음을 가운데 앞에 넷 쌓기
    let below = 'counter', y = T;
    for (let k = 0; k < 4; k++) {
      const ry = r3((st.rand() - 0.5) * 0.16), x = r3((st.rand() - 0.5) * 0.02), z = r3(0.24 + (st.rand() - 0.5) * 0.02);
      const g = st.add({ type: 'gim', render: 'inst', p: [x, r3(y), z], rot: [0, ry, 0], s: [1, 1, 1], color: st.jitter(0.03), shape: { t: 'box', c: [x, r3(y), z], w: Z.gim.w, h: Z.gim.h, d: Z.gim.d, ry }, on: [below], support: true });
      below = g.id; y += Z.gim.h;
    }
    // 오징어: 뒤쪽 양옆에 납작하게 겹쳐 (다섯 장 · 조금씩 밀려)
    [-0.44, 0.44].forEach((x0) => {
      let below2 = 'counter', y2 = T;
      for (let k = 0; k < 5; k++) {
        const ry = r3((x0 < 0 ? 0.2 : -0.2) + (st.rand() - 0.5) * 0.1), x = r3(x0 + k * 0.008), z = r3(-0.25 + k * 0.012);
        const s = st.add({ type: 'squid', render: 'inst', p: [x, r3(y2), z], rot: [0, ry, 0], s: [1, 1, 1], color: st.jitter(0.05), shape: { t: 'box', c: [x, r3(y2), z], w: Z.squid.w, h: Z.squid.h, d: Z.squid.d, ry }, on: [below2], support: true });
        below2 = s.id; y2 += Z.squid.h;
      }
    });
    card(st, -0.02, 0.41, 1, 'counter', T, 0); card(st, 0, 0.06, 5, 'counter', T, 0.08);
    return [];
  },

  ricecake(st) {
    structure(st);
    // 나무 쟁반 넷 (가래떡 · 꿀떡 · 인절미 · 무지개떡) — 테 위에 얇은 비닐 덮개
    const kinds = ['garae', 'kkul', 'injeolmi', 'mujigae'];
    kinds.forEach((kind, i) => {
      const x = -0.69 + i * 0.46, z = 0.1, tw = 0.44, td = 0.34, rim = 0.05;
      const tray = slab(st, 'tray', x, T, z, tw, rim, td, 'counter', { floor: 0.012, rim: 0.012 });
      tray.floor = T + 0.012; tray.inner = { t: 'box', c: [x, T + 0.012, z], w: tw - 0.024, h: 1, d: td - 0.024, open: true };
      const fill = (nx, nz, gx, gz, make) => { for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) make(x + (a - (nx - 1) / 2) * gx, z + (b - (nz - 1) / 2) * gz, a, b); };
      if (kind === 'garae') fill(2, 7, 0.205, 0.043, (px, pz) => { const L = Z.garae.len, r = Z.garae.r, jx = (st.rand() - 0.5) * 0.004; st.add({ type: 'garae', render: 'inst', p: [r3(px + jx), r3(tray.floor + r), r3(pz)], rot: [st.ry(), 0, 0], s: [1, 1, 1], color: st.jitter(0.03), shape: { t: 'cap', a: [r3(px + jx - L / 2 + r), r3(tray.floor + r), r3(pz)], b: [r3(px + jx + L / 2 - r), r3(tray.floor + r), r3(pz)], r }, on: [tray.id], in: tray.id }); });
      if (kind === 'kkul') fill(8, 6, 0.048, 0.048, (px, pz, a, b) => { const r = Z.kkul.r * (0.95 + st.rand() * 0.05); st.add({ type: 'kkul', render: 'inst', p: [r3(px), r3(tray.floor + r), r3(pz)], rot: [0, st.ry(), 0], s: [r / Z.kkul.r, (r / Z.kkul.r) * 0.92, r / Z.kkul.r], color: tint(['pink', 'white', 'leaf', 'yellow'][(a + b) % 4], st), shape: { t: 'sphere', c: [r3(px), r3(tray.floor + r), r3(pz)], r: r3(r) }, on: [tray.id], in: tray.id }); });
      if (kind === 'injeolmi') fill(7, 5, 0.055, 0.058, (px, pz) => { const ry = r3((st.rand() - 0.5) * 0.3); st.add({ type: 'injeolmi', render: 'inst', p: [r3(px), tray.floor, r3(pz)], rot: [0, ry, 0], s: [1, 1, 1], color: st.jitter(0.04), shape: { t: 'box', c: [r3(px), tray.floor, r3(pz)], w: Z.injeolmi.w, h: Z.injeolmi.h, d: Z.injeolmi.w, ry }, on: [tray.id], in: tray.id }); });
      if (kind === 'mujigae') fill(5, 4, 0.08, 0.075, (px, pz) => { const ry = r3((st.rand() - 0.5) * 0.12); st.add({ type: 'mujigae', render: 'inst', p: [r3(px), tray.floor, r3(pz)], rot: [0, ry, 0], s: [1, 1, 1], color: st.jitter(0.03), shape: { t: 'box', c: [r3(px), tray.floor, r3(pz)], w: Z.mujigae.w, h: Z.mujigae.h, d: Z.mujigae.d, ry }, on: [tray.id], in: tray.id }); });
      st.add({ type: 'film', render: 'glass', params: { w: tw, d: td }, shape: { t: 'box', c: [x, tray.top, z], w: tw, h: 0.002, d: td }, on: [tray.id] });
    });
    // 투명 포장 용기: 뒤에 둘씩 셋 높이로 (안에 떡)
    [-0.5, 0.5].forEach((x, side) => {
      let below = 'counter', y = T;
      for (let k = 0; k < 3; k++) {
        const box = st.add({ type: 'pack', render: 'glass', params: { w: Z.pack.w, h: Z.pack.h, d: Z.pack.d }, shape: { t: 'box', c: [x, r3(y), -0.3], w: Z.pack.w, h: Z.pack.h, d: Z.pack.d }, on: [below], inner: { t: 'box', c: [x, r3(y + 0.004), -0.3], w: Z.pack.w - 0.008, h: Z.pack.h - 0.008, d: Z.pack.d - 0.008 }, floor: r3(y + 0.004), support: true });
        const kind = side ? 'kkul' : 'injeolmi';
        for (let a = 0; a < 3; a++) for (let b = 0; b < 2; b++) {
          const px = r3(x + (a - 1) * 0.056), pz = r3(-0.3 + (b - 0.5) * 0.056);
          if (kind === 'kkul') { const r = Z.kkul.r; st.add({ type: 'kkul', render: 'inst', p: [px, r3(box.floor + r), pz], rot: [0, 0, 0], s: [1, 0.92, 1], color: tint(['pink', 'white', 'leaf'][(a + b) % 3], st), shape: { t: 'sphere', c: [px, r3(box.floor + r), pz], r }, on: [box.id], in: box.id }); }
          else st.add({ type: 'injeolmi', render: 'inst', p: [px, box.floor, pz], rot: [0, 0, 0], s: [1, 1, 1], color: st.jitter(0.03), shape: { t: 'box', c: [px, box.floor, pz], w: Z.injeolmi.w, h: Z.injeolmi.h, d: Z.injeolmi.w }, on: [box.id], in: box.id });
        }
        below = box.id; y += Z.pack.h;
      }
    });
    card(st, -0.23, 0.4, 0, 'counter', T, 0); card(st, 0.69, 0.4, 7, 'counter', T, -0.12);
    return [];
  },

  sundry(st) {
    structure(st, true);
    // 빗자루 둘 · 국자 둘: 뒤 막대에 S 고리로 걸기
    [['broom', -0.8], ['broom', -0.56], ['ladle', -0.33], ['ladle', -0.17]].forEach(([kind, x]) => {
      const hook = st.add({ type: 'hook', render: 'merge', params: {}, shape: { t: 'cap', a: [x, BAR.y + BAR.r, BAR.z], b: [x, r3(BAR.y - 0.08), BAR.z], r: 0.006 }, hang: { bar: 'bar' } });
      const top = r3(BAR.y - 0.08), L = Z[kind].len, r = Z[kind].r;
      st.add({ type: kind, render: 'inst', p: [x, top, BAR.z], rot: [0, r3((st.rand() - 0.5) * 0.3), 0], s: [1, 1, 1], color: st.jitter(0.05), shape: { t: 'cap', a: [x, r3(top - r - 0.005), BAR.z], b: [x, r3(top - L + r), BAR.z], r }, hang: { by: hook.id, at: [x, top, BAR.z] } });
    });
    // 대나무 바구니: 크기 순서로 포개기 (큰 것 아래)
    let holder = null;
    [[0.21, 0.1], [0.17, 0.09], [0.13, 0.085], [0.095, 0.07]].forEach(([r, h], k) => {
      const y = holder ? holder.floor : T;
      const b = round(st, 'basket', -0.5, y, 0.2, r, h, holder ? holder.id : 'counter', { t: 0.012, f: 0.012 });
      if (holder) b.in = holder.id;
      holder = b;
    });
    // 선반 (오른쪽 뒤): 두 칸 · 나무 그릇 포개기 · 수저 세트
    // 선반 틀: 옆판 둘 · 뒤판 · 윗판 (그리기는 shelf 하나로) · 칸 판 둘
    st.add({ type: 'shelf', render: 'merge', params: { w: 0.82, h: 0.5, d: 0.26, x: 0.5, z: -0.31 }, p: [0.5, T, -0.31], shape: null });
    for (const [dx, w, d, dz] of [[-0.4, 0.02, 0.26, 0], [0.4, 0.02, 0.26, 0], [0, 0.82, 0.015, -0.1225]]) st.add({ type: 'panel', render: 'none', shape: { t: 'box', c: [0.5 + dx, T, -0.31 + dz], w, h: 0.5, d }, on: ['counter'], fixed: true });
    st.add({ type: 'panel', render: 'none', shape: { t: 'box', c: [0.5, T + 0.48, -0.31], w: 0.82, h: 0.02, d: 0.26 }, fixed: true });
    const boards = [T + 0.03, T + 0.29].map((y, k) => st.add({ id: `board${k}`, type: 'board', render: 'none', shape: { t: 'box', c: [0.5, y - 0.025, -0.3025], w: 0.78, h: 0.025, d: 0.245 }, top: y, support: true, fixed: true }));
    [0.27, 0.5].forEach((x, k) => {
      let below = boards[0];
      [[0.075, 0.045], [0.062, 0.04], [0.05, 0.035]].forEach(([r, h], j) => {
        const y = j ? below.floor : boards[0].top;
        const bw = round(st, 'bowl', x, y, -0.3, r, h, below.id, { t: 0.008, f: 0.008, extra: { tone: (k + j) % 2 } });
        if (j) bw.in = below.id;
        below = bw;
      });
    });
    [0.25, 0.48, 0.72].forEach((x) => {
      let below = boards[1], y = boards[1].top;
      for (let k = 0; k < 3; k++) {
        const ry = r3((st.rand() - 0.5) * 0.12);
        const s = st.add({ type: 'spoonset', render: 'inst', p: [x, r3(y), -0.31], rot: [0, ry, 0], s: [1, 1, 1], color: st.jitter(0.04), shape: { t: 'box', c: [x, r3(y), -0.31], w: Z.spoonset.w, h: Z.spoonset.h, d: Z.spoonset.d, ry }, on: [below.id], support: true });
        below = s; y += Z.spoonset.h;
      }
    });
    // 나무 그릇 하나 더 · 앞쪽 (오른쪽)
    round(st, 'bowl', 0.42, T, 0.25, 0.09, 0.055, 'counter', { t: 0.009, f: 0.009, extra: { tone: 1 } });
    card(st, 0.05, 0.38, 3, 'counter', T, 0.1); card(st, 0.72, 0.36, 1, 'counter', T, -0.1);
    // 옆 바닥 통: 돌돌 만 돗자리를 세워 둠
    const barrel = round(st, 'barrel', 1.45, 0, 0.3, 0.17, 0.34, 'ground', { t: 0.018, f: 0.02 });
    [[0, 0], [0.076, 0], [-0.076, 0], [0, 0.076], [0, -0.076]].forEach(([dx, dz], k) => {
      const x = r3(1.45 + dx), z = r3(0.3 + dz), h = r3(Z.mat.h * (0.92 + st.rand() * 0.08));
      st.add({ type: 'mat', render: 'inst', p: [x, barrel.floor, z], rot: [0, st.ry(), 0], s: [1, h / Z.mat.h, 1], color: st.jitter(0.05), shape: { t: 'cyl', c: [x, barrel.floor, z], r: Z.mat.r, h }, on: [barrel.id], in: barrel.id, tone: k % 3 });
    });
    card(st, 1.45, 0.62, 4, 'ground', 0);
    return [[1.26, 1.64, 0.1, 0.7]];
  },
};

/** 고추 더미: 둥근 더미 겉면에 고추를 눕혀 붙임 (서로 겹치지 않게). */
function peppers(st, heap, n, tray) {
  const { c, rx, ry } = heap.shape, L = Z.pepper.len, r = Z.pepper.r, placed = [];
  for (let t = 0; t < 12000 && placed.length < n; t++) {
    const th = st.rand() * Math.PI * 2, ph = Math.acos(1 - st.rand() * 0.66); // 더미 윗부분 (흘러내리지 않을 만큼 · 70° 안)
    const nx = Math.sin(ph) * Math.cos(th), ny = Math.cos(ph), nz = Math.sin(ph) * Math.sin(th);
    // 타원 겉면의 점 + 바깥으로 반지름만큼 (닿게)
    const px = c[0] + nx * rx, py = c[1] + ny * ry, pz = c[2] + nz * rx;
    const gx = nx / rx, gy = ny / ry, gz = nz / rx, gl = Math.hypot(gx, gy, gz);
    const q = [px + (gx / gl) * r, py + (gy / gl) * r, pz + (gz / gl) * r];
    // 겉면에 나란한 방향: 아무 방향에서 겉면 법선 성분을 뺌
    const n0 = [gx / gl, gy / gl, gz / gl], ang = st.rand() * Math.PI * 2, v = [Math.cos(ang), (st.rand() - 0.5) * 0.4, Math.sin(ang)];
    const dn = v[0] * n0[0] + v[1] * n0[1] + v[2] * n0[2];
    let tx = v[0] - dn * n0[0], ty = v[1] - dn * n0[1], tz = v[2] - dn * n0[2];
    const tl = Math.hypot(tx, ty, tz); tx /= tl; ty /= tl; tz /= tl;
    const h = L / 2 - r, a = [q[0] - tx * h, q[1] - ty * h, q[2] - tz * h], b = [q[0] + tx * h, q[1] + ty * h, q[2] + tz * h];
    if (placed.some((p) => segDist(a, b, p.a, p.b) < 2 * r + 0.002)) continue;
    // 양 끝도 더미 겉면 밖 (파고들지 않게): 끝에서 겉면까지
    const inside = (p) => ((p[0] - c[0]) / rx) ** 2 + ((p[1] - c[1]) / ry) ** 2 + ((p[2] - c[2]) / rx) ** 2 < 1;
    if (inside(a) || inside(b) || Math.min(a[1], b[1]) - r < tray.floor) continue;
    if (((q[0] - c[0]) / rx) ** 2 + ((q[2] - c[2]) / rx) ** 2 > 0.9) continue; // 무게중심이 더미 위 (흘러내리지 않게)
    // 소쿠리 안쪽 (테 안) 에만
    const lim = tray.inner.r - r - 0.004, tc = tray.shape.c;
    if ([a, b].some((p) => Math.hypot(p[0] - tc[0], p[2] - tc[2]) > lim)) continue;
    placed.push({ a, b });
    const yaw = Math.atan2(-tz, tx), pitch = Math.asin(Math.max(-1, Math.min(1, ty)));
    st.add({ type: 'pepper', render: 'inst', p: q.map(r3), rot: [r3(st.rand() * 6.28), r3(yaw), r3(pitch)], euler: 'YZX', s: [1, 1, 1], color: st.jitter(0.06), shape: { t: 'cap', a: a.map(r3), b: b.map(r3), r }, on: [heap.id], in: tray.id });
  }
}
export function segDist(p1, q1, p2, q2) {
  const d1 = q1.map((v, i) => v - p1[i]), d2 = q2.map((v, i) => v - p2[i]), r = p1.map((v, i) => v - p2[i]);
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r);
  let s, t;
  if (a <= 1e-12 && e <= 1e-12) return Math.hypot(...r);
  if (a <= 1e-12) { s = 0; t = Math.min(1, Math.max(0, f / e)); }
  else {
    const c = dot(d1, r);
    if (e <= 1e-12) { t = 0; s = Math.min(1, Math.max(0, -c / a)); }
    else {
      const b = dot(d1, d2), den = a * e - b * b;
      s = den ? Math.min(1, Math.max(0, (b * f - c * e) / den)) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = Math.min(1, Math.max(0, -c / a)); } else if (t > 1) { t = 1; s = Math.min(1, Math.max(0, (b - c) / a)); }
    }
  }
  const c1 = p1.map((v, i) => v + d1[i] * s), c2 = p2.map((v, i) => v + d2[i] * t);
  return Math.hypot(c1[0] - c2[0], c1[1] - c2[1], c1[2] - c2[2]);
}

/** 노점 하나의 진열품 목록 + 바닥 진열 충돌 칸 (노점 좌표). */
export function stallWares(id) {
  const st = new Stall(id), floors = BUILD[id]?.(st) ?? [];
  return { id, items: st.items, floors };
}
export const WARE_STALLS = Object.keys(BUILD);

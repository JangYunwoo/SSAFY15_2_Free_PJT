// ============================================================
//  초록 순환열차 선로 계획 (순수 데이터 — DOM/three 없이 동작, node --test 로 검사)
//  역 → 다음 역을 칸 단위로 길찾기 해서 이은 뒤, 구간끼리 겹치거나 역에서 꼬인 고리를 지움
// ============================================================
import { NX, NZ, HX, HZ, T, WK, ZN, EX } from './seoulMap.js';

const CROSS = { 양화대교: -3, 잠실대교: 3 }; // 한강을 건너는 곳: 그 다리에서 몇 칸 옆
const REUSE = 6;           // 앞 구간 선로 옆 칸은 이만큼 비싸게 (구간끼리 겹치거나 엇갈리지 않게)
const LOOP_WINDOW = 40;    // 이 칸 수 안에서 되돌아와 붙는 짧은 고리(역에서 들어갔다 바로 나오는 꼬임)는 잘라냄

// ---------- 길찾기 (A*) ----------
function findPath(m, start, goal, cost) {
  const N = NX * NZ, g = new Float32Array(N).fill(Infinity), from = new Int32Array(N).fill(-1), closed = new Uint8Array(N);
  const heap = [];
  const push = (k, f) => { heap.push([f, k]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = i * 2 + 1, r = l + 1; let s = i; if (l < heap.length && heap[l][0] < heap[s][0]) s = l; if (r < heap.length && heap[r][0] < heap[s][0]) s = r; if (s === i) break; [heap[s], heap[i]] = [heap[i], heap[s]]; i = s; } } return top; };
  const gx = goal % NX, gz = (goal / NX) | 0;
  const h = (k) => { const dx = Math.abs(k % NX - gx), dz = Math.abs(((k / NX) | 0) - gz); return Math.max(dx, dz) + 0.414 * Math.min(dx, dz); };
  g[start] = 0; push(start, h(start));
  const D = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];
  while (heap.length) {
    const [, k] = pop();
    if (closed[k]) continue;
    if (k === goal) break;
    closed[k] = 1;
    const x = k % NX, z = (k / NX) | 0;
    for (const [dx, dz, len] of D) {
      const nx = x + dx, nz = z + dz;
      if (nx < 0 || nz < 0 || nx >= NX || nz >= NZ) continue;
      const j = nz * NX + nx, c = cost(j);
      if (!isFinite(c)) continue;
      if (dx && dz && (!isFinite(cost(z * NX + nx)) || !isFinite(cost(nz * NX + x)))) continue; // 모서리 끼어 지나가지 않게
      const ng = g[k] + c * len;
      if (ng < g[j]) { g[j] = ng; from[j] = k; push(j, ng + h(j)); }
    }
  }
  if (!isFinite(g[goal])) return null;
  const out = [];
  for (let k = goal; k !== -1; k = from[k]) out.push(k);
  return out.reverse();
}

// 닫힌 선 부드럽게 (Chaikin)
function chaikin(pts, iter) {
  let p = pts;
  for (let n = 0; n < iter; n++) {
    const q = [];
    for (let i = 0; i < p.length; i++) {
      const a = p[i], b = p[(i + 1) % p.length];
      q.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    p = q;
  }
  return p;
}

// 짧은 고리 지우기: 지금 칸이 조금 전(LOOP_WINDOW 안)에 지난 칸과 붙으면 그 사이를 버림
export function eraseLoops(tiles) {
  const out = [];
  for (const k of tiles) {
    const x = k % NX, z = (k / NX) | 0;
    for (let p = Math.max(0, out.length - LOOP_WINDOW); p < out.length - 2; p++) {
      const q = out[p];
      if (Math.abs(q % NX - x) <= 1 && Math.abs(((q / NX) | 0) - z) <= 1) { out.length = p + 1; break; }
    }
    if (out[out.length - 1] !== k) out.push(k);
  }
  return out;
}

// 순환 선로 칸 순서 (역 자리 = anchors). 순수 데이터라 node --test 로 검사함
export function planRailTiles(m, anchors) {
  const tileOf = (x, z) => { const [tx, tz] = m.t(x, z); return m.inb(tx, tz) ? m.i(tx, tz) : -1; };
  const anchorTiles = new Set();
  for (const a of anchors) for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) { const k = tileOf(a.x + dx, a.z + dz); if (k >= 0) anchorTiles.add(k); }
  // 한강 건너는 칸 (2호선 철교 자리)
  const crossCols = new Set();
  for (const b of m.bridgeInfo) if (b.name in CROSS) { const off = CROSS[b.name]; crossCols.add(Math.floor((off < 0 ? b.x0 : b.x1) + HX) + off); }
  const used = new Uint8Array(NX * NZ);
  const cost = (k) => {
    const t = m.tile[k], x = k % NX;
    if (t === T.WATER || t === T.BRIDGE) {
      if (m.wk[k] === WK.HAN) return crossCols.has(x) && t === T.WATER ? 3 : Infinity;
      if (m.wk[k] === WK.STREAM) return t === T.BRIDGE ? Infinity : 6;
      return Infinity;
    }
    if (m.zone[k] === ZN.LANDMARK && !anchorTiles.has(k)) return Infinity;
    const reuse = used[k] && !anchorTiles.has(k) ? REUSE : 1;
    if (m.express?.[k] === EX.ROAD) return 12 * reuse; // 강변도로는 가로지르기만
    if (t === T.PATH || t === T.ROAD) return 1 * reuse;
    if (t === T.PLAZA) return 1.4 * reuse;
    if (t === T.SAND) return 2.2 * reuse;
    if (m.zone[k] === ZN.FOREST) return 8 * reuse;
    return 3.5 * reuse;
  };
  // 역 → 다음 역 길찾기 (순환) · 깐 구간 옆은 다음 구간이 피해 감
  let tiles = [];
  for (let i = 0; i < anchors.length; i++) {
    const a = anchors[i], b = anchors[(i + 1) % anchors.length];
    const seg = findPath(m, tileOf(a.x, a.z), tileOf(b.x, b.z), cost);
    if (!seg) { console.warn('선로 길을 못 찾음', a.name, '→', b.name); return null; }
    for (const k of seg) for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const x = k % NX + dx, z = ((k / NX) | 0) + dz;
      if (m.inb(x, z)) used[m.i(x, z)] = 1;
    }
    tiles = tiles.concat(i ? seg.slice(1) : seg);
  }
  tiles.pop(); // 처음 역과 겹침
  // 고리 지우기: 이어 붙인 자리(처음 역)도 지우려고 반 바퀴 돌려서 한 번 더
  tiles = eraseLoops(tiles);
  const h = tiles.length >> 1;
  return eraseLoops([...tiles.slice(h), ...tiles.slice(0, h)]);
}

// 칸 순서 → 부드러운 닫힌 선 (x, z)
export function railLine(tiles) {
  const raw = tiles.filter((_, i) => i % 2 === 0).map((k) => [(k % NX) + 0.5 - HX, ((k / NX) | 0) + 0.5 - HZ]);
  return chaikin(raw, 3);
}

// 닫힌 선이 스스로 엇갈리는 곳 (이웃 선분 제외)
export function selfCrossings(pts) {
  const n = pts.length, out = [];
  const side = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue;
    const a = pts[i], b = pts[(i + 1) % n], c = pts[j], d = pts[(j + 1) % n];
    if (side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b)) out.push(a);
  }
  return out;
}

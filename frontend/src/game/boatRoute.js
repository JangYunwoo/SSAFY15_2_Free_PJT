// ============================================================
//  ⛴ 수상택시 물길 안내 — 배에서 도착 선착장까지 물 위로 갈 수 있는 길을 찾아 반짝이는 꺾쇠로 그린다
//  canSail(x, z): 배가 다닐 수 있는 물인지 (world.boatNav) · 칸 단위 A* → 보이는 곳끼리 곧게 펴서 꺾임을 줄임
// ============================================================
import { NX, NZ, HX, HZ } from './mapConst.js';
import { routeProgress } from './navigation.js';

export const BOAT_ROUTE_Y = -0.22;   // 물 위에 살짝 뜬 높이 (배 바닥 -0.12 · 물결 아래로 안 잠기게)
const REROUTE_OFF = 6;                // 길에서 이만큼 벗어나면 다시 찾음
const REROUTE_EVERY = 1.5;            // 다시 찾기 최소 간격(초)
const SQRT2 = Math.SQRT2;

const tileOf = (x, z) => [Math.floor(x + HX), Math.floor(z + HZ)];
const center = (tx, tz) => ({ x: tx + 0.5 - HX, z: tz + 0.5 - HZ });
const inb = (tx, tz) => tx >= 0 && tz >= 0 && tx < NX && tz < NZ;

// 막힌 칸이면 둘레 r칸 안에서 가장 가까운 물 칸
function snapTile(open, x, z, maxR = 5) {
  const [tx, tz] = tileOf(x, z);
  if (inb(tx, tz) && open(tx, tz)) return tz * NX + tx;
  let best = -1, bestD = Infinity;
  for (let dz = -maxR; dz <= maxR; dz++) for (let dx = -maxR; dx <= maxR; dx++) {
    const nx = tx + dx, nz = tz + dz;
    if (!inb(nx, nz) || !open(nx, nz)) continue;
    const c = center(nx, nz), d = Math.hypot(c.x - x, c.z - z);
    if (d < bestD) { bestD = d; best = nz * NX + nx; }
  }
  return best;
}

// 두 점 사이가 다 물인지 (0.4칸마다 확인)
export function clearWater(canSail, a, b) {
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.4));
  for (let i = 1; i < n; i++) if (!canSail(a.x + (b.x - a.x) * i / n, a.z + (b.z - a.z) * i / n)) return false;
  return true;
}

// from → to 물길 [{x, z}, ...] (처음은 from · 끝은 to) · 못 찾으면 null
export function buildBoatRoute(canSail, from, to) {
  const cache = new Int8Array(NX * NZ); // 0 모름 · 1 물 · -1 막힘
  const open = (tx, tz) => {
    const k = tz * NX + tx;
    if (!cache[k]) { const c = center(tx, tz); cache[k] = canSail(c.x, c.z) ? 1 : -1; }
    return cache[k] === 1;
  };
  const s = snapTile(open, from.x, from.z), g = snapTile(open, to.x, to.z);
  if (s < 0 || g < 0) return null;
  const gx = g % NX, gz = Math.floor(g / NX);
  const h = (k) => { const dx = Math.abs(k % NX - gx), dz = Math.abs(Math.floor(k / NX) - gz); return Math.max(dx, dz) + (SQRT2 - 1) * Math.min(dx, dz); };
  const cost = new Float32Array(NX * NZ).fill(Infinity), prev = new Int32Array(NX * NZ).fill(-1), done = new Uint8Array(NX * NZ);
  // 이진 힙 (f, k)
  const heapK = [], heapF = [];
  const push = (k, f) => {
    let i = heapK.length; heapK.push(k); heapF.push(f);
    while (i > 0) { const p = (i - 1) >> 1; if (heapF[p] <= f) break; heapK[i] = heapK[p]; heapF[i] = heapF[p]; i = p; }
    heapK[i] = k; heapF[i] = f;
  };
  const pop = () => {
    const top = heapK[0], lastK = heapK.pop(), lastF = heapF.pop();
    if (heapK.length) {
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1; let m = i, mf = lastF;
        if (l < heapK.length && heapF[l] < mf) { m = l; mf = heapF[l]; }
        if (r < heapK.length && heapF[r] < mf) { m = r; mf = heapF[r]; }
        if (m === i) break;
        heapK[i] = heapK[m]; heapF[i] = heapF[m]; i = m;
      }
      heapK[i] = lastK; heapF[i] = lastF;
    }
    return top;
  };
  cost[s] = 0; push(s, h(s));
  let found = false;
  while (heapK.length) {
    const k = pop();
    if (done[k]) continue;
    done[k] = 1;
    if (k === g) { found = true; break; }
    const tx = k % NX, tz = Math.floor(k / NX);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dz) continue;
      const nx = tx + dx, nz = tz + dz;
      if (!inb(nx, nz) || !open(nx, nz)) continue;
      if (dx && dz && (!open(tx + dx, tz) || !open(tx, tz + dz))) continue; // 대각선은 모서리를 깎지 않음
      const nk = nz * NX + nx, c = cost[k] + (dx && dz ? SQRT2 : 1);
      if (c < cost[nk]) { cost[nk] = c; prev[nk] = k; push(nk, c + h(nk)); }
    }
  }
  if (!found) return null;
  const tiles = [];
  for (let k = g; k >= 0; k = prev[k]) { tiles.push(center(k % NX, Math.floor(k / NX))); if (k === s) break; }
  tiles.reverse();
  const raw = [{ x: from.x, z: from.z }, ...tiles.slice(1, -1), { x: to.x, z: to.z }];
  // 보이는 곳까지 곧게 (한 번에 최대 80칸 앞까지 봄)
  const out = [raw[0]];
  for (let i = 0; i < raw.length - 1;) {
    let j = Math.min(raw.length - 1, i + 80);
    while (j > i + 1 && !clearWater(canSail, raw[i], raw[j])) j--;
    out.push(raw[j]); i = j;
  }
  return out;
}

// 배 위 물길 안내: start 로 그리고, tick 에서 길을 벗어나면 다시 찾음 · stop 은 지움
export function createBoatRouteGuide({ route, draw, clear }) {
  let current = null; // { to, path, rerouteT }
  return {
    get path() { return current?.path || null; },
    start(from, to) {
      const path = route(from, to);
      current = { to, path, rerouteT: 0 };
      clear();
      if (path) draw(path);
      return path;
    },
    // pos: 배 위치 · 남은 길 정보 { remaining, next } (길이 없으면 null)
    tick(pos, dt) {
      if (!current) return null;
      current.rerouteT += dt;
      let progress = current.path && routeProgress(current.path, pos);
      if ((!progress || progress.offRoute > REROUTE_OFF) && current.rerouteT >= REROUTE_EVERY) {
        current.rerouteT = 0;
        const path = route(pos, current.to);
        if (path) { current.path = path; clear(); draw(path); progress = routeProgress(path, pos); }
      }
      return progress || null;
    },
    stop() { if (current) { current = null; clear(); } },
  };
}

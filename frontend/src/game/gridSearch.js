// 칸 격자 길찾기 (순수 데이터): 8방향 A* · 연결 성분. 선로(railPlan)와 도로(roadPlan)가 같은 규칙을 씀
import { NX, NZ } from './mapConst.js';

const N = NX * NZ;
export const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]; // E W S N SE NE SW NW
const tx = (k) => k % NX, tz = (k) => (k / NX) | 0;

// ---------- 칸 A* (8방향 E W S N SE NE SW NW, 대각선은 양옆 직교 칸이 다 될 때만) ----------
const S = { g: new Float64Array(N), from: new Int32Array(N), seen: new Uint32Array(N), shut: new Uint32Array(N), stamp: 0, hk: new Int32Array(4096), hf: new Float64Array(4096), n: 0 };
const before = (fa, ka, fb, kb) => fa < fb || (fa === fb && ka < kb); // 동률은 (비용, z, x) = 칸 번호 순
function hpush(k, f) {
  if (S.n === S.hk.length) { const k2 = new Int32Array(S.n * 2), f2 = new Float64Array(S.n * 2); k2.set(S.hk); f2.set(S.hf); S.hk = k2; S.hf = f2; }
  let i = S.n++;
  while (i > 0) { const p = (i - 1) >> 1; if (!before(f, k, S.hf[p], S.hk[p])) break; S.hk[i] = S.hk[p]; S.hf[i] = S.hf[p]; i = p; }
  S.hk[i] = k; S.hf[i] = f;
}
function hpop() {
  const top = S.hk[0], lk = S.hk[--S.n], lf = S.hf[S.n];
  let i = 0;
  for (;;) {
    const l = i * 2 + 1; if (l >= S.n) break;
    let c = l; if (l + 1 < S.n && before(S.hf[l + 1], S.hk[l + 1], S.hf[l], S.hk[l])) c = l + 1;
    if (!before(S.hf[c], S.hk[c], lf, lk)) break;
    S.hk[i] = S.hk[c]; S.hf[i] = S.hf[c]; i = c;
  }
  S.hk[i] = lk; S.hf[i] = lf;
  return top;
}
// valid(k): 칸에 설 수 있는지 · cost(k): 그 칸으로 들어가는 비용 · wet(k): 지천 물 칸 (대각선으로 못 건넘 → 다리가 양쪽 둑에 변으로 닿게)
export function gridPath(valid, cost, start, goal, { weight = 1, wet = null } = {}) {
  if (!valid(start) || !valid(goal)) return null;
  const st = ++S.stamp; S.n = 0;
  const gx = tx(goal), gz = tz(goal);
  const h = (k) => { const dx = Math.abs(tx(k) - gx), dz = Math.abs(tz(k) - gz); return (Math.max(dx, dz) + 0.4142 * Math.min(dx, dz)) * weight; };
  S.seen[start] = st; S.g[start] = 0; S.from[start] = -1; hpush(start, h(start));
  while (S.n) {
    const k = hpop();
    if (S.shut[k] === st) continue;
    S.shut[k] = st;
    if (k === goal) break;
    const x = tx(k), z = tz(k);
    for (const [dx, dz] of DIRS) {
      const nx = x + dx, nz = z + dz;
      if (nx < 0 || nz < 0 || nx >= NX || nz >= NZ) continue;
      const j = nz * NX + nx;
      if (S.shut[j] === st || !valid(j)) continue;
      if (dx && dz && (!valid(z * NX + nx) || !valid(nz * NX + x))) continue;
      if (dx && dz && wet && (wet(k) || wet(j) || wet(z * NX + nx) || wet(nz * NX + x))) continue;
      const ng = S.g[k] + cost(j) * (dx && dz ? Math.SQRT2 : 1);
      if (S.seen[j] === st && ng >= S.g[j]) continue;
      S.seen[j] = st; S.g[j] = ng; S.from[j] = k; hpush(j, ng + h(j));
    }
  }
  if (S.shut[goal] !== st) return null;
  const out = [];
  for (let k = goal; k !== -1; k = S.from[k]) out.push(k);
  return out.reverse();
}

// gridPath의 대각선은 양옆 직교 칸이 모두 열려야 한다.
// 따라서 연결 성분은 4방향과 같으며 대각선을 다시 검사할 필요가 없다.
export function labelRegions(valid) {
  const label = new Int32Array(N).fill(-1), size = [];
  const q = new Int32Array(N);
  for (let s = 0; s < N; s++) {
    if (label[s] >= 0 || !valid(s)) continue;
    const id = size.length; let qn = 0, h = 0;
    // 같은 행의 연속 구간을 한 번에 확정하고 큐에서는 위·아래만 검사한다.
    const fillRow = (seed) => {
      const start = seed - seed % NX, end = start + NX;
      let left = seed, right = seed;
      while (left > start && label[left - 1] < 0 && valid(left - 1)) left--;
      while (right + 1 < end && label[right + 1] < 0 && valid(right + 1)) right++;
      for (let k = left; k <= right; k++) { label[k] = id; q[qn++] = k; }
    };
    fillRow(s);
    while (h < qn) {
      const k = q[h++];
      if (k >= NX && label[k - NX] < 0 && valid(k - NX)) fillRow(k - NX);
      if (k + NX < N && label[k + NX] < 0 && valid(k + NX)) fillRow(k + NX);
    }
    size.push(qn);
  }
  return { label, size };
}

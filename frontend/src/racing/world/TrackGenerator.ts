import type { TierId } from '../tiers';
import type { TrackLayout } from './TrackLayout';

/**
 * 레이싱 리그 랜덤 맵 (설계 5-2장): 시드 하나 → 같은 맵.
 *
 * `generateTrack(seed, tier)` 는 순수 함수다 — Math.random 없이 시드 PRNG 만 쓴다.
 * 1. 각도를 12~20칸으로 나눠 칸마다 반지름을 흔든 제어점, 헤어핀(안으로 깊게) · 시케인(두 점) · 긴 직선(점 빼기)을 확률로
 * 2. 닫힌 centripetal Catmull-Rom → 티어 길이(`TRACK_RULES.km`)에 맞게 늘이고 5 m 간격으로 다시 샘플
 * 3. 검사: 최소 코너 반경, 서로 다른 구간 간격(배리어 × 2 + 여유 — 꼬임도 여기서 걸림), 가장 긴 직선 · 코너 수 범위
 * 4. 실패하면 seed + 1, + 2 … 로 (최대 50번, 결정적)
 * 출발선은 가장 긴 직선 가운데. 좌표는 0.01 m 로 반올림한다(엔진마다 sin · cos 끝자리가 달라도 같은 맵).
 *
 * 이 코드를 바꾸면 같은 시드가 다른 맵이 된다 → `GENERATOR_VERSION` 을 올리고 시드 풀을 다시 굽는다(`npm run racing:pool`).
 */
export const GENERATOR_VERSION = 1;
/** 한 시드에서 다시 뽑는 최대 횟수. */
export const MAX_ATTEMPTS = 50;

export interface TrackRules {
  /** 랩 길이 범위 (km). */
  km: [number, number];
  roadWidth: number;
  runoff: number;
  /** 중심선 최소 반경 (m). */
  minRadius: number;
  /** 가장 긴 직선 범위 (m, 반경 `straightRadius` 넘는 구간). */
  straight: [number, number];
  straightRadius: number;
  /** 코너 수 범위 (반경 `cornerRadius` 아래인 구간 하나 = 코너 하나). */
  corners: [number, number];
  cornerRadius: number;
  /** 시드로 고르는 경치 테마 (world/themes.ts). */
  themes: string[];
}

export const TRACK_RULES: Record<TierId, TrackRules> = {
  silver: { km: [0.8, 1.5], roadWidth: 12, runoff: 6, minRadius: 11, straight: [70, 450], straightRadius: 150, corners: [4, 14], cornerRadius: 60, themes: ['default', 'parkland', 'england'] },
  gold: { km: [1.5, 2.5], roadWidth: 14, runoff: 7, minRadius: 14, straight: [120, 800], straightRadius: 220, corners: [5, 16], cornerRadius: 80, themes: ['parkland', 'mediterranean', 'delta', 'default'] },
  platinum: { km: [2.5, 4], roadWidth: 16, runoff: 8, minRadius: 17, straight: [200, 1200], straightRadius: 300, corners: [6, 18], cornerRadius: 100, themes: ['alpine', 'japan', 'ardennes', 'desert'] },
  diamond: { km: [3.5, 5.5], roadWidth: 18, runoff: 8, minRadius: 19, straight: [300, 1700], straightRadius: 350, corners: [7, 20], cornerRadius: 120, themes: ['lombardy', 'desertDusk', 'tropical', 'riviera', 'highland'] },
};

const TIER_NAMES: Record<TierId, string> = { silver: 'Z카트', gold: '투어링', platinum: 'GT3', diamond: 'F1' };
/** 검사용 샘플 간격 (m). */
const STEP = 5;
const SMOOTH_PASSES = 10;

export interface GeneratedTrack {
  layout: TrackLayout;
  /** 실제로 맵을 만든 시드 (= 요청 시드 + 다시 뽑은 횟수). */
  seed: number;
  attempts: number;
  /** 랩 길이 (m), 코너 수, 가장 긴 직선 (m). */
  length: number;
  corners: number;
  straight: number;
}

export type Check = { ok: true; corners: number; straight: number } | { ok: false; reason: string };

/** 랜덤 맵 id: `random-<tier>-<seed>`. */
export function randomTrackId(tier: TierId, seed: number): string {
  return `random-${tier}-${seed}`;
}

export function parseRandomTrackId(id: string): { tier: TierId; seed: number } | null {
  const m = /^random-(silver|gold|platinum|diamond)-(\d{1,9})$/.exec(id);
  return m ? { tier: m[1] as TierId, seed: Number(m[2]) } : null;
}

/** 시드 → 맵 (검사를 통과할 때까지 seed + n, 최대 50번). 50번 모두 실패하면 throw. */
export function generateTrack(seed: number, tier: TierId): GeneratedTrack {
  for (let n = 0; n < MAX_ATTEMPTS; n++) {
    const r = tryGenerate(seed + n, tier);
    if (r.check.ok) {
      const rules = TRACK_RULES[tier];
      const theme = rules.themes[Math.floor(mulberry32(hash(seed + n, 7))() * rules.themes.length)];
      const layout: TrackLayout = {
        id: randomTrackId(tier, seed),
        name: `랜덤 서킷 #${seed}`,
        points: r.points,
        roadWidth: rules.roadWidth,
        runoff: rules.runoff,
        sampleSpacing: 2.5,
        theme,
        attribution: `${TIER_NAMES[tier]} 랜덤 맵 · 시드 ${seed}`,
      };
      return { layout, seed: seed + n, attempts: n + 1, length: r.length, corners: r.check.corners, straight: r.check.straight };
    }
  }
  throw new Error(`generateTrack: seed ${seed} (${tier}) — ${MAX_ATTEMPTS} attempts failed`);
}

/** 한 번 뽑고 검사 (다시 뽑기 없음). 통과율 측정 · 시드 풀 굽기용. */
export function tryGenerate(seed: number, tier: TierId): { points: [number, number][]; length: number; check: Check } {
  const rules = TRACK_RULES[tier];
  const rand = mulberry32(hash(seed, 1));
  const unit = controlPoints(rand);
  const unitLen = polylineLength(spline(unit, 24));
  const target = (rules.km[0] + rand() * (rules.km[1] - rules.km[0])) * 1000;
  const k = target / unitLen;
  let pts = relaxCorners(smooth(resample(spline(unit.map(([x, z]) => [x * k, z * k]), 24), STEP), SMOOTH_PASSES), rules.minRadius);
  const check = checkTrack(pts, rules);
  if (!check.ok) return { points: [], length: 0, check };
  // 출발선 = 가장 긴 직선 가운데, 방향 · 회전도 시드로.
  if (rand() < 0.5) pts = [pts[0], ...pts.slice(1).reverse()];
  pts = rotateStart(pts, straightMiddle(pts, rules.straightRadius));
  const yaw = rand() * Math.PI * 2;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const [ox, oz] = pts[0];
  const points = pts.map(([x, z]) => [round2((x - ox) * c - (z - oz) * s), round2((x - ox) * s + (z - oz) * c)] as [number, number]);
  return { points, length: polylineLength(points), check };
}

// ---------------------------------------------------------------------------

function controlPoints(rand: () => number): [number, number][] {
  const n = 12 + Math.floor(rand() * 9);
  const sx = 0.75 + rand() * 0.5;
  const sz = (1 / sx) * (0.9 + rand() * 0.2);
  const out: [number, number][] = [];
  const push = (a: number, r: number) => out.push([Math.cos(a) * r * sx, Math.sin(a) * r * sz]);
  const cell = (Math.PI * 2) / n;
  for (let i = 0; i < n; i++) {
    const a = (i + (rand() - 0.5) * 0.5) * cell;
    let r = 1 + (rand() - 0.5) * 0.6;
    const roll = rand();
    if (roll < 0.14) r *= 0.5; // 헤어핀: 안으로 깊게
    else if (roll < 0.26) {
      // 시케인: 바깥 · 안 두 점
      push(a - cell * 0.18, r * 1.07);
      push(a + cell * 0.18, r * 0.93);
      continue;
    } else if (roll < 0.4 && out.length > 0) continue; // 긴 직선: 점을 빼서 이웃을 곧게 잇는다
    push(a, r);
  }
  return out;
}

/** 닫힌 centripetal Catmull-Rom, 구간마다 `div` 점. */
function spline(p: [number, number][], div: number): [number, number][] {
  const n = p.length;
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const p0 = p[(i - 1 + n) % n], p1 = p[i], p2 = p[(i + 1) % n], p3 = p[(i + 2) % n];
    const t0 = 0;
    const t1 = t0 + Math.sqrt(Math.max(dist(p0, p1), 1e-6));
    const t2 = t1 + Math.sqrt(Math.max(dist(p1, p2), 1e-6));
    const t3 = t2 + Math.sqrt(Math.max(dist(p2, p3), 1e-6));
    for (let j = 0; j < div; j++) {
      const t = t1 + ((t2 - t1) * j) / div;
      const a1 = lerp2(p0, p1, (t - t0) / (t1 - t0));
      const a2 = lerp2(p1, p2, (t - t1) / (t2 - t1));
      const a3 = lerp2(p2, p3, (t - t2) / (t3 - t2));
      const b1 = lerp2(a1, a2, (t - t0) / (t2 - t0));
      const b2 = lerp2(a2, a3, (t - t1) / (t3 - t1));
      out.push(lerp2(b1, b2, (t - t1) / (t2 - t1)));
    }
  }
  return out;
}

/** 닫힌 선을 `step` m 간격으로. */
function resample(p: [number, number][], step: number): [number, number][] {
  const total = polylineLength(p);
  const count = Math.max(16, Math.round(total / step));
  const d = total / count;
  const out: [number, number][] = [p[0]];
  let need = d;
  for (let i = 0; i < p.length && out.length < count; i++) {
    const a = p[i], b = p[(i + 1) % p.length];
    const seg = dist(a, b);
    let used = 0;
    while (seg - used >= need && out.length < count) {
      used += need;
      out.push(lerp2(a, b, used / seg));
      need = d;
    }
    need -= seg - used;
  }
  return out;
}

/** 이웃 평균 (1/4 · 1/2 · 1/4) 을 `passes` 번: 헤어핀 · 시케인 꼭짓점이 둥글어진다. */
function smooth(p: [number, number][], passes: number): [number, number][] {
  const n = p.length;
  let cur = p;
  for (let k = 0; k < passes; k++) {
    const next: [number, number][] = new Array(n);
    for (let i = 0; i < n; i++) {
      const a = cur[(i - 1 + n) % n], b = cur[i], c = cur[(i + 1) % n];
      next[i] = [(a[0] + 2 * b[0] + c[0]) / 4, (a[1] + 2 * b[1] + c[1]) / 4];
    }
    cur = next;
  }
  return resample(cur, STEP);
}

/** 최소 반경보다 급한 곳만 주변을 반복해서 평균 (최대 300번): 코너 모양은 두고 너무 급한 꼭짓점만 편다. */
function relaxCorners(p: [number, number][], minRadius: number): [number, number][] {
  const limit = 1 / (minRadius * 1.08);
  let cur = p;
  for (let it = 0; it < 300; it++) {
    const n = cur.length;
    const curv = curvatures(cur);
    const mark = new Uint8Array(n);
    let any = false;
    for (let i = 0; i < n; i++) {
      if (Math.abs(curv[i]) <= limit) continue;
      any = true;
      for (let j = -4; j <= 4; j++) mark[(i + j + n) % n] = 1;
    }
    if (!any) break;
    const next = cur.slice();
    for (let i = 0; i < n; i++) {
      if (!mark[i]) continue;
      const a = cur[(i - 1 + n) % n], b = cur[i], c = cur[(i + 1) % n];
      next[i] = [(a[0] + 2 * b[0] + c[0]) / 4, (a[1] + 2 * b[1] + c[1]) / 4];
    }
    cur = it % 10 === 9 ? resample(next, STEP) : next;
  }
  return resample(cur, STEP);
}

/** 샘플마다 부호 있는 곡률 (1/m, 앞뒤 2샘플 = 약 10 m 로 외접원). */
function curvatures(p: [number, number][]): Float64Array {
  const n = p.length;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = p[(i - 2 + n) % n], b = p[i], c = p[(i + 2) % n];
    const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    out[i] = (2 * cross) / Math.max(dist(a, b) * dist(b, c) * dist(c, a), 1e-9);
  }
  return out;
}

/** heights: 점마다 노면 높이 — 높이가 3 m 넘게 다른 두 점(다리 위 · 아래)은 간격 검사에서 뺀다. */
export function checkTrack(p: [number, number][], rules: TrackRules, heights?: readonly number[]): Check {
  const n = p.length;
  const curv = curvatures(p);
  let maxK = 0;
  for (const k of curv) maxK = Math.max(maxK, Math.abs(k));
  if (maxK > 1 / rules.minRadius) return { ok: false, reason: `radius ${(1 / maxK).toFixed(1)}m` };

  // 서로 다른 구간 간격: 길 따라 3 × gap 넘게 떨어진 두 점은 gap 보다 가까우면 안 됨 (교차 · 겹침 포함).
  const gap = (rules.roadWidth / 2 + rules.runoff) * 2 + 4;
  const skip = Math.ceil((gap * 3) / STEP);
  const cells = new Map<string, number[]>();
  const key = (x: number, z: number) => `${Math.floor(x / gap)},${Math.floor(z / gap)}`;
  p.forEach(([x, z], i) => {
    const k = key(x, z);
    const list = cells.get(k);
    if (list) list.push(i);
    else cells.set(k, [i]);
  });
  for (let i = 0; i < n; i++) {
    const cx = Math.floor(p[i][0] / gap), cz = Math.floor(p[i][1] / gap);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        for (const j of cells.get(`${cx + dx},${cz + dz}`) ?? []) {
          if (j <= i) continue;
          const along = Math.min(j - i, n - (j - i));
          if (heights && Math.abs(heights[i] - heights[j]) > 3) continue;
          if (along > skip && dist(p[i], p[j]) < gap) return { ok: false, reason: 'gap' };
        }
      }
    }
  }

  const straight = longestRun(curv, (k) => Math.abs(k) < 1 / rules.straightRadius) * STEP;
  if (straight < rules.straight[0] || straight > rules.straight[1]) return { ok: false, reason: `straight ${straight}m` };
  const corners = countRuns(curv, (k) => Math.abs(k) > 1 / rules.cornerRadius);
  if (corners < rules.corners[0] || corners > rules.corners[1]) return { ok: false, reason: `corners ${corners}` };
  return { ok: true, corners, straight };
}

function longestRun(v: Float64Array, test: (x: number) => boolean): number {
  const n = v.length;
  let best = 0, run = 0;
  for (let i = 0; i < n * 2; i++) {
    run = test(v[i % n]) ? run + 1 : 0;
    best = Math.max(best, Math.min(run, n));
  }
  return best;
}

/** 닫힌 배열에서 `test` 가 참인 덩어리 수 (2샘플 = 10 m 안의 끊김은 한 덩어리). */
function countRuns(v: Float64Array, test: (x: number) => boolean): number {
  const n = v.length;
  const on = Array.from(v, test);
  for (let i = 0; i < n; i++) if (!on[i] && on[(i - 1 + n) % n] && (on[(i + 1) % n] || on[(i + 2) % n])) on[i] = true;
  let count = 0;
  for (let i = 0; i < n; i++) if (on[i] && !on[(i - 1 + n) % n]) count++;
  return count === 0 && on[0] ? 1 : count;
}

function straightMiddle(p: [number, number][], straightRadius: number): number {
  const curv = curvatures(p);
  const n = p.length;
  let best = 0, bestEnd = 0, run = 0;
  for (let i = 0; i < n * 2; i++) {
    run = Math.abs(curv[i % n]) < 1 / straightRadius ? run + 1 : 0;
    if (run > best && run <= n) { best = run; bestEnd = i; }
  }
  // 그리드가 출발선 뒤에 서므로 가운데보다 조금 앞쪽.
  return (bestEnd - Math.floor(best * 0.4) + n) % n;
}

function rotateStart(p: [number, number][], i: number): [number, number][] {
  return [...p.slice(i), ...p.slice(0, i)];
}

function polylineLength(p: [number, number][]): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) s += dist(p[i], p[(i + 1) % p.length]);
  return s;
}

const dist = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const lerp2 = (a: [number, number], b: [number, number], t: number): [number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const round2 = (x: number) => Math.round(x * 100) / 100 + 0;

/** 32비트 정수 섞기 (시드 + 용도 → PRNG 시작값). */
export function hash(seed: number, salt: number): number {
  let h = (Math.imul(seed | 0, 0x9e3779b1) ^ Math.imul(salt + 1, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 문자열 → 32비트 (FNV-1a). 오늘의 서킷 날짜 시드용. */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h >>> 0;
}

/** 한국 날짜 `YYYY-MM-DD` (오늘의 서킷은 한국 자정에 바뀐다). */
export function kstDate(now = Date.now()): string {
  return new Date(now + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

/** 오늘의 서킷: 날짜 · 티어로 시드 풀의 몇 번째 시드인지 (랭킹 · 서버 검증을 위해 풀 안에서만). */
export function dailyPoolIndex(date: string, tier: TierId, count: number): number {
  return hashString(`daily:${date}:${tier}`) % count;
}

/** 오늘의 서킷 id: `daily-<tier>-<YYYY-MM-DD>`. */
export function dailyTrackId(tier: TierId, date = kstDate()): string {
  return `daily-${tier}-${date}`;
}

export function parseDailyTrackId(id: string): { tier: TierId; date: string } | null {
  const m = /^daily-(silver|gold|platinum|diamond)-(\d{4}-\d{2}-\d{2})$/.exec(id);
  return m ? { tier: m[1] as TierId, date: m[2] } : null;
}

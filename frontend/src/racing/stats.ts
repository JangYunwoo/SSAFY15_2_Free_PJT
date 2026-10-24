import data from '../../../shared/racing-stats.json' with { type: 'json' };
import type { TierId } from './tiers';

/**
 * 레이싱 리그 스탯 200 (shared/racing-stats.json, 설계 4-2장).
 * 스탯 → 물리 배율(`statMods`) → `buildPhysics(spec, mods)`. 추천 분배는 그린 차 옆모습에서(`recommendStats`).
 */
export type StatId = 'topSpeed' | 'acceleration' | 'cornering' | 'braking' | 'control';
export type Stats = Record<StatId, number>;
/** 물리 배율 (1 = 기본 40). */
export type StatMods = Stats;

interface StatDef { id: StatId; name: string; weight: number; physics: string }
type ShapeKey = 'lengthToHeight' | 'fill' | 'rearBias';
interface Rule { when: { shape: ShapeKey; atLeast?: number; atMost?: number }; delta: Partial<Stats>; why: string }

export const STAT_RULES = data as { total: number; min: number; max: number; base: number; slope: number; stats: StatDef[]; tierWeights: Partial<Record<TierId, Partial<Stats>>>; recommend: Rule[] };
export const STAT_DEFS = STAT_RULES.stats;
export const STAT_IDS = STAT_DEFS.map((s) => s.id);
const { total: TOTAL, min: MIN, max: MAX, base: BASE, slope: SLOPE } = STAT_RULES;

export const balancedStats = (): Stats => Object.fromEntries(STAT_IDS.map((id) => [id, BASE])) as Stats;

export function isValidStats(s: Partial<Stats> | null | undefined): s is Stats {
  if (!s) return false;
  let sum = 0;
  for (const id of STAT_IDS) {
    const v = s[id];
    if (!Number.isInteger(v) || v! < MIN || v! > MAX) return false;
    sum += v!;
  }
  return sum === TOTAL;
}

/** 스탯 → 물리 배율: 1 + (s − 40) × 0.004 × 스탯 세기 (티어마다 다르면 `tierWeights`). */
export function statMods(s: Stats, tier?: TierId): StatMods {
  const w = (tier && STAT_RULES.tierWeights?.[tier]) || {};
  return Object.fromEntries(STAT_DEFS.map((d) => [d.id, 1 + (s[d.id] - BASE) * SLOPE * (w[d.id] ?? d.weight)])) as StatMods;
}

/** 아무 숫자 → 정수 · 범위 안 · 합계 200 (남거나 모자란 만큼을 움직일 수 있는 스탯에 1씩). */
export function normalizeStats(raw: Partial<Stats>): Stats {
  const s = Object.fromEntries(STAT_IDS.map((id) => [id, Math.min(MAX, Math.max(MIN, Math.round(raw[id] ?? BASE)))])) as Stats;
  let diff = TOTAL - STAT_IDS.reduce((a, id) => a + s[id], 0);
  for (let guard = 0; diff !== 0 && guard < 1000; guard++) {
    // 모자라면 가장 낮은 스탯을 올리고, 남으면 가장 높은 스탯을 내림 (같으면 앞 순서).
    const order = [...STAT_IDS].sort((a, b) => (diff > 0 ? s[a] - s[b] : s[b] - s[a]));
    const id = order.find((k) => (diff > 0 ? s[k] < MAX : s[k] > MIN));
    if (!id) break;
    s[id] += Math.sign(diff);
    diff -= Math.sign(diff);
  }
  return s;
}

/** 한 스탯을 delta 만큼: 다른 스탯에서 가져오거나(가장 높은 것부터) 돌려줌(가장 낮은 것부터). 합계는 늘 200. */
export function adjustStat(s: Stats, id: StatId, delta: number): Stats {
  const out = { ...s };
  const step = Math.sign(delta);
  for (let n = 0; n < Math.abs(delta); n++) {
    const next = out[id] + step;
    if (next < MIN || next > MAX) break;
    const others = STAT_IDS.filter((k) => k !== id && (step > 0 ? out[k] > MIN : out[k] < MAX))
      .sort((a, b) => (step > 0 ? out[b] - out[a] : out[a] - out[b]));
    if (!others.length) break;
    out[id] = next;
    out[others[0]] -= step;
  }
  return out;
}

/** 그린 차 옆모습 수치 (저장 문서 mesh v1 의 aspect · parts 에서). */
export interface DrawnShape {
  lengthToHeight: number;
  fill: number;
  rearBias: number;
}

/** mesh 문서 { aspect, parts: [{ polygon: [[u, v]…] }] } → 옆모습 수치. u 는 0(앞)..1(뒤) 로 본다.
 *  앞모습 그림(2판, view 'front')은 옆모습을 모르므로 null (= 균형 분배) */
export function shapeOfMesh(mesh: { aspect?: number; view?: string; parts?: { polygon: [number, number][] }[]; side?: { aspect?: number; parts?: { polygon: [number, number][] }[] } } | null | undefined): DrawnShape | null {
  if (mesh?.view === 'front') return null;
  if (mesh?.view === 'both') return mesh.side ? shapeOfMesh(mesh.side) : null;   // 앞+옆: 옆 그림이 옆모습
  const parts = mesh?.parts?.filter((p) => p.polygon?.length >= 3);
  if (!parts?.length || !(mesh!.aspect! > 0)) return null;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, area = 0, cx = 0;
  for (const { polygon } of parts) {
    for (const [u, v] of polygon) { x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v); y1 = Math.max(y1, v); }
    for (let i = 0; i < polygon.length; i++) {
      const [ax, ay] = polygon[i], [bx, by] = polygon[(i + 1) % polygon.length];
      const cross = ax * by - bx * ay;
      area += cross / 2;
      cx += ((ax + bx) * cross) / 6;
    }
  }
  const w = x1 - x0, h = y1 - y0;
  if (!(w > 0 && h > 0) || area === 0) return null;
  // aspect = 그림 바운딩 상자의 가로 ÷ 세로 (u, v 는 각각 0..1 로 줄인 좌표).
  const ratio = (mesh!.aspect! * w) / h;
  const centroid = cx / area;
  return { lengthToHeight: round2(ratio), fill: round2(Math.min(1, Math.abs(area) / (w * h))), rearBias: round2((centroid - x0) / w - 0.5) };
}

/** 추천 분배 + 어떤 규칙이 맞았는지 (차고 화면 설명). 모양을 모르면 균형. */
export function recommendStats(shape: DrawnShape | null): { stats: Stats; why: string[] } {
  if (!shape) return { stats: balancedStats(), why: [] };
  const raw: Partial<Stats> = balancedStats();
  const why: string[] = [];
  for (const r of STAT_RULES.recommend) {
    const v = shape[r.when.shape];
    if ((r.when.atLeast !== undefined && v < r.when.atLeast) || (r.when.atMost !== undefined && v > r.when.atMost)) continue;
    for (const [id, d] of Object.entries(r.delta) as [StatId, number][]) raw[id] = (raw[id] ?? BASE) + d;
    why.push(r.why);
  }
  return { stats: normalizeStats(raw), why };
}

const round2 = (x: number) => Math.round(x * 100) / 100;

// --- 저장 (이 브라우저 + 회원은 서버 racing_car_builds, 레이싱 센터가 맞춤) ----------------

/** 티어 × 차 하나의 분배. carKey: 그린 차면 `drawn:<id>`, 아니면 `default`. */
export interface CarBuild {
  tier: TierId;
  carKey: string;
  stats: Stats;
  source: 'recommend' | 'manual';
  updatedAt: string;
}

/**
 * 분배는 브라우저에 저장하지 않는다: 회원은 서버(GET · PUT /racing/builds)가 원본이고 여기는 이번 접속 동안의 사본,
 * 손님은 페이지를 닫으면 사라진다.
 */
const builds = new Map<string, CarBuild>();

export function loadBuild(tier: TierId, carKey: string): CarBuild | null {
  const b = builds.get(`${tier}:${carKey}`);
  return b && isValidStats(b.stats) ? b : null;
}

/** 회원: 서버에 저장한 분배를 받아 둠 (다른 기기에서 바꾼 것 포함). */
export function mergeBuilds(items: CarBuild[]): void {
  for (const b of items) if (isValidStats(b.stats)) saveBuild(b);
}

export function saveBuild(build: CarBuild): void {
  builds.set(`${build.tier}:${build.carKey}`, build);
}

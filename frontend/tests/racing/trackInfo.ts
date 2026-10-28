// 레이싱 경험 5단계 맵 카드 정보 (scripts/racing-trackinfo.mjs 가 번들해서 실행):
//   shared/racing-tracks/trackinfo.json — 맵마다 길이 · 코너 수 · 가장 긴 직선 · 고속 비율 · 최소 반경 · 난이도 · 성향 · 추월 난이도 ·
//   클래스별 예상 랩(refs.json refLap) · 미니맵 윤곽 64점(0~1). 맵 카드가 무거운 서킷 데이터를 불러오지 않게 미리 계산.
//   CHECK=1: 다시 계산해 저장된 표와 같은지.
import { readFileSync, writeFileSync } from 'node:fs';
import type { TrackLayout } from 'racing/world/TrackLayout';
import { layoutForId, readMaps } from './trackFiles';

declare const TRACKS_DIR: string;

/** 길이 기준으로 고르게 다시 찍기 (닫힌 고리). */
function resample(points: [number, number][], step: number): [number, number][] {
  const out: [number, number][] = [];
  const n = points.length;
  let carry = 0;
  for (let i = 0; i < n; i++) {
    const [ax, az] = points[i], [bx, bz] = points[(i + 1) % n];
    const len = Math.hypot(bx - ax, bz - az);
    let t = carry;
    while (t < len) { out.push([ax + ((bx - ax) * t) / len, az + ((bz - az) * t) / len]); t += step; }
    carry = t - len;
  }
  return out;
}

export interface TrackInfo {
  km: number;
  corners: number;
  longestStraightM: number;
  highSpeedShare: number;
  minRadiusM: number;
  /** 1 쉬움 … 5 어려움 (코너 밀도 · 급코너). */
  difficulty: number;
  /** high · low · balanced */
  character: 'high' | 'low' | 'balanced';
  /** easy · normal · hard */
  overtaking: 'easy' | 'normal' | 'hard';
  roadWidth: number;
  refLap: Record<string, number>;
  outline: [number, number][];
}

export function trackInfo(layout: TrackLayout): Omit<TrackInfo, 'refLap'> {
  const STEP = 5;
  const p = resample(layout.points as [number, number][], STEP);
  const n = p.length;
  const W = 4; // ±20 m 창으로 방향 변화 → 곡률
  const radius = p.map((_, i) => {
    const a = p[(i - W + n) % n], b = p[i], c = p[(i + W) % n];
    const h1 = Math.atan2(b[1] - a[1], b[0] - a[0]), h2 = Math.atan2(c[1] - b[1], c[0] - b[0]);
    const d = Math.abs(Math.atan2(Math.sin(h2 - h1), Math.cos(h2 - h1)));
    return d < 1e-4 ? 1e5 : (W * STEP) / d;
  });
  // 코너: 반경 < 120 m 가 이어진 구간 (25 m 안으로 끊긴 건 하나로), 그 안 방향 변화 ≥ 20°
  let corners = 0, inCorner = false, gap = 0, turn = 0;
  const heading = (i: number) => Math.atan2(p[(i + 1) % n][1] - p[i][1], p[(i + 1) % n][0] - p[i][0]);
  // 시작점을 직선(반경 큼) 위로 돌려 코너 하나를 둘로 세지 않게
  const start = radius.reduce((best, r, i) => (r > radius[best] ? i : best), 0);
  for (let k = 0; k <= n; k++) {
    const i = (start + k) % n;
    const tight = radius[i] < 120;
    if (tight) {
      if (!inCorner) { inCorner = true; turn = 0; }
      gap = 0;
      const dh = heading(i) - heading((i - 1 + n) % n);
      turn += Math.abs(Math.atan2(Math.sin(dh), Math.cos(dh)));
    } else if (inCorner && (gap += STEP) > 25) {
      inCorner = false;
      if (turn >= (20 * Math.PI) / 180) corners++;
    }
  }
  let longest = 0, run = 0;
  for (let k = 0; k < n * 2; k++) { if (radius[k % n] > 400) { run += STEP; longest = Math.max(longest, run); } else run = 0; }
  longest = Math.min(longest, n * STEP);
  const high = radius.filter((r) => r > 250).length / n;
  const minR = Math.round(Math.min(...radius));
  const km = Math.round(((n * STEP) / 1000) * 100) / 100;
  const density = corners / Math.max(km, 0.5);
  const difficulty = Math.max(1, Math.min(5, Math.round(1 + (density - 2) * 0.7 + (minR < 25 ? 1 : 0))));
  const character = high > 0.6 ? 'high' : high < 0.4 ? 'low' : 'balanced';
  const width = layout.roadWidth ?? 12;
  let over: TrackInfo['overtaking'] = longest >= 800 ? 'easy' : longest >= 450 ? 'normal' : 'hard';
  if (width < 10 && over !== 'hard') over = over === 'easy' ? 'normal' : 'hard';
  // 미니맵: 64점, 긴 변 기준 0~1
  const m = resample(layout.points as [number, number][], (n * STEP) / 64).slice(0, 64);
  const xs = m.map((q) => q[0]), zs = m.map((q) => q[1]);
  const minX = Math.min(...xs), minZ = Math.min(...zs), span = Math.max(Math.max(...xs) - minX, Math.max(...zs) - minZ, 1);
  const outline = m.map(([x, z]) => [Math.round(((x - minX) / span) * 1000) / 1000, Math.round(((z - minZ) / span) * 1000) / 1000] as [number, number]);
  // 코스에 정해 둔 카드 값 (실제 서킷 모양 카트 코스): 축척 코너 수 · 난이도
  if (layout.card?.corners !== undefined) corners = layout.card.corners;
  const shownDifficulty = layout.card?.difficulty ?? difficulty;
  return { km, corners, longestStraightM: Math.round(longest), highSpeedShare: Math.round(high * 100) / 100, minRadiusM: minR, difficulty: shownDifficulty, character, overtaking: over, roadWidth: width, outline };
}

const maps = readMaps();
const refs = JSON.parse(readFileSync(`${TRACKS_DIR}/refs.json`, 'utf8')) as { tiers: Record<string, Record<string, { refLap: number }>> };
const ids = [...new Set(Object.values(maps.tiers).flat())];
const out: Record<string, TrackInfo> = {};
for (const id of ids) {
  const info = trackInfo(layoutForId(id));
  const refLap: Record<string, number> = {};
  for (const [tier, list] of Object.entries(maps.tiers)) if (list.includes(id) && refs.tiers[tier]?.[id]) refLap[tier] = refs.tiers[tier][id].refLap;
  out[id] = { ...info, refLap };
}
const json = `${JSON.stringify({ _doc: '맵 카드 정보 (scripts/racing-trackinfo.mjs · tests/racing/trackInfo.ts): 길이 · 코너 수 · 가장 긴 직선 · 고속 비율 · 최소 반경 · 난이도 1~5 · 성향 · 추월 난이도 · 클래스별 예상 랩(refs.json) · 미니맵 64점', tracks: out })}\n`;
const file = `${TRACKS_DIR}/trackinfo.json`;
if (process.env.CHECK) {
  const same = readFileSync(file, 'utf8') === json;
  console.log(same ? 'trackinfo.json 같음' : 'trackinfo.json 다름 — 다시 만드세요');
  process.exit(same ? 0 : 1);
}
writeFileSync(file, json);
for (const [id, t] of Object.entries(out)) console.log(id, t.km, 'km', t.corners, '코너', t.longestStraightM, 'm 직선', t.character, t.overtaking, '난이도', t.difficulty);

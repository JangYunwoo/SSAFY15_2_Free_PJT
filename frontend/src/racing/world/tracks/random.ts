import type { TierId } from '../../tiers';
import { dailyPoolIndex, generateTrack, parseDailyTrackId, parseRandomTrackId } from '../TrackGenerator';
import type { TrackLayout } from '../TrackLayout';

/** 시드 풀 (shared/racing-seed-pool, `npm run racing:pool` 로 굽기) — 티어마다 따로 받는다. */
export interface SeedPool {
  tier: TierId;
  generator: number;
  count: number;
  seeds: { seed: number; km: number; corners: number; refLap: number }[];
  checksum: number;
}

const pools = import.meta.glob<SeedPool>('../../../../../shared/racing-seed-pool/*.json', { import: 'default' });

export async function loadSeedPool(tier: TierId): Promise<SeedPool> {
  const loader = Object.entries(pools).find(([path]) => path.endsWith(`/${tier}.json`))?.[1];
  if (!loader) throw new Error(`Missing seed pool: ${tier}`);
  return loader();
}

/** 오늘의 서킷 시드 (풀에서 날짜로 고름). */
export async function dailySeed(tier: TierId, date: string): Promise<number> {
  const pool = await loadSeedPool(tier);
  return pool.seeds[dailyPoolIndex(date, tier, pool.count)].seed;
}

/** `random-<tier>-<seed>` · `daily-<tier>-<date>` 이면 그 맵, 아니면 null. */
export async function loadGeneratedLayout(id: string): Promise<TrackLayout | null> {
  const random = parseRandomTrackId(id);
  if (random) return generateTrack(random.seed, random.tier).layout;
  const daily = parseDailyTrackId(id);
  if (!daily) return null;
  const layout = generateTrack(await dailySeed(daily.tier, daily.date), daily.tier).layout;
  const [, m, d] = daily.date.split('-').map(Number);
  return { ...layout, id, name: `오늘의 서킷 ${m}/${d}` };
}

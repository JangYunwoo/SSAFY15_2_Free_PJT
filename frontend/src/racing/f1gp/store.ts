// F1 그랑프리 게임 데이터 (시즌 · 최고 랩): 브라우저에 저장하지 않는다.
// 회원은 서버(/api/v1/racing/f1/*)가 원본이고 여기는 이 페이지 동안의 사본, 손님은 이 페이지 동안만.
import { call } from '../../api/v1.js';

let member = false;
let season: unknown = null;
const bestLaps = new Map<string, number>();

/** 페이지를 열 때 한 번: 회원이면 서버 진행을 받아 둔다 (401 = 손님). */
export async function initStore(): Promise<void> {
  try {
    const s = (await call('GET', '/racing/f1/state', null, null, 6000)) as { season: unknown; bestLaps?: Record<string, number> };
    member = true;
    season = s.season ?? null;
    for (const [k, v] of Object.entries(s.bestLaps ?? {})) bestLaps.set(k, Number(v));
  } catch {
    member = false;
  }
}

/** 시즌은 라운드마다 페이지를 다시 여니 회원만 이어 갈 수 있다. */
export const isMember = (): boolean => member;

export function readSeason(): unknown {
  return season;
}

export function writeSeason(s: unknown): void {
  season = s;
  if (member) call('PUT', '/racing/f1/season', s, null, 8000).catch((e: unknown) => console.warn('F1 season save failed', e));
}

export function readBestLap(key: string): number | null {
  return bestLaps.get(key) ?? null;
}

export function writeBestLap(key: string, lap: number): void {
  bestLaps.set(key, lap);
  if (member) call('PUT', '/racing/f1/best-laps', { key, lap: Math.round(lap * 1000) / 1000 }, null, 8000).catch(() => {});
}

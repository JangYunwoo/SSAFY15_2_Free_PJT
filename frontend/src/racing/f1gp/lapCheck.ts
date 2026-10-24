// F1 그랑프리 랩 교차 검증 (S9, backend racing/league/F1LapCheckService).
// 방장이 출발할 때 서버에서 raceId 를 받아 방 계획에 싣고, 방장은 모든 사람 랩(HOST) · 각자는 자기 랩(SELF)을 보고한다.
// 두 보고가 0.5초 안이면 그 랩이 "검증됨" 이 되어 순위에 나간다. 방장 자기 랩 · 혼자 판(출발할 때 같은 createRace)은
// 증인이 없어 서버 시간으로 검증한다 (내 랩 합 ≤ 판을 받은 뒤 지난 서버 시간). 손님 · 실패는 조용히 넘어간다 (경기는 그대로).
import { call } from '../../api/v1.js';
import { isMember } from './store';

export async function createRace(trackId: string): Promise<string | null> {
  if (!isMember()) return null;
  try {
    const r = (await call('POST', '/racing/f1/races', { trackId }, null, 4000)) as { raceId?: string };
    return r?.raceId ?? null;
  } catch {
    return null;
  }
}

export interface LapReport {
  source: 'HOST' | 'SELF';
  peerId: string;
  lap: number;
  lapKey?: string;
}

export function reportLap(raceId: string | undefined, report: LapReport): void {
  if (!raceId || !isMember() || !(report.lap > 0)) return;
  const body = { ...report, lap: Math.round(report.lap * 1000) / 1000 };
  call('POST', `/racing/f1/races/${raceId}/laps`, body, null, 8000).catch(() => {});
}

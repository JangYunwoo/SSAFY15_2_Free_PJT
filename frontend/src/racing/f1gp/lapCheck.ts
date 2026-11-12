// F1 그랑프리 랩 교차 검증 (S9, backend racing/league/F1LapCheckService).
// 방장이 출발할 때 서버에서 raceId 를 받아 방 계획에 싣고, 방장은 모든 사람 랩(HOST) · 각자는 자기 랩(SELF)을 보고한다.
// 두 보고가 0.5초 안이면 그 랩이 "검증됨" 이 되어 순위에 나간다. 방장 자기 랩 · 혼자 판(출발할 때 같은 createRace)은
// 증인이 없어 서버 시간으로 검증한다 (내 랩 합 ≤ 판을 받은 뒤 지난 서버 시간). 손님 · 실패는 조용히 넘어간다 (경기는 그대로).
// 판에 랩 수 · 참가 피어를 실으면 끝날 때(finishRace) 서버가 완주 · 순위 · 포인트를 다시 매긴다 (f1_race_results, 6번 작업 2안).
// 포인트 · 시즌 · 보상은 그 서버 결과만 쓰고, 화면 시즌(store.ts saveSeason)은 표시용이다.
import { call } from '../../api/v1.js';
import { isMember } from './store';

export interface RaceEntry {
  /** 판 랩 수 (없으면 연습: 서버 결과 없음) */
  laps?: number;
  /** 방장(혼자 판이면 'solo') 피어: 방장 회원에게 묶인다 */
  hostPeerId?: string;
  /** 다른 사람 피어 (AI 제외). 이 목록 밖 피어의 랩은 서버가 받지 않는다. */
  peers?: string[];
  /** AI 자리에 앉힌 에이전트 id (agentDrivers.ts 로 받아 간 것만 서버가 받는다) */
  agents?: string[];
}

/** 에이전트 자리의 화면 순위 (판 끝에 방장 · 혼자가 보냄). position 은 그리드 전체 순위, time 은 완주 시간(초). */
export interface AgentPlace {
  playerId: string;
  position: number;
  finished: boolean;
  time?: number;
}

export async function createRace(trackId: string, entry: RaceEntry = {}): Promise<string | null> {
  if (!isMember()) return null;
  try {
    const r = (await call('POST', '/racing/f1/races', { trackId, ...entry }, null, 4000)) as { raceId?: string };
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
  /** false: 트랙 리밋 · 리셋으로 지워진 랩 (완주에만 세고 최고 랩에는 안 씀) */
  valid?: boolean;
}

export function reportLap(raceId: string | undefined, report: LapReport): void {
  if (!raceId || !isMember() || !(report.lap > 0)) return;
  const body = { ...report, lap: Math.round(report.lap * 1000) / 1000 };
  call('POST', `/racing/f1/races/${raceId}/laps`, body, null, 8000).catch(() => {});
}

/** 판 끝 (방장 · 혼자만): 서버가 끝난 시각을 적고 서버 인정 결과를 낸다. 다시 보내도 같은 결과. */
export function finishRace(raceId: string | null | undefined, agents: AgentPlace[] = []): void {
  if (!raceId || !isMember()) return;
  call('POST', `/racing/f1/races/${raceId}/finish`, agents.length ? { agents } : null, null, 8000).catch(() => {});
}

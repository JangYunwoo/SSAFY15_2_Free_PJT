// ============================================================
//  레이싱 리그 기록 (회원) — backend racing/league/RacingLeagueController
//  POST /racing/races/start → { raceId, startedAt, refLap } (풀 밖 시드 · 목록 밖 맵은 400 RACING_MAP_NOT_RECORDABLE)
//  POST /racing/races + Idempotency-Key → { raceId, replay, lapTimes, bestLapTime, records, … }
//  GET · PUT /racing/builds — 티어 × 차 스탯 분배 (차고)
// ============================================================
import { call, newKey } from './v1.js';
import { gaEvent, gaOnSuccess } from '../lib/ga.js';

export const racingLeagueApi = {
  start: (ticket) => gaOnSuccess(call('POST', '/racing/races/start', ticket, null, 8000),
    () => gaEvent('race_start', { race_type: 'racing', track_id: ticket.mapId, tier: ticket.tier }, `race_start:${ticket.raceId}`)),
  /** 같은 key 로 다시 보내면 같은 응답 (네트워크 오류 재시도). */
  submit: (body, key = newKey()) => gaOnSuccess(call('POST', '/racing/races', body, key, 8000),
    (res) => { if (!body?.dnf) gaEvent('race_complete', { race_type: 'racing', track_id: res?.mapId, tier: res?.tier }, `race_complete:${body?.raceId}`); }),
  builds: () => call('GET', '/racing/builds', null, null, 8000),
  saveBuild: (build) => call('PUT', '/racing/builds', build, null, 8000),
};

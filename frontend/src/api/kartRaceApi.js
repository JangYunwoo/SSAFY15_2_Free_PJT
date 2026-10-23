// ============================================================
//  카트 레이스 상세 기록 (회원) — backend/docs/kart-races.md
//  POST /api/v1/kart-races + Idempotency-Key → 200 { raceId, replay, result, reward, records, createdAt }
//  같은 raceId·key·body 재전송은 같은 응답(replay=true) · 다른 body 면 409 IDEMPOTENCY_CONFLICT
// ============================================================
import { call } from './v1.js';

export const kartRaceApi = {
  // 출발 티켓: 서버가 출발을 기록한 판만 결과·보상을 받음 (같은 raceId 재시도는 처음 출발 시각 그대로)
  start: ({ raceId, trackId, mode }) => call('POST', '/kart-races/start', { raceId, trackId, mode }, null, 8000),
  submit: (body, key) => call('POST', '/kart-races', body, key, 8000),
  // 내 트랙·모드별 최고 기록 → { records: [{ trackId, mode, bestFinishTime, bestLapTime, races, finishes }] }
  records: () => call('GET', '/kart-races/records', null, null, 8000),
};

// ============================================================
//  카트 레이스 상세 기록 (회원) — backend/docs/kart-races.md
//  POST /api/v1/kart-races + Idempotency-Key → 200 { raceId, replay, result, reward, records, createdAt }
//  같은 raceId·key·body 재전송은 같은 응답(replay=true) · 다른 body 면 409 IDEMPOTENCY_CONFLICT
// ============================================================
import { call } from './v1.js';

export const kartRaceApi = {
  submit: (body, key) => call('POST', '/kart-races', body, key, 8000),
  // 내 트랙·모드별 최고 기록 → { records: [{ trackId, mode, bestFinishTime, bestLapTime, races, finishes }] }
  records: () => call('GET', '/kart-races/records', null, null, 8000),
};

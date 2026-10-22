// ============================================================
//  서울섬 도로 레이스 기록 (회원) — backend/docs/road-races.md
//  POST /api/v1/road-races + Idempotency-Key → 200 { raceId, replay, result, reward, records, createdAt }
//  같은 raceId·key·본문 재전송은 같은 응답(replay=true) · 다른 본문이면 409
// ============================================================
import { call } from './v1.js';

export const roadRaceApi = {
  submit: (body, key) => call('POST', '/road-races', body, key, 8000),
  records: () => call('GET', '/road-races/records', null, null, 8000),
};

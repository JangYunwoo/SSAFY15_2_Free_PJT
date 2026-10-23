// ============================================================
//  서울섬 도로 레이스 기록 (회원) — backend/docs/road-races.md
//  POST /api/v1/road-races/start { raceId, courseId } → 출발 티켓 (카운트다운 시작 때 · 결과는 이 티켓이 있는 판만 저장·보상)
//  POST /api/v1/road-races + Idempotency-Key → 200 { raceId, replay, result, reward, records, createdAt }
//  같은 raceId·key·본문 재전송은 같은 응답(replay=true) · 다른 본문이면 409
// ============================================================
import { call } from './v1.js';
import { gaEvent, gaOnSuccess } from '../lib/ga.js';

export const roadRaceApi = {
  start: (body) => gaOnSuccess(call('POST', '/road-races/start', body, null, 8000),
    () => gaEvent('race_start', { race_type: 'road', course_id: body?.courseId }, `race_start:${body?.raceId}`)),
  submit: (body, key) => gaOnSuccess(call('POST', '/road-races', body, key, 8000),
    () => gaEvent('race_complete', { race_type: 'road', course_id: body?.courseId }, `race_complete:${body?.raceId}`)),
  records: () => call('GET', '/road-races/records', null, null, 8000),
};

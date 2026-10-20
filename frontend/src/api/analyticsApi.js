// ============================================================
//  베타 분석 이벤트 — 브라우저에서만 알 수 있는 "내 차로 운전 시작"
//  - 생성·저장의 성공/실패는 서버가 직접 기록함. 여기서 보내지 않음
//  - 보내는 값은 이벤트 id 와 탄 차 id 뿐: 사용자·작업·시간은 서버가 정함 (조작 방지)
//  - 실패해도 조용히 넘어감: 분석 때문에 운전이 막히면 안 됨
//  - 같은 차는 이 탭에서 한 번만 보냄 (서버도 차마다 첫 운전만 남김)
// ============================================================
import { call } from './v1.js';

const sent = new Set();

// 서버가 UUID 모양만 받음. randomUUID 가 없는 오래된 브라우저는 직접 만듦 (v4)
const uuid = () => (crypto.randomUUID ? crypto.randomUUID()
  : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16)));

export function trackDriveStarted(vehicleAssetId) {
  if (!vehicleAssetId || sent.has(vehicleAssetId)) return Promise.resolve(false);
  sent.add(vehicleAssetId);
  return call('POST', '/analytics/events', {
    eventId: uuid(),
    eventName: 'vehicle_drive_started',
    vehicleAssetId,
  })
    .then((res) => Boolean(res?.recorded))
    .catch(() => { sent.delete(vehicleAssetId); return false; });
}

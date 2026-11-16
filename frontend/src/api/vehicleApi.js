// ============================================================
//  내 차 (MVP 3) — 월드에서 탈 차를 서버에서 받아 옴
//  - 겉모습(GLB)과 성능(vehicle_templates)을 한 번에 받음: 둘이 따로 오면
//    모양만 먼저 받아 기본 성능으로 달리는 어정쩡한 순간이 생김
//  - 아직 차를 안 골랐으면 vehicleAssetId 가 null (오류가 아님). 그때는 기본 차로 탐
// ============================================================
import { call, newKey } from './v1.js';

// 월드 목록에서 동글서울 찾기. 월드 id 는 서버가 만든 UUID 라 클라이언트가 알 수 없음
export async function findWorld(code = 'seoul-island') {
  const res = await call('GET', '/worlds');
  const items = res?.items ?? [];
  return items.find((w) => w.code === code) ?? items[0] ?? null;
}

// 이 월드에서 지금 타는 차. 못 받아 오면 null (기본 차로 타면 되니 게임을 멈추지 않음)
export async function activeVehicle(worldId) {
  if (!worldId) return null;
  const res = await call('GET', `/me/worlds/${worldId}/active-vehicle`);
  return res?.vehicleAssetId ? res : null;
}

// 내가 가진 차 목록 (고르기 화면에서 씀). 서버가 커서로 끊어 주므로 다음 쪽이 있으면 이어 받는다.
// 고르기 화면은 한 줄 목록이라 최대 maxPages 쪽(기본 50대 x 4)까지만 모은다.
export async function myVehicles({ size = 50, maxPages = 4 } = {}) {
  const items = [];
  let cursor = null;
  for (let page = 0; page < maxPages; page++) {
    const q = `/me/assets?type=VEHICLE&size=${size}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
    const res = await call('GET', q);
    items.push(...(res?.items ?? []));
    cursor = res?.nextCursor;
    if (!cursor) break;
  }
  return items;
}

// 이 월드에서 탈 차 바꾸기
export function chooseVehicle(worldId, vehicleAssetId) {
  return call('PUT', `/me/worlds/${worldId}/active-vehicle`, { vehicleAssetId });
}

// 내 차 지우기 (환불 없음). 처음 받은 기본 차는 422 · 남의 차 · 이미 지운 차는 404
export function deleteVehicle(vehicleAssetId) {
  return call('DELETE', `/me/assets/${encodeURIComponent(vehicleAssetId)}`);
}

// 차체 색 저장 (무료). expectedRevision 이 서버와 다르면 409 APPEARANCE_REVISION_CONFLICT (details 에 서버의 현재 상태)
// appearance: { schemaVersion: 1, paint: { primary: '#RRGGBB' | null } } · null = 원본 색으로 초기화
export function saveAppearance(vehicleAssetId, expectedRevision, appearance) {
  return call('PUT', `/me/vehicles/${vehicleAssetId}/appearance`, { expectedRevision, appearance });
}

// 내 자동차 만들기 진입 화면 설정: 새 화면을 쓸지 · AI 제작 비용 · 예상 시간 · 지금 쓸 수 있는지 (읽기 전용)
export const vehicleCreationOptions = () => call('GET', '/vehicle-creation/options');

// 정비소 (13번 5장 · 10장 #9): 내 차 내구도 · 수리비 · 이번 주 남은 상한. 꺼져 있으면 { enabled: false, items: [] }
export const vehicleDurability = () => call('GET', '/me/vehicles/durability');

// 차 수리: 본문 없음 (금액 · 내구도는 서버가 정함). 같은 key 재전송 = 같은 응답 · 한 번만 차감
export const repairVehicle = (vehicleAssetId, key = newKey()) =>
  call('POST', `/me/vehicles/${encodeURIComponent(vehicleAssetId)}/repair`, null, key);

// Manual seat editing never submits a generation job.
export const seatEditorOptions = () => call('GET', '/me/vehicles/seat-editor');
export const getVehicleSeat = id => call('GET', `/me/vehicles/${encodeURIComponent(id)}/seat`);
export const saveVehicleSeat = (id, expectedRevision, seat, appearance) => call('PUT', `/me/vehicles/${encodeURIComponent(id)}/seat`, { expectedRevision, seat, ...(appearance?{appearance}:{}) });
export const interpretVehicleSeat = (id, body) => call('POST', `/me/vehicles/${encodeURIComponent(id)}/seat/interpret`, body, undefined, 20000);
// 저장 전 생성 결과(작업) 편집 (1116 기능 2): 편집 가능 여부 · 능력, 채팅 해석. 아무것도 저장하지 않는다
export const draftSeatEditor = jobId => call('GET', `/me/vehicles/drafts/${encodeURIComponent(jobId)}/seat-editor`);
export const interpretDraftSeat = (jobId, body) => call('POST', `/me/vehicles/drafts/${encodeURIComponent(jobId)}/seat/interpret`, body, undefined, 20000);
export const getVehicleQuality = id => call('GET', `/me/vehicles/${encodeURIComponent(id)}/quality`);

// ============================================================
//  내 차 (MVP 3) — 월드에서 탈 차를 서버에서 받아 옴
//  - 겉모습(GLB)과 성능(vehicle_templates)을 한 번에 받음: 둘이 따로 오면
//    모양만 먼저 받아 기본 성능으로 달리는 어정쩡한 순간이 생김
//  - 아직 차를 안 골랐으면 vehicleAssetId 가 null (오류가 아님). 그때는 기본 차로 탐
// ============================================================
import { call } from './v1.js';

// 월드 목록에서 서울섬 찾기. 월드 id 는 서버가 만든 UUID 라 클라이언트가 알 수 없음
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

// 내가 가진 차 목록 (고르기 화면에서 씀)
export async function myVehicles() {
  const res = await call('GET', '/me/assets?type=VEHICLE');
  return res?.items ?? [];
}

// 이 월드에서 탈 차 바꾸기
export function chooseVehicle(worldId, vehicleAssetId) {
  return call('PUT', `/me/worlds/${worldId}/active-vehicle`, { vehicleAssetId });
}

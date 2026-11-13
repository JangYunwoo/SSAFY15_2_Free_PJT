// 내가 그린 보트 · 집 수족관 API (로그인 필요). 보트 그림 저장 · 고치기 · 지우기는 drawnVehicleApi (vehicleType 'BOAT')
//  꺼내기 · 넣기 · 꺼내기(물고기)는 Idempotency-Key: 같은 key 로 다시 보내면 같은 결과 (통신 재시도에 복제 · 분실 없음)
import { call, newKey } from './v1.js';

const enc = encodeURIComponent;

export const boatApi = {
  /** { items[{id,name,colors,selected,sourceUrl}], max, selectedId, active{boatId,aboard,pier{id,name,stand,boatAt}}|null, piers[] } */
  overview: () => call('GET', '/me/boats'),
  select: (id) => call('PUT', `/me/boats/${enc(id)}/selected`),
  /** 이미 꺼낸 보트가 있으면 새로 만들지 않고 { already: true, active } */
  launch: (pierId, key = newKey()) => call('POST', '/me/boats/launch', { pierId }, key),
  board: () => call('POST', '/me/boats/board'),
  disembark: () => call('POST', '/me/boats/disembark'),
  recall: () => call('POST', '/me/boats/recall'),
};

export const aquariumApi = {
  records: (spaceId) => call('GET', `/spaces/${enc(spaceId)}/aquarium/records`),
  /** { spaceId, canEdit, capacity, tanks[{itemId,capacity}], fish[{id,speciesCode,name,lengthCm,color,shape,grade,sizeClass}] } */
  view: (spaceId) => call('GET', `/spaces/${enc(spaceId)}/aquarium`),
  put: (spaceId, catchId, key = newKey()) => call('POST', `/spaces/${enc(spaceId)}/aquarium/fish`, { catchId }, key),
  take: (spaceId, catchId, key = newKey()) => call('POST', `/spaces/${enc(spaceId)}/aquarium/fish/${enc(catchId)}/take`, null, key),
};

// 서버 오류 코드 → 쉬운 안내 (내부 코드는 보여 주지 않음)
export const BOAT_AQUARIUM_ERROR = {
  BOAT_LIMIT: '보트는 5척까지 만들 수 있어요. 안 타는 보트를 지운 뒤 저장해 주세요.',
  BOAT_NOT_FOUND: '보트를 찾을 수 없어요. 지워졌을 수 있어요.',
  BOAT_NOT_SELECTED: '먼저 탈 보트를 골라 주세요.',
  BOAT_RECALL_FIRST: '지금 띄운 보트를 회수한 뒤 다른 보트를 골라 주세요.',
  BOAT_PIER_UNKNOWN: '선착장을 찾을 수 없어요.',
  BOAT_NOT_AT_PIER: '선착장 데크 가까이에서 해 주세요.',
  BOAT_FAR: '보트가 있는 선착장으로 가서 타 주세요.',
  BOAT_NOT_LAUNCHED: '먼저 선착장에서 보트를 꺼내 주세요.',
  BOAT_ABOARD: '보트에서 내린 뒤 회수해 주세요.',
  BOAT_IN_USE: '물에 띄운 보트예요. 회수한 뒤 지워 주세요.',
  BOAT_NO_POSITION: '잠시 뒤 다시 해 주세요.',
  DRAWN_VEHICLE_IS_BOAT: '보트는 도로에서 탈 수 없어요. 선착장에서 꺼내 주세요.',
  FISH_BOAT_MOVING: '배를 멈춘 뒤 낚시해 주세요.',
  FISH_BOAT_MOVED: '배가 움직여서 이번 낚시는 끝났어요.',
  FISH_BOAT_LEFT: '배에서 내려서 이번 낚시는 끝났어요.',
  FISH_BOAT_NOT_ON_WATER: '바다나 한강 위에서 낚시할 수 있어요.',
  AQUARIUM_NONE: '집에 수족관을 먼저 놓아 주세요.',
  AQUARIUM_FULL: '수족관에 자리가 없어요. 더 큰 수족관을 놓거나 물고기를 꺼내 주세요.',
  AQUARIUM_TOO_SMALL: '이 물고기는 너무 커요. 더 큰 수족관에 넣을 수 있어요.',
  AQUARIUM_NOT_EMPTY: '수족관에 물고기가 있어요. 물고기를 먼저 꺼낸 뒤 치우거나 바꿔 주세요.',
  AQUARIUM_FISH_REQUIRED: '넣을 물고기를 골라 주세요.',
  FISH_NOT_IN_BAG: '가방에 있는 물고기만 넣을 수 있어요.',
  FISH_NOT_IN_AQUARIUM: '수족관에서 그 물고기를 찾을 수 없어요.',
  SPACE_NOT_FOUND: '집을 찾을 수 없어요.',
  IDEMPOTENCY_KEY_REUSED: '잠시 뒤 다시 해 주세요.',
  AUTH_REQUIRED: '로그인하면 쓸 수 있어요.',
};

/** 오류 → 사용자에게 보여 줄 한 줄 (모르는 코드 · 통신 오류는 일반 안내) */
export function friendlyError(e, fallback = '잠시 뒤 다시 해 주세요.') {
  const code = e?.code;
  return (code && BOAT_AQUARIUM_ERROR[code]) || fallback;
}

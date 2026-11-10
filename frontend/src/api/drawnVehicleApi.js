// 그린 탈것 저장 API (V42 · 로그인 필요 · 남의 것 404). 성능 · 소유 · 검증은 서버가 한다
import { call, newKey } from './v1.js';

const BASE = '/me/drawn-vehicles';
const enc = encodeURIComponent;

export const listDrawnVehicles = () => call('GET', BASE);
export const getDrawnVehicle = (id) => call('GET', `${BASE}/${enc(id)}`);
/** 같은 key 로 다시 보내면 같은 탈것 (네트워크 오류 재시도는 같은 key) */
export const createDrawnVehicle = (body, key = newKey()) => call('POST', BASE, body, key, 15000);
/** body: { name?, look?, modelCode?, revision } — revision 이 낡으면 409 DRAWN_VEHICLE_CONFLICT (details.revision) */
export const updateDrawnVehicle = (id, body) => call('PUT', `${BASE}/${enc(id)}`, body, null, 15000);
export const deleteDrawnVehicle = (id) => call('DELETE', `${BASE}/${enc(id)}`);
export const selectDrawnVehicle = (id) => call('PUT', `${BASE}/${enc(id)}/active`);
export const clearDrawnSelection = () => call('DELETE', `${BASE}/active`);
/** 소환 중인 그린 탈것 (없으면 null) */
export async function activeDrawnVehicle() {
  const res = await call('GET', `${BASE}/active`);
  return res?.id ? res : null;
}

/** 다른 주민이 소환 중인 그린 탈것 몸통 { id, revision, mesh, look } (로그인 없이 · 소환 중이 아니면 404) */
export const sharedDrawnVehicle = (id) => call('GET', `/drawn-vehicles/${enc(id)}/shared`);

/** 그린 탈것 저장 비용 (서버 DrawnVehicleRules.SAVE_COST 와 같게 · 목록 응답 saveCost 가 정본). 지워도 돌려주지 않는다 */
export const DRAWN_SAVE_COST = 200;

export const SAVE_ERROR = {
  INSUFFICIENT_COIN: `냥이 모자라요. 그린 탈것 저장에는 ${DRAWN_SAVE_COST}냥이 들어요.`,
  DRAWN_VEHICLE_LIMIT: '그린 탈것은 저장할 수 있는 수가 다 찼어요. 안 타는 탈것을 지워 주세요.',
  DRAWN_VEHICLE_SOURCE_USED: '이 그림은 이미 저장했어요.',
  DRAWN_VEHICLE_SUPERCAR_LOCKED: '슈퍼카 차체는 성능 상점에서 슈퍼카를 산 뒤에 쓸 수 있어요.',
  DRAWN_VEHICLE_CONFLICT: '다른 곳에서 먼저 바뀌었어요. 최신 모습을 다시 불러왔어요.',
  DRAWN_VEHICLE_NOT_FOUND: '탈것을 찾을 수 없어요. 지워졌을 수 있어요.',
  VEHICLE_MODEL_NOT_OWNED: '고른 성능 모델을 가지고 있지 않아요.',
  SOURCE_FILE_NOT_FOUND: '원본 그림을 다시 올려야 해요.',
  INVALID_DRAWN_VEHICLE: '저장할 수 없는 탈것 정보예요.',
  STORY_TWO_VIEW_REQUIRED: '2단계 첫 자동차는 정면과 측면을 모두 그리거나 올려야 해요.',
  AUTH_REQUIRED: '로그인하면 저장할 수 있어요.',
};

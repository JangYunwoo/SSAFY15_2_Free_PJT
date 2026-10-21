// 차종 · 등급 성능 상점 API (V41). 가격 · physics · 소유는 서버가 정한다 — 클라이언트는 모델 코드만 보낸다
import { call, newKey } from './v1.js';

const enc = encodeURIComponent;

/** 목록 (손님도 됨). { dailyRoutineCoins, member, coinBalance?, models[] } */
export const vehicleModels = () => call('GET', '/vehicle-models');

/**
 * 사기. 같은 key 로 다시 보내면 첫 응답 그대로(한 번만 차감) → 네트워크 오류 재시도는 같은 key 로.
 * 오류 code: VEHICLE_MODEL_OWNED · VEHICLE_MODEL_STARTER · INSUFFICIENT_COIN · VEHICLE_MODEL_NOT_FOUND · AUTH_REQUIRED
 */
export const purchaseVehicleModel = (modelCode, key = newKey()) => call('POST', `/me/vehicle-models/${enc(modelCode)}/purchase`, undefined, key);

/** 저장한 내 차에 성능 모델 적용 (겉모습 그대로). 안 가진 모델 403 · 남의 차 404 */
export const applyVehicleModel = (vehicleAssetId, modelCode) => call('PUT', `/me/vehicles/${enc(vehicleAssetId)}/model`, { modelCode });

export const PURCHASE_ERROR = {
  VEHICLE_MODEL_OWNED: '이미 가진 모델이에요.',
  VEHICLE_MODEL_STARTER: '기본 모델은 처음부터 가지고 있어요.',
  INSUFFICIENT_COIN: '벨이 모자라요. 일과 퀘스트로 벨을 모아 보세요.',
  VEHICLE_MODEL_NOT_FOUND: '지금은 살 수 없는 모델이에요.',
  VEHICLE_MODEL_NOT_OWNED: '먼저 이 모델을 사 주세요.',
  AUTH_REQUIRED: '로그인하면 살 수 있어요.',
};

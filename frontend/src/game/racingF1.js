// ============================================================
//  레이싱 리그 F1 을 섬에서 (6b)
//  - 다이아 승급 보상 = 성능 모델 racing-f1 (appearance.realModel 'f1' · realCars.js f1.glb). 섬 물리는 car.js 그대로
//  - 황금 F1 리버리(시즌 다이아 1위 · racing_rewards livery:gold)가 있으면 내 F1 차체색을 금색으로 (내 화면만)
//    다른 주민 화면은 차고 색 그대로 — 차 꾸미기 원장(vehicle_customizations)을 건드리지 않는다
// ============================================================
import { racingLeagueApi } from '../api/racingLeagueApi.js';
import { applyVehicleAppearance, instantiateVehicleModel } from './vehicleAppearance.js';

export const REWARD_F1_MODEL = 'racing-f1';
export const F1_REAL_MODEL = 'f1';
export const F1_REWARD_THUMBNAIL = '/assets/vehicles/racing-f1.png';
export const F1_REWARD_NAME = '다이아몬드 F1';
export const GOLD_LIVERY_HEX = '#F2C14E'; // RacingCenter GOLD_LIVERY 와 같은 색

let gold = null; // Promise<boolean> — 접속 동안 한 번만 묻는다 (손님 · 오류 = false)

/** 황금 리버리를 가졌는지. api 는 테스트에서 바꿔 끼우는 자리 */
export function goldLiveryOwned(api = racingLeagueApi) {
  gold ??= Promise.resolve()
    .then(() => api.rewards())
    .then((page) => !!page?.items?.some((r) => r.kind === 'livery' && r.ref === 'gold'))
    .catch(() => false);
  return gold;
}

/** 테스트용: 다시 묻게 */
export function resetGoldLivery() { gold = null; }

/**
 * F1 차체(realModel f1)면, 황금 리버리를 가졌을 때 차체색만 금색으로 칠한 인스턴스를 돌려준다.
 * 아니면 body 그대로 (캐시 원본은 바꾸지 않음 — 칠할 재질만 복제)
 */
export async function withGoldLivery(body, chassis, owned = goldLiveryOwned) {
  if (chassis?.realModel !== F1_REAL_MODEL || !(await owned())) return body;
  const inst = instantiateVehicleModel(body);
  return applyVehicleAppearance(inst, { schemaVersion: 1, paint: { primary: GOLD_LIVERY_HEX } }) ? inst : body;
}

/** Reward F1 always gets a race livery; season gold overrides the standard crimson. */
export async function withRewardF1Livery(body, chassis, owned = goldLiveryOwned) {
  if (chassis?.realModel !== F1_REAL_MODEL) return body;
  const inst = instantiateVehicleModel(body);
  const primary = (await owned()) ? GOLD_LIVERY_HEX : '#E4252A';
  return applyVehicleAppearance(inst, { schemaVersion: 1, paint: { primary } }) ? inst : body;
}

export const rewardVehicleThumbnail = (vehicle) => vehicle?.thumbnailUrl
  || (vehicle?.modelCode === REWARD_F1_MODEL ? F1_REWARD_THUMBNAIL : null);

export const rewardVehicleName = (vehicle) => vehicle?.modelCode === REWARD_F1_MODEL ? F1_REWARD_NAME : null;

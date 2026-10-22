// ============================================================
//  12단계: 차량 디자인 사용권 거래 (차 소유권 거래 VehicleMarket 과 따로)
//  - 파는 것: 내 preset 지금 버전(바꿀 수 없는 저장 기록)의 영구 사용권. 판 사람도 디자인을 그대로 가진다
//  - 산 디자인은 내 차의 새 preset 으로 쓴다. 성능(차종 · 등급)은 사고팔지 않는다 — 맞는 차종은 사기 전에 보인다
//  - 가격 · 결제 · 소유는 서버가 정한다. 사기 · 올리기 · 쓰기는 같은 동작 재시도에 같은 Idempotency-Key
// ============================================================
import { call, newKey } from '../api/v1.js';

const enc = encodeURIComponent;

export const listDesigns = () => call('GET', '/design-listings').then((r) => r?.items ?? []);
export const sellDesign = ({ customizationId, price, name }, key = newKey()) =>
  call('POST', '/design-listings', name ? { customizationId, price, name } : { customizationId, price }, key);
export const stopDesign = (listingId) => call('DELETE', `/design-listings/${enc(listingId)}`);
export const buyDesign = (listingId, key = newKey()) => call('POST', `/design-listings/${enc(listingId)}/purchase`, undefined, key);
export const myLicenses = () => call('GET', '/me/design-licenses').then((r) => r?.items ?? []);
export const applyLicense = (licenseId, { vehicleAssetId, activate = true }, key = newKey()) =>
  call('POST', `/design-licenses/${enc(licenseId)}/apply`, { vehicleAssetId, activate }, key);

/**
 * 같은 동작 재시도는 같은 키 (응답을 못 받고 다시 눌러도 두 번 결제되지 않게).
 * 확실한 답(성공 · 4xx)을 받으면 키를 버린다 — 다음 동작은 새 키.
 */
export function keyRing(make = newKey) {
  const keys = new Map();
  return {
    key: (action) => { if (!keys.has(action)) keys.set(action, make()); return keys.get(action); },
    settle(action, error) { if (!error || (error.status >= 400 && error.status < 500)) keys.delete(action); },
  };
}

/** 내 차종에 그대로 쓸 수 있는지: 판매 글 compatibleBodyClasses 에 지금 차종이 있으면 */
export const fitsChassis = (item, bodyClass) => (item?.compatibleBodyClasses ?? []).includes(bodyClass ?? 'OPEN');

const CLASS_NAME = { OPEN: '오픈카', KEI: '경차', SEDAN: '세단', SUV: 'SUV', SPORTS: '스포츠카' };
export const chassisNames = (classes) => (classes ?? []).map((c) => CLASS_NAME[c] ?? c).join(' · ') || '맞는 차종 없음';

const ERRORS = {
  DESIGN_ALREADY_LICENSED: '이미 산 디자인이에요. "산 디자인"에서 바로 쓸 수 있어요.',
  DESIGN_NOT_FOR_SALE: '판매가 멈춘 디자인이에요.',
  DESIGN_NOT_SELLABLE: null, // 서버 문구 그대로 (산 디자인 · 업로드 스티커 등 이유가 여럿)
  DESIGN_ALREADY_LISTED: '이 디자인은 이미 팔고 있어요.',
  SELF_PURCHASE_NOT_ALLOWED: '내 디자인은 살 수 없어요.',
  INSUFFICIENT_COIN: '코인이 모자라요.',
  CHASSIS_INCOMPATIBLE: null,
  PRESET_LIMIT: '이 차에 꾸미기가 너무 많아요. 하나를 지우고 다시 해 주세요.',
};
export function marketErrorText(e) {
  if (!e) return '';
  const fixed = ERRORS[e.code];
  return fixed ?? e.message ?? '잠시 뒤에 다시 해 주세요.';
}

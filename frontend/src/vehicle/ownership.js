// ============================================================
//  탈것 보유 규칙 (화면용 · 정본은 서버 VehicleGradeLimits)
//  - 등급마다 5대: 차(AI · 기본 차)와 그린 탈것을 합쳐 센다. 모델이 없거나 안 가진 모델이면 일반
//  - 매장 · G 키 · 폰은 같은 차고 관리 화면. 진행 중이던 제작 작업은 결과 확인만 허용
//  - 기본 차는 무료로 주지 않는다 (자동차 매장에서 산다). 예전에 받은 무료 기본 차는 목록에서 뺀다. 지워도 냥은 돌려주지 않는다
// ============================================================
import { GRADE_ORDER, GRADES } from '../game/vehicleModels.js';

export const PER_GRADE = 5;
/** F1 보상은 레이싱 리그를 모두 끝내면 한 대만 받는다 (서버 racing_reward_vehicles 가 정본) */
export const ELITE_LIMIT = 1;
export const gradeLimit = (code, limit = PER_GRADE) => (code === 'ELITE' ? ELITE_LIMIT : limit);

/**
 * 등급별 보유 줄: [{ code, name, color, count, limit, full, locked }] — counts 는 서버 목록 응답 gradeCounts
 *  F1 보상은 1/1, 아직 못 받았으면 locked (회색)
 */
export function gradeSummary(counts, limit = PER_GRADE) {
  return GRADE_ORDER.map((code) => {
    const count = Math.max(0, Number(counts?.[code]) || 0), max = gradeLimit(code, limit);
    return { code, name: GRADES[code].name, color: GRADES[code].color, count, limit: max, full: count >= max, locked: code === 'ELITE' && count === 0 };
  });
}

/** 등급 칩 필터: 같은 칩을 다시 누르면 전체 */
export const toggleGradeFilter = (current, code) => (current === code ? null : code);
export const filterByGrade = (items, grade) => (grade ? (items ?? []).filter((it) => it.grade === grade) : items);

/**
 * 예전에 무료로 받은 기본 차(절차형 seoul-car). 이제 기본 차는 주지 않고 자동차 매장에서만 산다 —
 * 목록 · 등급 집계에서 뺀다. F1 보상도 절차형이지만 보상 차라 남긴다
 */
export const isFreeBaseCar = (v) => !!v && v.appearanceKind === 'PROCEDURAL' && v.grade !== 'ELITE' && v.modelCode !== 'racing-f1';

/** 차가 없을 때 V · 폰 '내 차 부르기' 안내 */
export const NO_CAR_MESSAGE = '아직 내 차가 없어요. 운전면허를 딴 뒤 부릉부릉 자동차 매장에서 차를 사 주세요';

/**
 * 내 차를 부를 수 있는지. 기본 차는 없다 — 매장에서 산 차(서버가 인정한 차, 예전 무료 기본 차는 서버가 뺌) ·
 * 저장해 소환한 그린 탈것 · 면허 시험장 노란 연습차만. 손님은 차가 없다
 */
export const canCallCar = ({ ownCarId = null, drawnRide = false, licenseRental = false } = {}) => !!ownCarId || !!drawnRide || !!licenseRental;

/** 그 등급에 한 대 더 가질 수 있는지 (모르면 막지 않는다 — 서버가 다시 확인) */
export function hasRoom(counts, grade = 'COMMON', limit = PER_GRADE) {
  if (!counts) return true;
  return (Number(counts[grade]) || 0) < limit;
}

/** 내 차 목록 항목을 지울 수 있는지: 처음 받은 기본 차(절차형)는 못 지운다 */
export const canDeleteVehicle = (v) => !!v && v.appearanceKind !== 'PROCEDURAL';

/**
 * 차고 창에서 보일 탭 (1101 #18): 그리기 / 내 차 두 개뿐. 꾸미기 · 성능 상점 탭은 없앴다
 *  (서버 API · 저장된 꾸미기는 그대로 둔다 — 화면에서만 더 이상 고르지 않음)
 *  그리기는 매장뿐 아니라 G 키 · 폰 차고에서도 바로 할 수 있다
 */
export function garageTabs() {
  return ['draw', 'mine', 'boats'];
}

/** 열 때 고를 첫 탭: 그리기 · 만들기 요청은 그리기, 그 밖(내 차 · 예전 꾸미기 · 성능 상점 링크)은 내 차 */
export function firstGarageTab(requested) {
  if (requested === 'boats') return 'boats'; // 선착장 메뉴 · 보트 그리기
  return requested === 'draw' || requested === 'home' || requested === 'create' ? 'draw' : 'mine';
}

/**
 * 등급 속도 (화면 막대 기준: 기본 카트 = 100). 성능은 등급에서만 나온다 —
 * 예전 성능 상점 모델 보너스는 보여 주지 않는다. GRADES 에 speed 가 정해지면 그 값을 쓴다
 */
export function tierSpeed(grade) {
  const g = GRADES[grade] ?? GRADES.COMMON;
  if (Number.isFinite(g.speed)) return Math.round(g.speed);
  return Math.round(100 * (1 + (Number(g.budget?.[0]) || 0) / 100));
}

/** AI 로 만든 차(GLB)만 거래소에 팔 수 있다 (F1 보상 · 처음 받은 기본 차 · 그린 탈것은 못 팜) */
export const canSellVehicle = (v) => !!v && v.appearanceKind === 'GLB' && v.grade !== 'ELITE';

/**
 * 내 차 목록 하나로 합치기: 차(AI · 기본 차) + 그린 탈것. 높은 등급 먼저, 같은 등급은 최근 것 먼저
 *  cars: GET /me/assets?type=VEHICLE items · drawn: GET /drawn-vehicles items · activeCar: 지금 고른 차 assetId
 */
export function garageItems(cars = [], drawn = [], activeCar = null) {
  const rank = (g) => { const i = GRADE_ORDER.indexOf(g); return i < 0 ? 0 : i; };
  const out = [
    ...(cars ?? []).filter((v) => !isFreeBaseCar(v)).map((v) => ({ key: `car:${v.assetId}`, kind: 'car', id: v.assetId, grade: GRADES[v.grade] ? v.grade : 'COMMON',
      createdAt: v.createdAt, active: v.assetId === activeCar, sellable: canSellVehicle(v), deletable: canDeleteVehicle(v), raw: v })),
    ...(drawn ?? []).map((v) => ({ key: `drawn:${v.id}`, kind: 'drawn', id: v.id, grade: GRADES[v.grade] ? v.grade : 'COMMON',
      createdAt: v.createdAt, active: !!v.active, sellable: false, deletable: true, raw: v })),
  ];
  return out.sort((a, b) => rank(b.grade) - rank(a.grade) || (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));
}

/** 서버 gradeCounts 가 없을 때 목록으로 센 등급별 대수 */
export function countByGrade(items = []) {
  const c = {};
  for (const it of items) c[it.grade] = (c[it.grade] || 0) + 1;
  return c;
}

/** 지우기 확인 문구 (환불 없음) */
export function deleteConfirmText(name) {
  return `'${name}'을(를) 지울까요? 지우면 되돌릴 수 없고, 낸 냥도 돌려받지 못해요.`;
}

// ============================================================
//  탈것 보유 규칙 (화면용 · 정본은 서버 VehicleGradeLimits)
//  - 등급마다 5대: 차(AI · 기본 차)와 그린 탈것을 합쳐 센다. 모델이 없거나 안 가진 모델이면 일반
//  - 매장 · G 키 · 폰은 같은 차고 관리 화면. 진행 중이던 제작 작업은 결과 확인만 허용
//  - 처음 받은 기본 차는 다시 받을 수 없어 지우지 않는다. 지워도 냥은 돌려주지 않는다
// ============================================================
import { GRADE_ORDER, GRADES } from '../game/vehicleModels.js';

export const PER_GRADE = 5;

/** 등급별 보유 줄: [{ code, name, color, count, limit, full }] — counts 는 서버 목록 응답 gradeCounts */
export function gradeSummary(counts, limit = PER_GRADE) {
  return GRADE_ORDER.map((code) => {
    const count = Math.max(0, Number(counts?.[code]) || 0);
    return { code, name: GRADES[code].name, color: GRADES[code].color, count, limit, full: count >= limit };
  });
}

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
  return ['draw', 'mine'];
}

/** 열 때 고를 첫 탭: 그리기 · 만들기 요청은 그리기, 그 밖(내 차 · 예전 꾸미기 · 성능 상점 링크)은 내 차 */
export function firstGarageTab(requested) {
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
    ...(cars ?? []).map((v) => ({ key: `car:${v.assetId}`, kind: 'car', id: v.assetId, grade: GRADES[v.grade] ? v.grade : 'COMMON',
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

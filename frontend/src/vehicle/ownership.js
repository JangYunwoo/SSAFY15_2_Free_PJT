// ============================================================
//  탈것 보유 규칙 (화면용 · 정본은 서버 VehicleGradeLimits)
//  - 등급마다 5대: 차(AI · 기본 차)와 그린 탈것을 합쳐 센다. 모델이 없거나 안 가진 모델이면 일반
//  - 그리기 · AI 로 새 차 만들기는 자동차 매장에서만 (G 키 · 폰은 내 차 고르기)
//  - 처음 받은 기본 차는 다시 받을 수 없어 지우지 않는다. 지워도 벨은 돌려주지 않는다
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
 * 차고 창에서 보일 탭. dealer: 자동차 매장에서 열었음 · flow: 새 진입 화면 · busy: 만들던 AI 작업이 있음(결과를 보러 그리기 탭)
 *  그리기 · 만드는 방식은 매장에서만. 다만 이미 맡긴 AI 작업은 어디서 열든 결과를 볼 수 있다
 */
export function garageTabs({ dealer = false, flow = false, busy = false } = {}) {
  const tabs = [];
  if (dealer && flow) tabs.push('home');
  if (dealer || busy) tabs.push('draw');
  tabs.push('mine', 'custom', 'shop');
  return tabs;
}

/** 열 때 고를 첫 탭: 매장 밖에서 그리기 · 만드는 방식을 달라고 하면 내 차로 */
export function firstGarageTab(requested, { dealer = false } = {}) {
  const t = requested || 'mine';
  if (!dealer && (t === 'draw' || t === 'home')) return 'mine';
  return t;
}

/** 지우기 확인 문구 (환불 없음) */
export function deleteConfirmText(name) {
  return `'${name}'을(를) 지울까요? 지우면 되돌릴 수 없고, 낸 벨도 돌려받지 못해요.`;
}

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
 * 차고 창에서 보일 탭. dealer: 내부 제작 도구 진입 · flow: 새 진입 화면 · busy: 만들던 AI 작업이 있음(결과를 보러 그리기 탭)
 *  실제 자동차 매장에서는 제작 탭을 열고, G 키·폰에서는 이미 맡긴 AI 작업 결과만 볼 수 있다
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
  return `'${name}'을(를) 지울까요? 지우면 되돌릴 수 없고, 낸 냥도 돌려받지 못해요.`;
}

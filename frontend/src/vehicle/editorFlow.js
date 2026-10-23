// ============================================================
//  차량 꾸미기 편집 흐름 (로드맵 8단계) — React 없이 도는 계산만
//  차 고르기 → 꾸미기 → 비교 → 저장 → 장착 단계 · 초보/고급 모드 · 차종 바꿀 때 맞는 스티커만 남기기 ·
//  계정이 바뀐 뒤 늦게 온 응답 버리기
// ============================================================
import { decalFit } from './decalFit.js';

export const STEPS = [
  { id: 'pick', label: '차 고르기' },
  { id: 'decorate', label: '꾸미기' },
  { id: 'compare', label: '비교하기' },
  { id: 'save', label: '저장하기' },
  { id: 'equip', label: '장착하기' },
];

/**
 * 지금 어느 단계인가 + 끝난 단계들.
 * { vehicle, doc(편집 중 문서), opened(연 문서), dirty, saved(서버에 있는 preset 이 열려 있음), active(그 preset 장착됨), equipped(섬에서 이 차를 탐), compare }
 */
export function flowStep({ vehicle, doc, opened, dirty, saved, active, equipped, compare }) {
  const done = new Set();
  if (!vehicle) return { current: 'pick', done };
  done.add('pick');
  const edited = !!doc && !!opened && JSON.stringify(doc) !== JSON.stringify(opened);
  if (edited || (saved && !dirty)) done.add('decorate');
  if (compare || (done.has('decorate') && !dirty)) done.add('compare');
  if (saved && !dirty) done.add('save');
  if (saved && !dirty && active && equipped) done.add('equip');
  const current = STEPS.find((s) => !done.has(s.id))?.id ?? 'equip';
  return { current, done };
}

// ---------- 초보 / 고급 모드 ----------
//  초보: 색 · 스티커 붙이기 · 저장 · 장착만 (스티커는 놓은 자리 그대로, 끌어서 옮기기만)
//  고급: 위치 · 크기 · 회전 · 뒤집기 · 투명도 · 순서(z-order) 세부 조정 + 사진으로 만들기
export const MODES = { beginner: '초보', advanced: '고급' };
export const MODE_FEATURES = {
  beginner: { inspector: false, zOrder: false, photo: false, finish: true, compare: true },
  advanced: { inspector: true, zOrder: true, photo: true, finish: true, compare: true },
};
const modeKey = (owner) => `vc-mode:${owner ?? 'guest'}`;
/** 기억한 모드 (저장소를 못 쓰면 초보). 처음 쓰는 사람은 초보 */
export function loadMode(owner, storage = safeLocal()) {
  try { const v = storage?.getItem(modeKey(owner)); return v === 'advanced' ? 'advanced' : 'beginner'; } catch { return 'beginner'; }
}
export function saveMode(owner, mode, storage = safeLocal()) {
  try { storage?.setItem(modeKey(owner), mode === 'advanced' ? 'advanced' : 'beginner'); } catch { /* 비공개 창 등: 이번 화면에서만 */ }
}
function safeLocal() { try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; } }

/**
 * 차종을 바꿀 때: 새 차종에 맞는 스티커는 그대로, 안 맞는 스티커만 뺀 문서.
 * 반환 { doc, removed: [{ index, reason, text }] } — removed 가 비면 그대로 바꿀 수 있음
 */
export function keepCompatible(doc, bodyClass, sizes, realModel = null) {
  const fit = decalFit(doc, bodyClass, sizes, realModel);
  if (fit.ok) return { doc, removed: [] };
  const bad = new Set(fit.problems.map((p) => p.index));
  return { doc: { ...doc, decals: doc.decals.filter((_, i) => !bad.has(i)) }, removed: fit.problems };
}

/**
 * 늦은 응답 막기: 계정이 바뀌거나 다른 차를 고르면 세대를 올리고, 응답은 자기 세대가 지금일 때만 적용한다.
 * const g = guard.next(); … await … if (!guard.current(g)) return;
 */
export function requestGuard() {
  let gen = 0;
  return { next: () => ++gen, now: () => gen, current: (g) => g === gen };
}

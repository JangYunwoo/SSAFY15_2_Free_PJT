// ============================================================
//  차에 탄 내 캐릭터 보이기 · 숨기기 (1102): 운전 · 친구 차 동승 중 내 화면에서만
//  값은 prefs(HIDE_RIDER) → 회원은 서버 프로필 settings 에 같이 저장. 기본은 보이기
// ============================================================
import { prefs } from './prefs.js';
import { ui } from './ui.js';

export const HIDE_RIDER = 'hideRider';
export const riderShown = () => !prefs.get(HIDE_RIDER);
/** 보이기 ↔ 숨기기. ui.riderShown 으로 속도계 · 폰 설정 스위치가 같이 다시 그려짐 */
export function toggleRider() {
  const show = !riderShown();
  prefs.set(HIDE_RIDER, show ? undefined : true);
  ui.set({ riderShown: show });
  return show;
}

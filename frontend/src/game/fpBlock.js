// ============================================================
//  🚫👁️ 1인칭 막기 (폰 설정)
//  켜면 F · 👁️ 버튼 · 설정 스위치 · 휠 끝까지 당기기 어느 것으로도 1인칭이 안 됨 (섬 · 건물 안 · 바다낚시 모두)
//  값은 prefs(NO_FIRST_PERSON) → 회원은 서버 프로필 settings 에 같이 저장. 기본은 꺼짐 (1인칭 됨)
// ============================================================
import { prefs } from './prefs.js';
import { ui } from './ui.js';

export const NO_FIRST_PERSON = 'noFirstPerson';
export const fpBlocked = () => !!prefs.get(NO_FIRST_PERSON);
/** 막기 켜기 · 끄기 → 새 값. 켜면 엔진이 prefs 를 듣고 바로 3인칭으로 돌림 (engine.js) */
export function toggleFpBlock() {
  const on = !fpBlocked();
  prefs.set(NO_FIRST_PERSON, on || undefined);
  ui.set({ fpBlocked: on });
  return on;
}

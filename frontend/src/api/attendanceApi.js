// ============================================================
//  📅 14일 연속 출석 보상 API (회원만) — backend attendance/AttendanceController
// ============================================================
import { call } from './v1.js';

export const attendanceApi = {
  // GET /me/attendance → { today, day(오늘 받을 · 받은 칸 1~14), claimedToday, stamped(도장 찍힌 칸 수),
  //                        days: [{ day, coins, items: [{ id, name }], hair(미용실 머리 하나), title, big(3 · 7 · 10 · 14일째) }] }
  view: () => call('GET', '/me/attendance'),
  // POST /me/attendance/claim → 위와 같고 + claimed { day, coins, items, title, swapped(이미 있어 냥으로 바꾼 개수) } (오늘 이미 받았으면 null) + coinBalance
  claim: () => call('POST', '/me/attendance/claim'),
};

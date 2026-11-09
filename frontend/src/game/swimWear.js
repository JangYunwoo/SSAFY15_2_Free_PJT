// ============================================================
//  🏊 수영복 갈아입기 (강원 아일랜드 수영장 물가 · 카바나 탈의실)
//  - 수영복은 평소 옷처럼 어디서든 입음 · 일상복으로는 수영장 물에 못 들어감
//  - 물가 E: 수영복을 입었으면 바로 물속 / 수영복이 있으면 자동으로 갈아입고 물속 (수영장 데크를 벗어나면 원래 옷)
//           / 없으면 "수영복이 필요해요"
//  - 탈의실 E: 평소 옷 → 수영복 (그대로 돌아다님) · 수영복 → 갈아입기 전 옷
//  - 고른 수영복 = 마지막에 사거나 입은 수영복 · 갈아입기 전 옷 · 자동으로 갈아입었는지는 이 기기에 주민마다 기억
//  - 옷은 서버에 한 부위씩 입힘 (다른 주민 화면에도 수영복 차림이 보임)
// ============================================================
import { pickSwimsuit, swimBackOf, swimRestoreSteps, swimReady, CUSTOM_ITEMS } from '../data/customization.js';

const memoKey = (playerId) => `seoulisland.swim.${playerId}`;
export function loadSwimMemo(playerId, storage = globalThis.localStorage) {
  try { return JSON.parse(storage?.getItem(memoKey(playerId)) || '{}') || {}; } catch { return {}; }
}
export function saveSwimMemo(playerId, memo, storage = globalThis.localStorage) {
  try { storage?.setItem(memoKey(playerId), JSON.stringify(memo)); } catch { /* 저장 못 해도 이번 판은 그대로 */ }
}

// 갈아입을 계획: { action: 'none' | 'need' | 'wear' | 'restore', steps: [[부위, id]], swimId, back }
//  intent 'swim' (물가 · 탈의실에서 수영복으로) · 'back' (탈의실에서 평소 옷으로)
export function swimPlan(look, inventory, memo, intent) {
  if (intent === 'back') {
    if (!swimReady(look)) return { action: 'none', steps: [] };
    if (!memo.back) return { action: 'unknown', steps: [] };
    return { action: 'restore', steps: swimRestoreSteps(memo.back) };
  }
  if (swimReady(look)) return { action: 'none', steps: [] };
  const swimId = pickSwimsuit(inventory, look?.gender, memo.preferred);
  if (!swimId) return { action: 'need', steps: [] };
  return { action: 'wear', swimId, steps: [[CUSTOM_ITEMS[swimId].slot, swimId]], back: swimBackOf(look, swimId) };
}

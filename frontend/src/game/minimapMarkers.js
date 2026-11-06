// 작은 지도 표식 계산 (순수 함수 — engine.js drawMinimap 이 씀 · node --test 로 검사)
//  - 지금 편지: ❗ 가 펼칠 편지와 같은 것 (letterQuest.js itemToOpen) · 그 편지의 [길 안내] 종류
//  - 가장자리 화살표: 목적지가 동그란 작은 지도 밖이면 원 안쪽 가장자리에서 그쪽을 가리킴
import { itemToOpen, questItems } from './letterQuest.js';

// 지도에 찍을 곳이 없는 편지 종류 (차 그리기 창만 엶)
export const LETTER_GOAL_NO_PLACE = Object.freeze(['garage_draw']);

/** 지금 편지 (❗ 와 같은 고르기) · 지도에 찍을 곳이 있는 종류면 그 편지, 아니면 null */
export function currentLetterGoal(letters = [], seen = []) {
  const letter = itemToOpen(questItems(letters), Array.isArray(seen) ? seen : []);
  if (!letter?.action || LETTER_GOAL_NO_PLACE.includes(letter.action)) return null;
  return letter;
}

/**
 * 원(가운데 cx, cy · 반지름 r) 밖에 있는 점(tx, ty)을 가리키는 가장자리 화살표 자리.
 * 점이 원 안(또는 가장자리)에 있으면 null · angle 은 화살표가 가리키는 방향 (라디안, canvas 좌표)
 */
export function minimapEdgeArrow(cx, cy, r, tx, ty) {
  const dx = tx - cx, dy = ty - cy, d = Math.hypot(dx, dy);
  if (!Number.isFinite(d) || d <= r) return null;
  const angle = Math.atan2(dy, dx);
  return { x: cx + Math.cos(angle) * r, y: cy + Math.sin(angle) * r, angle };
}

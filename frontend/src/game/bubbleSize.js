// ============================================================
//  💬 머리 위 말풍선 크기 (폰 설정): 보통 · 크게 · 아주 크게 · 더 크게 · 최대
//  값은 prefs(BUBBLE_SIZE) → 회원은 서버 프로필 settings 에 같이 저장. 기본은 보통
//  화면에는 CSS 변수 --bubble-scale 로 (style.css .nbubble)
// ============================================================
import { prefs } from './prefs.js';

export const BUBBLE_SIZE = 'bubbleSize';
export const BUBBLE_SIZES = [
  { id: 'normal', scale: 1 },
  { id: 'large', scale: 1.3 },
  { id: 'xlarge', scale: 1.6 },
  { id: 'xxlarge', scale: 2 },
  { id: 'max', scale: 2.5 },
];

const find = (id) => BUBBLE_SIZES.find((s) => s.id === id);
export const bubbleSize = () => (find(prefs.get(BUBBLE_SIZE)) ? prefs.get(BUBBLE_SIZE) : 'normal');
export const bubbleScale = () => find(bubbleSize()).scale;

export function applyBubbleSize(root = globalThis.document?.documentElement) {
  root?.style?.setProperty('--bubble-scale', String(bubbleScale()));
}

export function setBubbleSize(id) {
  if (!find(id)) return bubbleSize();
  prefs.set(BUBBLE_SIZE, id === 'normal' ? undefined : id);
  applyBubbleSize();
  return bubbleSize();
}

// 로그인 · 로그아웃으로 settings 가 통째로 바뀌어도 화면이 따라오게
prefs.subscribe(() => applyBubbleSize());
applyBubbleSize();

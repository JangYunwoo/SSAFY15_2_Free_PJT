// ============================================================
//  💬 채팅창 글씨 크기 (폰 설정): 보통 · 크게 · 아주 크게
//  값은 prefs(CHAT_FONT_SIZE) → 회원은 서버 프로필 settings 에 같이 저장. 기본은 보통
//  화면에는 CSS 변수 --chat-font-scale 로 (style.css #chatBox) · 말풍선 크기(bubbleSize.js)와 같은 방식
// ============================================================
import { prefs } from './prefs.js';

export const CHAT_FONT_SIZE = 'chatFontSize';
export const CHAT_FONT_SIZES = [
  { id: 'normal', scale: 1 },
  { id: 'large', scale: 1.25 },
  { id: 'xlarge', scale: 1.5 },
];

const find = (id) => CHAT_FONT_SIZES.find((s) => s.id === id);
export const chatFontSize = () => (find(prefs.get(CHAT_FONT_SIZE)) ? prefs.get(CHAT_FONT_SIZE) : 'normal');
export const chatFontScale = () => find(chatFontSize()).scale;

export function applyChatFontSize(root = globalThis.document?.documentElement) {
  root?.style?.setProperty('--chat-font-scale', String(chatFontScale()));
}

export function setChatFontSize(id) {
  if (!find(id)) return chatFontSize();
  prefs.set(CHAT_FONT_SIZE, id === 'normal' ? undefined : id);
  applyChatFontSize();
  return chatFontSize();
}

// 로그인 · 로그아웃으로 settings 가 통째로 바뀌어도 화면이 따라오게
prefs.subscribe(() => applyChatFontSize());
applyChatFontSize();

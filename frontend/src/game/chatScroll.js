// 섬 채팅 기록 스크롤: 맨 아래 근처(이 px 안)에 있을 때만 새 말을 따라 내려간다. 위 기록을 읽는 중이면 그대로 둔다
export const CHAT_STICK_PX = 40;

export function nearBottom({ scrollHeight, scrollTop, clientHeight }, px = CHAT_STICK_PX) {
  return scrollHeight - scrollTop - clientHeight < px;
}

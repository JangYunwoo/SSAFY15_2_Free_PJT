export const CHAT_IDLE_MS = 5000;
export const CHAT_FADE_MS = 400;
export const CHAT_PREVIEW_LINES = 8;

/** 닫힌 채팅은 마지막 수신 후 5초 유지하고 0.4초 동안 사라진다. 기록은 변경하지 않는다. */
export function chatPreview(chat, now) {
  const fresh = chat.filter(line => !line.old && Number.isFinite(line.got));
  if (!fresh.length) return { lines: [], fading: false, nextAt: null };
  const latest = Math.max(...fresh.map(line => line.got));
  const fadeAt = latest + CHAT_IDLE_MS, endAt = fadeAt + CHAT_FADE_MS;
  if (now >= endAt) return { lines: [], fading: false, nextAt: null };
  return {
    // 이미 사라진 오래된 대화가 다음 메시지 때문에 다시 나타나지 않는다.
    lines: fresh.filter(line => latest - line.got < CHAT_IDLE_MS).slice(-CHAT_PREVIEW_LINES),
    fading: now >= fadeAt,
    nextAt: now < fadeAt ? fadeAt : endAt,
  };
}

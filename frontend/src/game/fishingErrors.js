// 낚시 오류 → 화면 문구 (2026-11-10 핫픽스).
// 서버 오류 원문은 그대로 보여 주지 않는다. 기록 · 검증 문제는 "연결 문제"로만 안내하고, 진짜 사유는 서버 로그에만 남는다.
// 실제 쉬어가기(FISH_PACE_COOLDOWN)만 쉬어야 한다는 안내와 다시 낚을 수 있는 시각을 따로 보여 준다.

export const FISHING_LOST_TEXT = '연결이 끊겨 이번 낚시를 이어갈 수 없어요. 다시 던져 주세요.';
export const FISHING_CHECKING_TEXT = '물고기를 확인하고 있어요…';
export const FISHING_RECONNECTING_TEXT = '낚시 연결을 확인하고 있어요. 잠시만 기다려 주세요.';

// 이 코드들은 매크로 판정이 아니다 — 연결이 끊긴 것으로만 안내한다
const LOST_CODES = new Set(['FISH_CAST_INVALID', 'FISH_CAST_NOT_FOUND', 'FISH_CHALLENGE_INVALID', 'FISH_HOOK_INVALID']);
// 같은 요청을 잠시 뒤 다시 보내면 풀릴 수 있는 것 (연결 · 서버 일시 오류 · 서버 시계 차이로 조금 이른 끌어올리기)
const RETRY_CODES = new Set(['NETWORK', 'FISH_CAST_INVALID', 'FISH_CAST_NOT_FOUND']);

export function isRetryableFishingError(error) {
  if (!error?.code) return false;
  if (RETRY_CODES.has(error.code)) return true;
  return error.status === 0 || error.status === 408 || error.status >= 500;
}

const clock = (iso) => {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return null;
  return `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
};

export function fishingErrorText(error) {
  if (!error) return FISHING_LOST_TEXT;
  if (!error.code) return error.message || FISHING_LOST_TEXT; // 화면이 만든 안내 (서버 응답 아님)
  if (error.code === 'FISH_PACE_COOLDOWN') {
    const at = clock(error.details?.retryAt);
    return at ? `잠깐 쉬어 가요. ${at}부터 다시 낚시할 수 있어요.` : '잠깐 쉬어 가요. 조금 뒤에 다시 낚시할 수 있어요.';
  }
  if (LOST_CODES.has(error.code) || !error.code.startsWith('FISH_') || isRetryableFishingError(error)) return FISHING_LOST_TEXT;
  return error.message || FISHING_LOST_TEXT; // 너무 일찍 · 늦게 당김 같은 낚시 결과 안내
}

/** 같은 요청을 몇 번 다시 보낸다. 다시 보내기 전에 onRetry(시도 번호). 다시 보낼 수 없는 오류 · stillValid() 가 거짓이면 그대로 던진다 */
export async function retryFishing(send, { delays = [700, 1500, 3000], onRetry = () => {}, stillValid = () => true, sleep } = {}) {
  const pause = sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  for (let attempt = 0; ; attempt++) {
    try {
      return await send();
    } catch (error) {
      if (attempt >= delays.length || !isRetryableFishingError(error) || !stillValid()) throw error;
      onRetry(attempt + 1);
      await pause(delays[attempt]);
      if (!stillValid()) throw error;
    }
  }
}

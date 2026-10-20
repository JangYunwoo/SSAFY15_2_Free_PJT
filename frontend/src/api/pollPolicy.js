// 생성 작업 상태 조회 간격 (generationApi.watchJob 이 씀). 브라우저·Vite 의존이 없어 node --test 로 검사한다.

/**
 * 다음 상태 조회까지 기다릴 시간 (9/12 동시 접속: 폴링 줄이기).
 *
 * - 대기열(QUEUED)에서는 앞 사람이 끝나야 바뀐다. 3초에서 시작해 1.5배씩 늘려 최대 10초.
 * - 실행 중에는 진행률이 바뀌므로 2초에서 시작해 같은 방식으로 늘린다. 상태가 바뀌면 다시 짧게.
 * - 탭이 안 보이면 볼 사람이 없으니 15초.
 * - 서버가 429·503 으로 "언제 다시 오라"고 하면 그 말을 따른다.
 * 예전에는 2초 고정이라 사용자 50명이면 대기열이 길어질수록 초당 25번씩 같은 답을 받아 갔다.
 */
export function nextPollDelay(status, sameCount, { hidden = false, retryAfterSeconds } = {}) {
  if (retryAfterSeconds > 0) return retryAfterSeconds * 1000;
  if (hidden) return 15000;
  const base = status === 'QUEUED' ? 3000 : 2000;
  return Math.min(10000, Math.round(base * 1.5 ** Math.min(sameCount, 6)));
}

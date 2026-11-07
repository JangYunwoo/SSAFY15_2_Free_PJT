/**
 * 서버 원장이 확인한 필수 활동을 스케줄러 작업으로 바꾼다.
 * 면허를 먼저 따야 이후 자동차 이동도 자연스럽게 이어지고, 그 다음 실제 미니게임 한 판을 한다.
 */
export function requiredActivityTask(status, priority = 4) {
  if (!status || status.complete === true) return null;
  if (status.drivingLicense !== true) return {
    kind: 'story_obj', priority, key: 'required:driving-license', source: 'required', maxAttempts: 3,
    args: { act: 'REQUIRED', objective: { code: 'REQUIRED_DRIVING_LICENSE', kind: 'DRIVING_LICENSE', title: '운전면허 취득' } },
    why: '모든 에이전트 운전면허 필수',
  };
  if (status.gamePlayed !== true) return {
    kind: 'minigame', priority, key: 'required:first-game', source: 'required', maxAttempts: 3,
    why: '모든 에이전트 게임 플레이 필수',
  };
  return null;
}

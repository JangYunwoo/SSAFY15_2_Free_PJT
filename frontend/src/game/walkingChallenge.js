// 3단계 두 발 레이스 경로 · 서버 StoryProgressionService.WALKING_CHALLENGE 와 같은 좌표·반경
// x·z 는 각 장소 출입구 앞 (길 안내 목적지) · r 는 그 둘레 체크인 원 (원 안에 들어가면 자동 체크인)
export const WALKING_CHALLENGE_ROUTE = Object.freeze([
  { code: 'WALKING_START', name: '광화문광장 출발점', shortName: '광화문광장', x: 1, z: -10.5, r: 9 },
  { code: 'WALKING_WORLDCUP', name: '서울월드컵경기장 체크포인트', shortName: '월드컵경기장', x: -47, z: -33.5, r: 9 },
  { code: 'WALKING_EUNPYEONG', name: '경복궁 광화문 체크포인트', shortName: '경복궁', x: 1, z: -24, r: 8 }, // 은평한옥마을 → 북악 팔각정 → 2026-10-30 팔각정을 지우며 경복궁 광화문 앞으로 (단계 코드는 그대로 · 서버 진행 기록 호환)
  { code: 'COMPLETE_WALKING_CHALLENGE', name: '부릉부릉 자동차 매장 결승점', shortName: '자동차 매장', x: 57.6, z: -86.3, r: 6 },
]);

const completedCodes = (steps = []) => new Set(steps.map((step) => step.stepCode));

export function walkingChallengeTarget(steps) {
  const done = completedCodes(steps);
  return WALKING_CHALLENGE_ROUTE.find((checkpoint) => !done.has(checkpoint.code)) || null;
}

export function insideWalkingCheckpoint(checkpoint, x, z) {
  return !!checkpoint && Math.hypot(x - checkpoint.x, z - checkpoint.z) <= checkpoint.r;
}

export function walkingChallengeChecklist(steps) {
  const done = completedCodes(steps);
  const target = walkingChallengeTarget(steps);
  return WALKING_CHALLENGE_ROUTE.map((checkpoint, index) => ({
    ...checkpoint,
    label: checkpoint.shortName,
    number: index + 1,
    done: done.has(checkpoint.code),
    active: target?.code === checkpoint.code,
  }));
}

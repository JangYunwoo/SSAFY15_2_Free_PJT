export const WALKING_CHALLENGE_ROUTE = Object.freeze([
  { code: 'WALKING_START', name: '광화문광장 출발점', shortName: '광화문', x: 0.5, z: -3, r: 8 },
  { code: 'WALKING_GYEONGBOK', name: '경복궁 체크포인트', shortName: '경복궁', x: 1, z: -23, r: 10 },
  { code: 'WALKING_GYEONGDONG', name: '경동시장 앞 체크포인트', shortName: '경동시장', x: 37.5, z: -10.9, r: 9 },
  { code: 'WALKING_ROSEPARK', name: '중랑 장미정원 체크포인트', shortName: '장미정원', x: 62.3, z: -34, r: 9 },
  { code: 'COMPLETE_WALKING_CHALLENGE', name: '자동차 매장 결승점', shortName: '자동차 매장', x: 58.385, z: -63.47, r: 8 },
]);

const completedCodes = (steps = []) => new Set(steps.map((step) => step.stepCode));

export function walkingChallengeTarget(steps) {
  const done = completedCodes(steps);
  return WALKING_CHALLENGE_ROUTE.find((checkpoint) => !done.has(checkpoint.code)) || null;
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

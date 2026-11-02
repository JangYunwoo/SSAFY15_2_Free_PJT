// 3단계 두 발 레이스 경로 · 서버 StoryProgressionService.WALKING_CHALLENGE 와 같은 좌표·반경
// x·z 는 각 장소 앞 잔디 (길 안내 목적지) · r 는 그 둘레 체크인 원 (원 안에 들어가면 자동 체크인)
//  바닥의 노란 큰 원 = 반경 r · 원에 발이 닿으면 통과 (서버는 위치 지연만큼 WALKING_EDGE_SLACK 더 넓게 봄)
// 1101 #11: 서울 7개 스팟을 시계방향(동 → 남 → 서 → 북)으로 돌고 부릉부릉 자동차 매장 길음점에서 끝
export const WALKING_CHALLENGE_ROUTE = Object.freeze([
  { code: 'WALKING_ROSEPARK', name: '중랑장미공원 체크포인트', shortName: '중랑장미공원', x: 101, z: -50, r: 8 },
  { code: 'WALKING_GWANGJIN', name: '천호대교 · 광진 체크포인트', shortName: '천호 · 광진', x: 94.5, z: 25, r: 8 },
  { code: 'WALKING_SEONGSU', name: '성수대교 체크포인트', shortName: '성수대교', x: 74, z: 25, r: 8 },
  { code: 'WALKING_YONGSAN', name: '용산 체크포인트', shortName: '용산', x: 22.5, z: 29, r: 8 },
  { code: 'WALKING_MAPO', name: '마포 체크포인트', shortName: '마포', x: -44.5, z: 18, r: 8 },
  { code: 'WALKING_WORLDCUP', name: '서울월드컵경기장 · 은평 체크포인트', shortName: '월드컵경기장 · 은평', x: -47, z: -32, r: 8 },
  { code: 'WALKING_NORTH_GREEN', name: '강북 남쪽 녹지 체크포인트', shortName: '강북 녹지', x: 1, z: -48, r: 8 },
  { code: 'COMPLETE_WALKING_CHALLENGE', name: '부릉부릉 자동차 매장 길음점 결승점', shortName: '자동차 매장 길음점', x: 57.6, z: -86.3, r: 6 },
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

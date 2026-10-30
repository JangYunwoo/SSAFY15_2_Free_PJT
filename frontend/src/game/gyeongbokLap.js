export const GYEONGBOK_LAP_CHECKPOINTS = Object.freeze([
  { code: 'GYEONGBOK_LAP_START', label: '광화문 앞', x: 0.5, z: -7.2, radius: 2.6 },
  { code: 'GYEONGBOK_LAP_WEST', label: '경복궁 서쪽', x: -7.2, z: -15, radius: 2.8 },
  { code: 'GYEONGBOK_LAP_NORTH', label: '경복궁 북쪽', x: 0.5, z: -23.2, radius: 2.8 },
  { code: 'GYEONGBOK_LAP_EAST', label: '경복궁 동쪽', x: 7.8, z: -15, radius: 2.8 },
  { code: 'GYEONGBOK_LAP_FINISH', label: '광화문 앞 도착', x: 0.5, z: -7.2, radius: 2.6 },
]);

// 체크포인트 사이를 궁궐 담장 바깥 모서리로 잇는다.
// A*가 모든 체크포인트를 한 번에 이으면 광장 안에서 앞·뒤 화살표가 겹치므로,
// 현재 구간의 모서리만 따라가게 하는 시계방향 안내선이다.
export const GYEONGBOK_LAP_GUIDE_CORNERS = Object.freeze({
  GYEONGBOK_LAP_START: Object.freeze([{ x: -7.2, z: -7.2 }, { x: 0.5, z: -7.2 }]),
  GYEONGBOK_LAP_WEST: Object.freeze([{ x: -7.2, z: -7.2 }, { x: -7.2, z: -15 }]),
  GYEONGBOK_LAP_NORTH: Object.freeze([{ x: -7.2, z: -23.2 }, { x: 0.5, z: -23.2 }]),
  GYEONGBOK_LAP_EAST: Object.freeze([{ x: 7.8, z: -23.2 }, { x: 7.8, z: -15 }]),
  GYEONGBOK_LAP_FINISH: Object.freeze([{ x: 7.8, z: -7.2 }, { x: 0.5, z: -7.2 }]),
});

export function gyeongbokLapGuideCorners(checkpoint) {
  return GYEONGBOK_LAP_GUIDE_CORNERS[checkpoint?.code] || [checkpoint];
}

export function insideGyeongbokLapCheckpoint(checkpoint, x, z) {
  return Math.hypot(x - checkpoint.x, z - checkpoint.z) <= checkpoint.radius;
}

export function gyeongbokLapIndex(completedSteps = []) {
  const completed = new Set(completedSteps.map((step) => typeof step === 'string' ? step : step.stepCode));
  return GYEONGBOK_LAP_CHECKPOINTS.findIndex((checkpoint) => !completed.has(checkpoint.code));
}

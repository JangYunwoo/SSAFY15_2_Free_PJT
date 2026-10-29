export const GYEONGBOK_LAP_CHECKPOINTS = Object.freeze([
  { code: 'GYEONGBOK_LAP_START', label: '광화문 앞', x: 0.5, z: -7.2, radius: 2.6 },
  { code: 'GYEONGBOK_LAP_WEST', label: '경복궁 서쪽', x: -7.2, z: -15, radius: 2.8 },
  { code: 'GYEONGBOK_LAP_NORTH', label: '경복궁 북쪽', x: 0.5, z: -23.2, radius: 2.8 },
  { code: 'GYEONGBOK_LAP_EAST', label: '경복궁 동쪽', x: 7.8, z: -15, radius: 2.8 },
  { code: 'GYEONGBOK_LAP_FINISH', label: '광화문 앞 도착', x: 0.5, z: -7.2, radius: 2.6 },
]);

export function insideGyeongbokLapCheckpoint(checkpoint, x, z) {
  return Math.hypot(x - checkpoint.x, z - checkpoint.z) <= checkpoint.radius;
}

export function gyeongbokLapIndex(completedSteps = []) {
  const completed = new Set(completedSteps.map((step) => typeof step === 'string' ? step : step.stepCode));
  return GYEONGBOK_LAP_CHECKPOINTS.findIndex((checkpoint) => !completed.has(checkpoint.code));
}

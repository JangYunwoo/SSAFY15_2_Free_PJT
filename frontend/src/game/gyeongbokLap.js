import { remainingCorners } from './navigation.js';

// 경복궁 시계방향 한 바퀴 (1장 TOUR_GWANGHWAMUN · docs/1101todo리스트.md #3)
//  궁궐 담장 바로 바깥 잔디 고리만 돈다: 정문 왼쪽 → 서쪽 담 → 북서 모서리 → 북동 모서리 → 동쪽 담 → 정문 오른쪽
//  (남 → 서 → 북 → 동, 위에서 보면 시계방향). 광화문광장 · 광장 다리 쪽으로는 나가지 않는다.
//  담장(landmarks.js gyeongbok · 섬 좌표 x −10 ~ 12, z −46 ~ −24)과 남쪽 큰길(z ≈ −21) 사이 잔디 띠 · 서 · 북 · 동 잔디는 담에서 2칸 남짓
//  서버 StoryProgressionService.GYEONGBOK_LAP 와 코드 · 자리가 같아야 한다 (서버 반경은 위치 지연만큼 조금 넓음)
export const GYEONGBOK_LAP_CHECKPOINTS = Object.freeze([
  { code: 'GYEONGBOK_LAP_GATE_WEST', label: '광화문 왼쪽', x: -4.5, z: -22.6, radius: 2.4 },
  { code: 'GYEONGBOK_LAP_WEST_WALL', label: '경복궁 서쪽 담', x: -12.3, z: -35, radius: 2.6 },
  { code: 'GYEONGBOK_LAP_NORTHWEST', label: '경복궁 북서쪽 모서리', x: -12.3, z: -48.2, radius: 2.6 },
  { code: 'GYEONGBOK_LAP_NORTHEAST', label: '경복궁 북동쪽 모서리', x: 14.3, z: -48.2, radius: 2.6 },
  { code: 'GYEONGBOK_LAP_EAST_WALL', label: '경복궁 동쪽 담', x: 14.3, z: -35, radius: 2.6 },
  { code: 'GYEONGBOK_LAP_GATE_EAST', label: '광화문 오른쪽 도착', x: 6.5, z: -22.6, radius: 2.4 },
]);

// 담장 바깥 모서리 (안내선이 모서리를 돌아 담을 따라가게)
const SOUTHWEST = Object.freeze({ x: -12.3, z: -22.6 });
const SOUTHEAST = Object.freeze({ x: 14.3, z: -22.6 });

// 체크포인트 사이를 궁궐 담장 바깥 모서리로 잇는다.
// A*가 모든 체크포인트를 한 번에 이으면 앞·뒤 화살표가 겹치므로, 현재 구간의 모서리만 따라가게 하는 시계방향 안내선이다.
export const GYEONGBOK_LAP_GUIDE_CORNERS = Object.freeze({
  GYEONGBOK_LAP_GATE_WEST: Object.freeze([{ x: -4.5, z: -22.6 }]),
  GYEONGBOK_LAP_WEST_WALL: Object.freeze([SOUTHWEST, { x: -12.3, z: -35 }]),
  GYEONGBOK_LAP_NORTHWEST: Object.freeze([{ x: -12.3, z: -48.2 }]),
  GYEONGBOK_LAP_NORTHEAST: Object.freeze([{ x: 14.3, z: -48.2 }]),
  GYEONGBOK_LAP_EAST_WALL: Object.freeze([{ x: 14.3, z: -35 }]),
  GYEONGBOK_LAP_GATE_EAST: Object.freeze([SOUTHEAST, { x: 6.5, z: -22.6 }]),
});

/** 김싸피가 한 바퀴를 기다리는 자리: 광화문 바로 앞 잔디 (광장 · 큰길이 아님) */
export const GYEONGBOK_LAP_GUIDE_WAIT = Object.freeze({ x: 1, z: -22.4 });

export function gyeongbokLapGuideCorners(checkpoint) {
  return GYEONGBOK_LAP_GUIDE_CORNERS[checkpoint?.code] || [checkpoint];
}

export function gyeongbokLapPath(start, checkpoint, snap, route) {
  let from = start;
  const path = [from];
  for (const corner of remainingCorners(start, gyeongbokLapGuideCorners(checkpoint), checkpoint)) {
    const target = snap(corner);
    if (!target) return null;
    const segment = route(from, target);
    if (!segment?.length) return null;
    path.push(...segment.slice(1));
    from = segment.at(-1);
  }
  return path.length > 1 && insideGyeongbokLapCheckpoint(checkpoint, from.x, from.z) ? path : null;
}

export function insideGyeongbokLapCheckpoint(checkpoint, x, z) {
  return Math.hypot(x - checkpoint.x, z - checkpoint.z) <= checkpoint.radius;
}

export function gyeongbokLapIndex(completedSteps = []) {
  const completed = new Set(completedSteps.map((step) => typeof step === 'string' ? step : step.stepCode));
  return GYEONGBOK_LAP_CHECKPOINTS.findIndex((checkpoint) => !completed.has(checkpoint.code));
}

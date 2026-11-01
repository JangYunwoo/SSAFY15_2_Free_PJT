// 6장 "석촌호수 러버덕 한 번 보기" 관람 자리 (docs/1101todo리스트.md #16)
//  러버덕(동호) 정면 남쪽 호숫가 가로등 옆 산책로에 바닥 큰 원을 두고, 걸어서 원 안에 들어오면 러버덕을 본 것으로 친다.
//  길 안내 목적지도 이 자리. x·z 는 섬 좌표 (석촌호수 부지 가운데 + 동호 남쪽 물가 바깥 산책로).
import { LANDMARKS, SEOKCHON_LAKES, seokchonLakePoint } from './seoulMap.js';

const DUCK_LAKE = SEOKCHON_LAKES[1];
/** 동호 둘레 각 (π/2 = 남쪽 물가, 가로등 자리) · 물가 바깥 배율 (1 = 물가, 산책로는 1~1.12) */
const VIEW_ANGLE = 1.45, VIEW_SCALE = 1.08;

function spot() {
  const site = LANDMARKS.find((l) => l.id === 'seokchon');
  if (!site) return null;
  const [x, z] = seokchonLakePoint(DUCK_LAKE, VIEW_ANGLE, VIEW_SCALE);
  return Object.freeze({ code: 'RUBBER_DUCK_VIEW', name: '석촌호수 러버덕 관람 자리', x: site.x + x, z: site.z + z, r: 1.8 });
}

export const RUBBER_DUCK_SPOT = spot();

/** 지금 단계가 러버덕 관람(6장 CLUE_JAMSIL · EXPLORE_FINAL_LANDMARK)인가 */
export function rubberDuckStep(snapshot) {
  return snapshot?.status === 'ACTIVE' && snapshot.currentChapter === 6
    && ['CLUE_JAMSIL', 'EXPLORE_FINAL_LANDMARK'].includes(snapshot.currentStep);
}

export function insideRubberDuckSpot(x, z, target = RUBBER_DUCK_SPOT) {
  return !!target && Math.hypot(x - target.x, z - target.z) <= target.r;
}

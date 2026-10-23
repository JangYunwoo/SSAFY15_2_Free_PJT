import { buildCourse, COURSE_DEFS, ROAD_RACE_RULES } from './roadRaceCourse.js';

// ============================================================
//  도로 레이스 방 (같이 달리기) 서버 판정용 코스 기하
//  - 코스 꺾은선은 프런트가 지도 길찾기로 만든다(buildCourse). 서버는 길찾기를 하지 않고 이 점만 쓴다
//    → shared/road-race-samples.json (scripts/export-road-race-samples.mjs)
//  - tests/roadRoom.test.js 가 이 파일 = 지금 지도 · 코스 기하인지 검사 (카트 kart-track-samples 와 같은 방식)
// ============================================================

const r3 = (v) => Math.round(v * 1000) / 1000;

export function roadRaceSamples(map) {
  const courses = {};
  for (const def of COURSE_DEFS) {
    const c = buildCourse(map, def);
    courses[def.id] = {
      n: c.points.length,
      pts: c.points.map((p) => [r3(p.x), r3(p.z)]),
      checkpoints: c.checkpoints.map((cp) => cp.index), // 마지막 = 결승
      start: [r3(c.start.x), r3(c.start.z), r3(c.start.heading)],
      timeLimit: def.timeLimit,
      turbo: def.turbo !== false,
    };
  }
  return { version: 1, rules: { corridor: ROAD_RACE_RULES.corridor, maxWorldSpeed: ROAD_RACE_RULES.maxWorldSpeed, countdown: ROAD_RACE_RULES.countdown }, courses };
}

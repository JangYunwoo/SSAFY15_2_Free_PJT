import test from 'node:test';
import assert from 'node:assert/strict';
import { COURSE, COURSE_LEN, ROAD_W, S_W, SLOPE, SLOPE_STOP_Z, CROSS, PARKING, YARD, onCourse, slopeHeight } from '../src/game/licenseYard.js';

test('tree clearance covers the driving course, entrance and parking without covering the garden', () => {
  for (const [x, z] of COURSE) assert.ok(onCourse(x, z, 0.5), `${x},${z}`);
  assert.ok(onCourse(CROSS.entryX + 0.4, CROSS.z, 0.5));
  assert.ok(onCourse(PARKING.x0 - 0.4, PARKING.zs[1], 0.5));
  assert.ok(!onCourse(40, -104, 0.5));
  assert.ok(!onCourse(38, -118, 0.5));
});

// 게임 차 (car.js 기본 템플릿 × ACTOR): 폭 0.75 · 길이 1.3칸 · 천천히 돌 때 회전 반경 약 1.2칸
const CAR_W = 0.75, MIN_TURN_R = 1.2;

test('장내기능시험 코스: 한 바퀴로 이어지고 마당 안 · 도로 폭은 차 폭의 두 배 넘게', () => {
  const [x0, z0] = COURSE[0], [x1, z1] = COURSE[COURSE.length - 1];
  assert.ok(Math.hypot(x1 - x0, z1 - z0) < 0.01, '끝이 출발점으로 돌아옴');
  assert.ok(COURSE_LEN > 80, '한 바퀴 80칸 넘게');
  for (const [x, z] of COURSE) assert.ok(x > YARD.x0 && x < YARD.x1 && z > YARD.z0 && z < YARD.z1, `${x},${z}`);
  assert.ok(ROAD_W >= CAR_W * 2.5 && S_W >= CAR_W * 2.4);
});

test('굽은 곳은 차가 천천히 돌 수 있는 반경보다 큼', () => {
  // 세 점으로 잰 굽이 반경 (점 간격 약 0.25칸 · 이웃 2칸 떨어진 점으로)
  let minR = Infinity;
  for (let i = 4; i < COURSE.length - 4; i++) {
    const [ax, az] = COURSE[i - 4], [bx, bz] = COURSE[i], [cx, cz] = COURSE[i + 4];
    const cross = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
    if (Math.abs(cross) < 1e-6) continue;
    const a = Math.hypot(bx - cx, bz - cz), b = Math.hypot(ax - cx, az - cz), c = Math.hypot(ax - bx, az - bz);
    minR = Math.min(minR, (a * b * c) / (2 * Math.abs(cross)));
  }
  assert.ok(minR >= MIN_TURN_R, `가장 급한 굽이 반경 ${minR.toFixed(2)}`);
});

test('코스 · 교차로 · 입구 · 주차 칸은 차도 속도 · 화단은 아님 · 경사로는 꼭대기에서 가장 높음', () => {
  for (const [x, z] of COURSE.filter((_, i) => i % 10 === 0)) assert.ok(onCourse(x, z), `${x},${z}`);
  assert.ok(onCourse(CROSS.x, CROSS.z) && onCourse(CROSS.entryX - 0.3, CROSS.z), '교차로 · 입구');
  for (const z of PARKING.zs) assert.ok(onCourse((PARKING.x0 + PARKING.x1) / 2, z), `주차 칸 ${z}`);
  assert.ok(!onCourse(40, -104) && !onCourse(38, -118), '가운데 화단');
  assert.equal(slopeHeight(SLOPE.x, SLOPE_STOP_Z), SLOPE.h);
  assert.equal(slopeHeight(SLOPE.x, SLOPE.z0 + 0.5), null, '경사로 밖은 땅 높이');
  assert.ok(slopeHeight(SLOPE.x, SLOPE.z0 - 1) > 0 && slopeHeight(SLOPE.x, SLOPE.z0 - 1) < SLOPE.h);
});

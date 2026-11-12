import test from 'node:test';
import assert from 'node:assert/strict';
import { COURSE, COURSE_LEN, ROAD_W, S_W, STOP_SIGN, CROSS, PARKING, YARD, FORK, FORK_W, ISLAND, CROSSWALKS, onCourse, onIsland, courseNearest, pointWidth } from '../src/game/licenseYard.js';
import { LANDMARK_SITES } from '../src/data/landmarkSites.js';
import ROADS from '../src/data/roads.json' with {type:'json'};

test('license entrance has no diagonal generated road to the outer street',()=>{
  assert(!LANDMARK_SITES.license.carDoor);
  assert(!ROADS.roads.some(r=>r.name==='연결로 (출입구 license)'));
});

test('S bend joins the preceding and following course without a sharp tangent change',()=>{
  const start=COURSE.findIndex(p=>p[3]==='s'),end=COURSE.findLastIndex(p=>p[3]==='s');
  for(const i of [start-1,end]){
    const a=COURSE[i-1],b=COURSE[i],c=COURSE[i+1];
    const u=[b[0]-a[0],b[1]-a[1]],v=[c[0]-b[0],c[1]-b[1]];
    const angle=Math.acos(Math.max(-1,Math.min(1,(u[0]*v[0]+u[1]*v[1])/(Math.hypot(...u)*Math.hypot(...v)))));
    assert(angle<.12,`S bend connection angle ${angle}`);
  }
});

test('S bend narrows gradually without abrupt road-edge shoulders at either end',()=>{
  const start=COURSE.findIndex(p=>p[3]==='s'),end=COURSE.findLastIndex(p=>p[3]==='s');
  assert(Math.abs(pointWidth(start)-ROAD_W)<.03);
  assert.equal(pointWidth(end),ROAD_W);
  assert.equal(pointWidth(Math.floor((start+end)/2)),S_W);
  for(let i=start;i<=end+1;i++)assert(Math.abs(pointWidth(i)-pointWidth(i-1))<.1);
});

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

test('코스 · 교차로 · 입구 · 주차 칸은 차도 속도 · 화단은 아님 · 일시정지 선은 평지 코스 위', () => {
  for (const [x, z] of COURSE.filter((_, i) => i % 10 === 0)) assert.ok(onCourse(x, z) || onIsland(x, z), `${x},${z}`);
  assert.ok(onCourse(CROSS.x, CROSS.z) && onCourse(CROSS.entryX - 0.3, CROSS.z), '교차로 · 입구');
  for (const z of PARKING.zs) assert.ok(onCourse((PARKING.x0 + PARKING.x1) / 2, z), `주차 칸 ${z}`);
  assert.ok(!onCourse(40, -104) && !onCourse(38, -118), '가운데 화단');
  assert.ok(courseNearest(STOP_SIGN.x, STOP_SIGN.z).d < 0.05, '일시정지 선은 코스 가운데 선 위');
});

// Value: protects=1102 fork lanes on both sides of the island are drivable road while the island itself is not; fails_when=the widened fork or island geometry drifts so a lane falls off the course or the island counts as road; why_new=new direction-call event; seam=pure geometry; no_claim=rendering
test('갈림길: 가운데 섬 양옆 길은 차 폭보다 넉넉한 코스 · 섬 위는 코스 아님 · 횡단보도는 코스 가운데 선 위', () => {
  const zc = (ISLAND.z0 + ISLAND.z1) / 2, lane = (FORK_W / 2 - ISLAND.hw);
  assert.ok(lane >= CAR_W * 1.8, `한쪽 길 폭 ${lane}`);
  for (const side of [-1, 1]) for (const z of [ISLAND.z0, zc, ISLAND.z1]) assert.ok(onCourse(FORK.x + side * (ISLAND.hw + lane / 2), z), `${side} ${z}`);
  assert.ok(!onCourse(ISLAND.x, zc) && onIsland(ISLAND.x, zc));
  assert.ok(onCourse(ISLAND.x, zc, 0.5), '나무 비우기(여유 있는 검사)에는 섬도 코스로');
  for (const c of Object.values(CROSSWALKS)) assert.ok(courseNearest(c.x, c.z).d < 0.05, `${c.x},${c.z}`);
});

import { ROAD_RACE_RULES, projectCourse } from './roadRaceCourse.js';

// ============================================================
//  서울섬 도로 레이스 판정 (16단계 · 순수 · DOM/three 없음)
//  - 체크포인트는 순서대로만: 다음 체크포인트 반경 안에 들어가야 인정. 앞 번호로 건너뛰면 '순서 위반' 경고만
//  - 진행 추적은 지난 위치 근처 구간만 찾음(projectCourse hint) → 코스 다른 부분으로 가로지르면 코스 이탈
//  - 코스 이탈: 중심선에서 corridor 밖. offCourseSeconds 동안 못 돌아오면 마지막 체크포인트로 복귀(+벌점)
//  - 순간이동: 한 프레임 이동이 최고 속도로 갈 수 있는 거리보다 길면 경기 무효 (택시·지도 이동·좌표 조작)
//  - 시간 제한 넘기면 미완주. 기록 시간 = 달린 시간 + 복귀 벌점
//  결과(result)는 서버 POST /api/v1/road-races 요청의 재료. 서버가 같은 규칙(체크포인트 수·구간 최소 시간)을 다시 검사
// ============================================================

export class RoadRaceJudge {
  constructor(course, { rules = ROAD_RACE_RULES } = {}) {
    this.course = course; this.rules = rules;
    this.state = 'ready'; this.done = false;
    this.next = 0; this.splits = []; this.returns = 0; this.offTime = 0; this.offCourse = false; this.offTotal = 0;
    this.elapsed = 0; this.index = 0; this.last = null; this.reason = null; this.wrongWarned = new Set();
  }

  start(pos) {
    this.state = 'racing'; this.last = { x: pos.x, z: pos.z };
    this.index = projectCourse(this.course, pos, null).index;
    return [{ type: 'start' }];
  }

  get penalty() { return this.returns * this.rules.returnPenalty; }
  get time() { return this.elapsed + this.penalty; }
  get timeLeft() { return Math.max(0, this.course.def.timeLimit - this.time); }

  // 마지막으로 인정된 체크포인트(없으면 출발) 자리 → 복귀 자세
  returnPose() {
    const c = this.next > 0 ? this.course.checkpoints[this.next - 1] : null, P = this.course.points;
    const j = c ? c.index : 0, k = Math.min(P.length - 1, j + 3);
    return { x: P[j].x, z: P[j].z, heading: Math.atan2(P[k].x - P[j].x, P[k].z - P[j].z), index: j };
  }

  end(reason) {
    this.done = true; this.state = 'done'; this.reason = reason;
    return { type: reason === 'finish' ? 'finish' : 'dnf', reason, time: this.time };
  }

  // 한 프레임: 위치 · dt(초) → 이벤트 배열
  update(pos, dt) {
    if (this.state !== 'racing') return [];
    const out = [], R = this.rules, course = this.course;
    this.elapsed += dt;
    // 순간이동: 최고 속도 × dt + 여유보다 멀리 움직임
    const step = Math.hypot(pos.x - this.last.x, pos.z - this.last.z);
    this.last = { x: pos.x, z: pos.z };
    if (step > R.maxWorldSpeed * Math.max(dt, 1 / 30) + 2) { out.push({ type: 'teleport', step }); out.push(this.end('teleport')); return out; }
    if (this.time > course.def.timeLimit) { out.push(this.end('timeout')); return out; }
    const pr = projectCourse(course, pos, this.index);
    if (pr.dist <= R.corridor) this.index = pr.index; // 코스 밖에서는 진행 위치를 옮기지 않음 (밖으로 돌아 앞 구간에 붙는 지름길 방지)
    // 코스 이탈 / 복귀
    if (pr.dist > R.corridor) {
      if (!this.offCourse) { this.offCourse = true; out.push({ type: 'offCourse' }); }
      this.offTime += dt; this.offTotal += dt;
      if (this.offTime >= R.offCourseSeconds) {
        const pose = this.returnPose();
        this.returns++; this.offTime = 0; this.offCourse = false; this.index = pose.index; this.last = { x: pose.x, z: pose.z };
        out.push({ type: 'returned', pose, penalty: R.returnPenalty });
      }
      return out;
    }
    if (this.offCourse) { this.offCourse = false; this.offTime = 0; out.push({ type: 'backOnCourse' }); }
    // 체크포인트: 다음 번호만. 그보다 뒤 번호 반경에 먼저 닿으면 순서 위반 경고 (인정 안 함)
    const cps = course.checkpoints, c = cps[this.next];
    const near = (o) => Math.hypot(pos.x - o.x, pos.z - o.z) <= o.r && Math.abs(pr.s - o.s) <= o.r * 2; // 진행도도 그 근처 (돌아 나오는 길 · 출발=결승 고리 구분)
    if (near(c)) {
      this.splits.push(round3(this.time)); this.next++;
      out.push({ type: 'checkpoint', i: c.i, split: round3(this.time), last: this.next === cps.length });
      if (this.next === cps.length) out.push(this.end('finish'));
    } else {
      for (let j = this.next + 1; j < cps.length; j++) {
        const o = cps[j];
        if (near(o) && !this.wrongWarned.has(j)) { this.wrongWarned.add(j); out.push({ type: 'wrongCheckpoint', i: j, expected: this.next }); }
      }
    }
    return out;
  }

  // 그만두기 (차에서 내림 · 다른 곳으로 이동 · 창 닫기)
  abort(reason = 'abandon') { return this.done ? null : this.end(reason); }

  result() {
    const finished = this.reason === 'finish';
    return {
      courseId: this.course.id, finished, reason: this.reason,
      finishTime: finished ? round3(this.time) : null,
      splits: [...this.splits], checkpointCount: this.splits.length, returns: this.returns,
      offCourseTime: round3(this.offTotal),
    };
  }
}
const round3 = (v) => Math.round(v * 1000) / 1000;

// 보상 (서버 RoadRaceRules.reward 와 같은 공식): 완주 = 코스 기본 + 제한 시간보다 빨리 들어온 만큼(초당 1, 기본의 절반까지)
export function roadRaceReward(def, { finished, finishTime }) {
  if (!finished) return 0;
  return def.reward + Math.min(Math.floor(def.reward / 2), Math.ceil(Math.max(0, def.timeLimit * 0.75 - finishTime)));
}

// ============================================================
//  운전면허 장내기능시험 (미니게임) 판정 — 화면 · three.js 없이 순수 상태 (node --test 로 확인)
//  출발선에서 북쪽으로 한 바퀴: 경사로 정지 → 신호(빨간불) 정지 → 직각주차 → S자 → 속도 제한 구간 → 종료선
//  - 진행도 p: 출발선부터 코스 가운데 선을 따라 잰 거리 (licenseYard.js COURSE 의 s 를 출발선 기준으로)
//  - 실격: 정지선을 그냥 지나감 · 빨간불 신호 위반 · 지정 칸에 주차 안 하고 지나감 · 과속 · 코스 이탈 누적 · 역주행 · 차에서 내림 · 마당 밖 · 시간 초과
//  - 합격하면 화면이 서버에 판 번호로 신고 (서버가 최소 시간 · 위치 · 운전 중인지 다시 확인)
//  화면 연결: licenseTestRun.js · HUD: components/LicenseTestHud.jsx
// ============================================================
import { COURSE, COURSE_LEN, ROAD_W, SLOPE_STOP_Z, CROSS, PARKING, LINES, YARD, SPEED_LIMIT_KMH, courseNearest, onCourse } from './licenseYard.js';
import { SPEEDOMETER_KMH_PER_UNIT } from './movementSpeed.js';

// 진행도 (출발선 = 0 · 한 바퀴 COURSE_LEN). 출발선 바로 뒤는 음수
const S_START = courseNearest(LINES.start.x, LINES.start.z).s;
export function courseProgress(x, z) {
  let p = courseNearest(x, z).s - S_START;
  if (p < -3) p += COURSE_LEN;
  if (p > COURSE_LEN - 3) p -= COURSE_LEN;
  return p;
}
const along = (x, z) => { const p = courseNearest(x, z).s - S_START; return p < 0 ? p + COURSE_LEN : p; };
const tagEnd = (tag) => along(...COURSE.filter((c) => c[3] === tag).at(-1));

export const STOP_LINES = Object.freeze({
  slope: { x: LINES.start.x, z: SLOPE_STOP_Z, p: along(LINES.start.x, SLOPE_STOP_Z) },
  light: { x: CROSS.x, z: CROSS.z + ROAD_W / 2 + 1.35, p: along(CROSS.x, CROSS.z + ROAD_W / 2 + 1.35) },
});
export const LANDMARKS = Object.freeze({
  parkEnd: tagEnd('park'),
  curveEnd: tagEnd('s'),
  speedFrom: along(LINES.accel[0], LINES.finish.z),
  speedTo: along(LINES.accel[1], LINES.finish.z),
  finish: along(LINES.finish.x, LINES.finish.z),
});
// 출발 자리: 출발선 바로 앞 · 북쪽(-z)을 봄 (차 heading 0 = +z)
export const START_POSE = Object.freeze({ x: LINES.start.x, z: LINES.start.z + 0.9, heading: Math.PI });

export const RULES = Object.freeze({
  stopSpeed: 0.15,      // 이보다 느리면 멈춘 것 (차 속도 단위 · 약 1km/h)
  stopHold: 0.6,        // 이만큼 멈춰 있어야 정지 인정 (초)
  greenAfter: 1.6,      // 신호 앞에 멈춘 뒤 초록불까지
  parkHold: 1.2,        // 칸 안에 멈춰 있어야 주차 인정
  offCourseMax: 3,      // 코스 밖 누적 (초)
  backwardMax: 6,       // 가장 멀리 간 곳보다 이만큼 뒤로 가면 역주행
  speedSlack: 2,        // 제한 속도 + 이만큼까지는 봐줌 (속도계 반올림)
  speedHold: 0.3,
  timeLimit: 180,
  carLength: 1.25, carWidth: 0.72, // 게임 차 (licenseCourse.test.js 와 같은 크기 · 조금 봐줌)
});

export const MISSIONS = Object.freeze([
  { id: 'slope', label: '경사로 정지' },
  { id: 'light', label: '신호 지키기' },
  { id: 'park', label: '직각주차' },
  { id: 'curve', label: 'S자 코스' },
  { id: 'speed', label: `속도 제한 ${SPEED_LIMIT_KMH}` },
  { id: 'finish', label: '종료선 통과' },
]);

// 주차 칸 i (0 = 남쪽) 사각형 · 차 네 모서리가 모두 그 안이면 주차
export function bayRect(i) {
  const z = PARKING.zs[i], w = PARKING.w;
  return { x0: PARKING.x0, x1: PARKING.roadX - ROAD_W / 2, z0: z - w / 2, z1: z + w / 2 };
}
export function carCorners(x, z, heading, len = RULES.carLength, wid = RULES.carWidth) {
  const fx = Math.sin(heading), fz = Math.cos(heading), rx = fz, rz = -fx;
  return [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) => [x + fx * a * len / 2 + rx * b * wid / 2, z + fz * a * len / 2 + rz * b * wid / 2]);
}
export function parkedIn(i, x, z, heading, slack = 0.08) {
  const r = bayRect(i);
  if (Math.abs(Math.cos(heading)) > 0.5) return false; // 칸 방향(동서)과 30° 넘게 비뚤면 아님
  return carCorners(x, z, heading).every(([px, pz]) => px >= r.x0 - slack && px <= r.x1 + slack && pz >= r.z0 - slack && pz <= r.z1 + slack);
}
export const bayAt = (x, z, heading) => PARKING.zs.findIndex((_, i) => parkedIn(i, x, z, heading));
const inYard = (x, z) => x >= YARD.x0 - 1.5 && x <= Math.max(YARD.x1, CROSS.entryX) + 1 && z >= YARD.z0 - 1 && z <= YARD.z1 + 1;

export function createLicenseTest({ bay = 1 } = {}) {
  return {
    status: 'running', reason: null, mission: 0, t: 0, bay: Math.max(0, Math.min(PARKING.zs.length - 1, bay | 0)),
    p: 0, maxP: 0, off: 0, held: 0, fast: 0, stopped: false, light: 'red', green: 0, wrongBay: false,
  };
}

const fail = (s, reason) => { s.status = 'failed'; s.reason = reason; return s; };

// 한 프레임: car = { x, z, heading, speed, driving } · dt 초. state 를 바꿔서 돌려줌
export function stepLicenseTest(s, car, dt) {
  if (s.status !== 'running') return s;
  s.t += dt;
  if (!car.driving) return fail(s, '차에서 내려서 시험이 중단됐어요.');
  if (!inYard(car.x, car.z)) return fail(s, '시험장 밖으로 나갔어요.');
  if (s.t > RULES.timeLimit) return fail(s, `제한 시간 ${RULES.timeLimit / 60}분을 넘겼어요.`);

  const p = courseProgress(car.x, car.z), v = Math.abs(car.speed);
  s.p = p; s.maxP = Math.max(s.maxP, p);
  if (s.maxP - p > RULES.backwardMax) return fail(s, '코스를 거꾸로 달렸어요.');
  if (!onCourse(car.x, car.z)) {
    s.off += dt;
    if (s.off > RULES.offCourseMax) return fail(s, '코스를 너무 많이 벗어났어요. (연석 밖 3초)');
  }
  s.held = v < RULES.stopSpeed ? s.held + dt : 0;
  const id = MISSIONS[s.mission].id;

  if (id === 'slope' || id === 'light') {
    const L = STOP_LINES[id];
    if (id === 'light' && s.stopped) {
      s.green += dt;
      if (s.green >= RULES.greenAfter) s.light = 'green';
      if (s.light === 'green' && p > L.p + 1) { s.mission++; s.stopped = false; s.held = 0; }
      else if (s.light === 'red' && p > L.p + 0.5) return fail(s, '빨간불에 정지선을 넘어갔어요. (신호 위반)');
      return s;
    }
    if (p > L.p + (id === 'slope' ? 0.9 : 0.5)) {
      return fail(s, id === 'slope' ? '경사로 정지선에서 멈추지 않았어요.' : '빨간불에 정지선을 넘어갔어요. (신호 위반)');
    }
    const zone = p >= L.p - (id === 'slope' ? 1.6 : 3) && p <= L.p + 0.15;
    if (zone && s.held >= RULES.stopHold) {
      if (id === 'slope') { s.mission++; s.held = 0; s.light = 'red'; }
      else { s.stopped = true; s.green = 0; }
    }
    return s;
  }
  if (id === 'park') {
    const at = bayAt(car.x, car.z, car.heading);
    s.wrongBay = at >= 0 && at !== s.bay && s.held > 0.3;
    if (at === s.bay && s.held >= RULES.parkHold) { s.mission++; s.held = 0; s.wrongBay = false; return s; }
    if (p > LANDMARKS.parkEnd + 2 && at < 0) return fail(s, `${s.bay + 1}번 주차 칸에 주차하지 않고 지나갔어요.`);
    return s;
  }
  if (id === 'curve') {
    if (p > LANDMARKS.curveEnd + 0.5) s.mission++;
    return s;
  }
  if (id === 'speed') {
    const kmh = v * SPEEDOMETER_KMH_PER_UNIT;
    if (p >= LANDMARKS.speedFrom - 0.3 && p <= LANDMARKS.speedTo) {
      s.fast = kmh > SPEED_LIMIT_KMH + RULES.speedSlack ? s.fast + dt : 0;
      if (s.fast > RULES.speedHold) return fail(s, `속도 제한 구간에서 ${Math.round(kmh)}km/h 로 달렸어요. (제한 ${SPEED_LIMIT_KMH}km/h)`);
    }
    if (p > LANDMARKS.speedTo) s.mission++;
    return s;
  }
  if (id === 'finish' && p >= LANDMARKS.finish) { s.mission = MISSIONS.length; s.status = 'passed'; }
  return s;
}

// HUD 에 보일 글: 지금 임무 · 큰 안내 (tone: go | stop | warn | ok) · 임무 목록
export function licenseTestHud(s, car = {}) {
  const missions = MISSIONS.map((m, i) => ({ ...m, state: i < s.mission ? 'done' : i === s.mission && s.status === 'running' ? 'now' : s.status === 'failed' && i === s.mission ? 'fail' : 'todo' }));
  const kmh = Math.round(Math.abs(car.speed || 0) * SPEEDOMETER_KMH_PER_UNIT);
  let prompt = '', big = null, tone = 'go';
  const id = MISSIONS[s.mission]?.id, p = s.p;
  if (id === 'slope') {
    prompt = '경사로를 올라 꼭대기 정지선에서 멈추세요 (S 브레이크)';
    if (p < 0.6 && s.t < 3) big = '출발! 🚦';
    else if (p > STOP_LINES.slope.p - 2.2) { big = s.held > 0 ? '좋아요, 잠깐 멈춤…' : '멈추세요! ✋'; tone = 'stop'; }
  } else if (id === 'light') {
    if (s.light === 'green') { prompt = '초록불! 교차로에서 왼쪽으로 도세요'; big = '초록불! 출발 🟢'; }
    else {
      prompt = '빨간불이에요. 교차로 정지선 앞에서 멈추세요';
      if (s.stopped) { big = '기다리세요… 🔴'; tone = 'stop'; }
      else if (p > STOP_LINES.light.p - 5) { big = '빨간불! 멈추세요! 🛑'; tone = 'stop'; }
    }
  } else if (id === 'park') {
    prompt = `노란 ★ ${s.bay + 1}번 칸에 차를 넣고 멈추세요 (칸 선 안에 쏙)`;
    if (s.wrongBay) { big = `그 칸이 아니에요! ${s.bay + 1}번 칸으로`; tone = 'warn'; }
    else if (bayAt(car.x ?? 0, car.z ?? 0, car.heading ?? 0) === s.bay) { big = s.held > 0 ? '주차 확인 중…' : '그대로 멈추세요!'; tone = 'stop'; }
  } else if (id === 'curve') {
    prompt = '주차 성공! 코스로 나와 S자 길을 연석 안으로 지나가세요';
    if (s.mission === 3 && p < LANDMARKS.parkEnd + 2) { big = '주차 성공! 🅿️'; tone = 'ok'; }
  } else if (id === 'speed') {
    prompt = `속도 제한 구간: ${SPEED_LIMIT_KMH}km/h 이하로 천천히`;
    if (p >= LANDMARKS.speedFrom - 2.5 && p <= LANDMARKS.speedTo) {
      big = kmh > SPEED_LIMIT_KMH ? `천천히! ${kmh} / ${SPEED_LIMIT_KMH}km/h` : `속도 제한 ${SPEED_LIMIT_KMH}`; tone = kmh > SPEED_LIMIT_KMH ? 'warn' : 'stop';
    }
  } else if (id === 'finish') {
    prompt = '종료선을 통과하세요!';
    big = p > LANDMARKS.finish - 3 ? '거의 다 왔어요! 🏁' : null;
  }
  const offNow = car.x != null && !onCourse(car.x, car.z);
  if (s.status === 'running' && offNow) { big = '코스 이탈! 도로로 돌아가세요 ⚠️'; tone = 'warn'; }
  return {
    status: s.status, reason: s.reason, missions, prompt, big, tone, bay: s.bay + 1, light: s.light,
    time: Math.max(0, Math.ceil(RULES.timeLimit - s.t)), off: Math.round(s.off * 10) / 10, offMax: RULES.offCourseMax,
  };
}

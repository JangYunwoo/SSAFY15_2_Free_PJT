// ============================================================
//  운전면허 장내기능시험 (미니게임) 판정 — 화면 · three.js 없이 순수 상태 (node --test 로 확인)
//  출발선에서 북쪽으로 한 바퀴: 일시정지 → 신호(빨간불) 정지 → 직각주차 → S자 → 속도 제한 구간 → 종료선
//  - 진행도 p: 출발선부터 코스 가운데 선을 따라 잰 거리 (licenseYard.js COURSE 의 s 를 출발선 기준으로)
//  - 실격: 정지선을 그냥 지나감 · 빨간불 신호 위반 · 지정 칸에 주차 안 하고 지나감 · 과속 · 코스 이탈 누적 · 역주행 · 차에서 내림 · 마당 밖 · 시간 초과
//  - 합격하면 화면이 서버에 판 번호로 신고 (서버가 최소 시간 · 위치 · 운전 중인지 다시 확인)
//  - 1101 #12: 정지 판정을 넓히고, 일시정지 · 신호 정지에서 실수하면 그 구간 처음부터 다시 (최대 2번)
//  - 1102: 경사로 정지 → 평지 일시정지 (언덕이 어려워서) · 구간 id 'slope' → 'stop' (서버는 구간 id 를 모름)
//    감독관 한마디 · 별 3개 등급 (다시 하기 · 코스 이탈 · 시간) · 합격하면 면허증 카드
//  화면 연결: licenseTestRun.js · HUD: components/LicenseTestHud.jsx
// ============================================================
import { COURSE, COURSE_LEN, ROAD_W, STOP_SIGN, CROSS, PARKING, LINES, YARD, SPEED_LIMIT_KMH, courseNearest, onCourse } from './licenseYard.js';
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
  stop: { x: STOP_SIGN.x, z: STOP_SIGN.z, p: along(STOP_SIGN.x, STOP_SIGN.z) },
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
// 구간 다시 하기 자리: 일시정지 → 출발 자리 · 신호 → 일시정지 정지선 바로 뒤 (북쪽을 봄)
export const RETRY_POSES = Object.freeze({
  stop: START_POSE,
  light: Object.freeze({ x: STOP_SIGN.x, z: STOP_SIGN.z - 0.6, heading: Math.PI }),
});

// 감독관 박문기 한마디 (사건마다 고정 문구 · 무작위 없음)
export const EXAMINER_LINES = Object.freeze({
  start: '자, 천천히 출발해 봐요. 긴장하지 말고!',
  stop: '일시정지 좋아요! 멈출 땐 확실하게~',
  light: '신호 잘 지켰어요. 교차로에서 왼쪽!',
  park: '오, 주차 깔끔한데요? 👍',
  curve: 'S자 부드럽게 잘 빠져나왔어요.',
  speed: '속도 제한도 지켰고… 거의 다 왔어요!',
  retry: '괜찮아요, 그 구간만 다시 해 봐요.',
  off: '어어, 연석! 도로 안으로!',
  passed: '합격입니다! 축하해요 🎉',
  failed: '오늘은 여기까지… 다음엔 꼭 붙을 거예요.',
});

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
  stopZone: 2.6,        // 일시정지 구역: 정지선 앞 이만큼부터
  stopOver: 0.6,        // 정지선을 이만큼 넘어 멈춰도 인정
  stopFail: 1.8,        // 이만큼 넘어가면 놓친 것
  maxRetries: 2,        // 일시정지 · 신호 정지 실수: 그 구간부터 다시 (이 횟수까지)
  reactionSecs: 2.6,    // 감독관 한마디가 보이는 시간
  carLength: 1.25, carWidth: 0.72, // 게임 차 (licenseCourse.test.js 와 같은 크기 · 조금 봐줌)
});

export const MISSIONS = Object.freeze([
  { id: 'stop', label: '일시정지' },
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
    retries: 0, retry: null, offTotal: 0, stars: 0, reaction: { key: 'start', at: 0 },
  };
}

const react = (s, key) => { s.reaction = { key, at: s.t }; };
const fail = (s, reason) => { s.status = 'failed'; s.reason = reason; react(s, 'failed'); return s; };

/** 별 3개 등급: 다시 하기 1번마다 -1 · 코스 이탈 누적 1초 넘으면 -1 · 2분 넘기면 -1 (최소 1) */
export function licenseStars(s) {
  return Math.max(1, 3 - Math.min(2, s.retries) - (s.offTotal > 1 ? 1 : 0) - (s.t > 120 ? 1 : 0));
}

/**
 * 정지 구간 실수 → 남은 기회가 있으면 그 구간 처음부터 다시 (화면이 retry.pose 로 차를 옮긴 뒤 retry 를 비움), 없으면 불합격.
 * 다시 하는 동안 진행도 기준도 그 자리로 되돌린다 (역주행 판정이 걸리지 않게).
 */
function retryOrFail(s, id, reason) {
  if (s.retries >= RULES.maxRetries) return fail(s, reason);
  s.retries++;
  s.retry = { mission: id, pose: RETRY_POSES[id], reason };
  s.maxP = id === 'stop' ? 0 : STOP_LINES.stop.p;
  s.held = 0; s.stopped = false; s.green = 0; s.light = 'red';
  react(s, 'retry');
  return s;
}

// 한 프레임: car = { x, z, heading, speed, driving } · dt 초. state 를 바꿔서 돌려줌
export function stepLicenseTest(s, car, dt) {
  if (s.status !== 'running') return s;
  s.t += dt;
  if (s.retry) return s; // 구간 다시 하기: 화면이 차를 그 구간 처음으로 옮길 때까지 판정 멈춤
  if (!car.driving) return fail(s, '차에서 내려서 시험이 중단됐어요.');
  if (!inYard(car.x, car.z)) return fail(s, '시험장 밖으로 나갔어요.');
  if (s.t > RULES.timeLimit) return fail(s, `제한 시간 ${RULES.timeLimit / 60}분을 넘겼어요.`);

  const p = courseProgress(car.x, car.z), v = Math.abs(car.speed);
  s.p = p; s.maxP = Math.max(s.maxP, p);
  if (s.maxP - p > RULES.backwardMax) return fail(s, '코스를 거꾸로 달렸어요.');
  if (!onCourse(car.x, car.z)) {
    if (s.off === 0 || s.reaction.key !== 'off') react(s, 'off');
    s.off += dt; s.offTotal += dt;
    if (s.off > RULES.offCourseMax) return fail(s, '코스를 너무 많이 벗어났어요. (연석 밖 3초)');
  }
  s.held = v < RULES.stopSpeed ? s.held + dt : 0;
  const id = MISSIONS[s.mission].id;

  if (id === 'stop' || id === 'light') {
    const L = STOP_LINES[id];
    if (id === 'light' && s.stopped) {
      s.green += dt;
      if (s.green >= RULES.greenAfter) s.light = 'green';
      if (s.light === 'green' && p > L.p + 1) { s.mission++; s.stopped = false; s.held = 0; react(s, 'light'); }
      else if (s.light === 'red' && p > L.p + 0.5) return retryOrFail(s, 'light', '빨간불에 정지선을 넘어갔어요. (신호 위반)');
      return s;
    }
    if (p > L.p + (id === 'stop' ? RULES.stopFail : 0.5)) {
      return retryOrFail(s, id, id === 'stop' ? '일시정지 선에서 멈추지 않았어요.' : '빨간불에 정지선을 넘어갔어요. (신호 위반)');
    }
    const zone = id === 'stop' ? p >= L.p - RULES.stopZone && p <= L.p + RULES.stopOver : p >= L.p - 3 && p <= L.p + 0.15;
    if (zone && s.held >= RULES.stopHold) {
      if (id === 'stop') { s.mission++; s.held = 0; s.light = 'red'; react(s, 'stop'); }
      else { s.stopped = true; s.green = 0; }
    }
    return s;
  }
  if (id === 'park') {
    const at = bayAt(car.x, car.z, car.heading);
    s.wrongBay = at >= 0 && at !== s.bay && s.held > 0.3;
    if (at === s.bay && s.held >= RULES.parkHold) { s.mission++; s.held = 0; s.wrongBay = false; react(s, 'park'); return s; }
    if (p > LANDMARKS.parkEnd + 2 && at < 0) return fail(s, `${s.bay + 1}번 주차 칸에 주차하지 않고 지나갔어요.`);
    return s;
  }
  if (id === 'curve') {
    if (p > LANDMARKS.curveEnd + 0.5) { s.mission++; react(s, 'curve'); }
    return s;
  }
  if (id === 'speed') {
    const kmh = v * SPEEDOMETER_KMH_PER_UNIT;
    if (p >= LANDMARKS.speedFrom - 0.3 && p <= LANDMARKS.speedTo) {
      s.fast = kmh > SPEED_LIMIT_KMH + RULES.speedSlack ? s.fast + dt : 0;
      if (s.fast > RULES.speedHold) return fail(s, `속도 제한 구간에서 ${Math.round(kmh)}km/h 로 달렸어요. (제한 ${SPEED_LIMIT_KMH}km/h)`);
    }
    if (p > LANDMARKS.speedTo) { s.mission++; react(s, 'speed'); }
    return s;
  }
  if (id === 'finish' && p >= LANDMARKS.finish) { s.mission = MISSIONS.length; s.status = 'passed'; s.stars = licenseStars(s); react(s, 'passed'); }
  return s;
}

// HUD 에 보일 글: 지금 임무 · 큰 안내 (tone: go | stop | warn | ok) · 임무 목록
export function licenseTestHud(s, car = {}) {
  const missions = MISSIONS.map((m, i) => ({ ...m, state: i < s.mission ? 'done' : i === s.mission && s.status === 'running' ? 'now' : s.status === 'failed' && i === s.mission ? 'fail' : 'todo' }));
  const kmh = Math.round(Math.abs(car.speed || 0) * SPEEDOMETER_KMH_PER_UNIT);
  let prompt = '', big = null, tone = 'go';
  const id = MISSIONS[s.mission]?.id, p = s.p;
  if (id === 'stop') {
    prompt = '"일시정지" 표지판 앞 정지선에서 멈췄다 가세요 (S 브레이크)';
    if (p < 0.6 && s.t < 3) big = '출발! 🚦';
    else if (p > STOP_LINES.stop.p - 2.2) { big = s.held > 0 ? '좋아요, 잠깐 멈춤…' : '멈추세요! ✋'; tone = 'stop'; }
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
  if (s.retry) { big = `한 번 더! ${s.retry.reason}`; tone = 'warn'; }
  const reaction = s.reaction && s.t - s.reaction.at <= RULES.reactionSecs ? EXAMINER_LINES[s.reaction.key] : null;
  return {
    status: s.status, reason: s.reason, missions, prompt, big, tone, bay: s.bay + 1, light: s.light,
    examiner: reaction, retries: s.retries, retriesLeft: RULES.maxRetries - s.retries, stars: s.stars,
    time: Math.max(0, Math.ceil(RULES.timeLimit - s.t)), off: Math.round(s.off * 10) / 10, offMax: RULES.offCourseMax,
  };
}

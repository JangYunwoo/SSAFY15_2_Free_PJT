/** 1101 #11: 시험장 노란 연습차 색 (내 화면 · 다른 주민 화면 모두 이 색) */
export const LICENSE_RENTAL_COLOR = '#ffd21f';

// ============================================================
//  운전면허 장내기능시험 (미니게임) 판정 — 화면 · three.js 없이 순수 상태 (node --test 로 확인)
//  출발선에서 북쪽으로 한 바퀴: 일시정지 → 신호(빨간불) 정지 → 직각주차 → S자 → 속도 제한 구간 → 종료선
//  - 진행도 p: 출발선부터 코스 가운데 선을 따라 잰 거리 (licenseYard.js COURSE 의 s 를 출발선 기준으로)
//  - 실격: 정지선을 그냥 지나감 · 빨간불 신호 위반 · 지정 칸에 주차 안 하고 지나감 · 과속 · 코스 이탈 누적 · 역주행 · 차에서 내림 · 마당 밖 · 시간 초과
//  - 합격하면 화면이 서버에 판 번호로 신고 (서버가 최소 시간 · 위치 · 운전 중인지 다시 확인)
//  - 1101 #12: 정지 판정을 넓히고, 일시정지 · 신호 정지에서 실수하면 그 구간 처음부터 다시 (최대 2번)
//  - 1102: 경사로 정지 → 평지 일시정지 (언덕이 어려워서) · 구간 id 'slope' → 'stop' (서버는 구간 id 를 모름)
//    감독관 한마디 · 별 3개 등급 · 합격하면 면허증 카드
//  - 1102 다채로운 시험: 판마다 (seed) 횡단보도 보행자 양보 · 돌발 상황 급정지 · 갈림길 방향 지시 중 2~3개가 무작위 자리에
//    새 사건은 실격 대신 감점 (100점에서 깎음 · PASS_SCORE 점부터 합격) · 구간별 점수표 · 감독관 한마디 여러 가지
//  화면 연결: licenseTestRun.js · HUD: components/LicenseTestHud.jsx
// ============================================================
import { COURSE, COURSE_LEN, ROAD_W, STOP_SIGN, CROSS, PARKING, LINES, YARD, SPEED_LIMIT_KMH, FORK, ISLAND, CROSSWALKS, courseNearest, onCourse } from './licenseYard.js';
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

// 감독관 박문기 한마디 (사건마다 몇 가지 · 판의 seed 로 고름)
export const EXAMINER_LINES = Object.freeze({
  start: ['자, 천천히 출발해 봐요. 긴장하지 말고!', '안전띠 맸죠? 오늘 코스는 조금 다를 거예요~', '심호흡 한 번! 천천히 가요.'],
  stop: ['일시정지 좋아요! 멈출 땐 확실하게~', '딱 멈췄네요. 그게 기본이에요!', '정지선 앞 완벽 정지! 👍'],
  light: ['신호 잘 지켰어요. 교차로에서 왼쪽!', '초록불 보고 출발, 아주 좋아요.', '신호 지키는 사람이 멋진 사람이죠~'],
  park: ['오, 주차 깔끔한데요? 👍', '한 번에 쏙! 주차 장인이네요.', '칸 안에 딱 맞췄어요!'],
  curve: ['S자 부드럽게 잘 빠져나왔어요.', '핸들 솜씨 좋은데요?', 'S자 통과! 연석 하나도 안 밟았네요.'],
  speed: ['속도 제한도 지켰고… 거의 다 왔어요!', '천천히, 아주 좋아요. 이제 종료선!', '어린이 보호구역은 언제나 천천히~'],
  retry: ['괜찮아요, 그 구간만 다시 해 봐요.', '실수는 누구나 해요. 한 번 더!', '긴장 풀고, 다시 가 봅시다.'],
  off: ['어어, 연석! 도로 안으로!', '바퀴가 밖으로 나갔어요!', '차선 안으로 들어와요~'],
  passed: ['합격입니다! 축하해요 🎉', '면허 딴 거 축하해요! 안전 운전!', '오늘 운전 최고였어요. 합격! 🎉'],
  failed: ['오늘은 여기까지… 다음엔 꼭 붙을 거예요.', '아깝다! 다음엔 분명 붙어요.', '조금만 더 연습하고 다시 와요~'],
  lowScore: ['점수가 조금 모자라요… 감점이 많았어요.', '끝까지 왔는데 아쉽네요. 감점을 줄여 봐요!'],
  cwStart: ['보행자예요! 횡단보도 앞에서 멈춰요.', '저기 건너는 친구 보이죠? 기다려요!'],
  cwPass: ['보행자 보호 완벽해요! 👏', '기다려 준 거 아주 잘했어요.', '친구가 손 흔들고 가네요~'],
  cwFail: ['앗, 보행자가 건너는 중이었어요! 감점…', '횡단보도에서는 꼭 기다려 줘요!'],
  hazard: ['앗, 동물이 길을 건너요! 브레이크!', '조심! 급정지! 친구가 건너가요.'],
  hazardPass: ['반응 속도 최고! 잘 멈췄어요.', '휴, 안전하게 멈췄네요. 훌륭해요!', '그렇지! 돌발 상황엔 바로 브레이크.'],
  hazardLate: ['조금 늦었지만 멈췄네요. 다음엔 더 빨리!'],
  hazardFail: ['아이고, 못 멈췄어요! 감점이에요.', '돌발 상황엔 바로 브레이크예요!'],
  turnLeft: ['갈림길에서 왼쪽 길로 가세요!', '이번엔 왼쪽! ⬅️'],
  turnRight: ['갈림길에서 오른쪽 길로 가세요!', '이번엔 오른쪽! ➡️'],
  turnPass: ['방향 지시 잘 들었어요!', '말한 쪽으로 딱! 좋아요.'],
  turnFail: ['어, 반대쪽이에요! 감점이지만 계속 가요.', '내가 말한 쪽이 아니었어요~ 감점!'],
});
export const examinerLine = (r) => { const list = r && EXAMINER_LINES[r.key]; return list ? list[(r.n || 0) % list.length] : null; };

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
  // 1102 무작위 사건 (실격 없이 감점) · 다가오는 거리 = 기본 + 속도 × 0.75 (빨리 오면 더 일찍 알림)
  cwAhead: 4.5,         // 횡단보도 이만큼 앞에서 보행자가 건너기 시작
  pedSecs: 3.2,         // 보행자가 길을 건너는 시간
  pedRoad: [0.12, 0.88], // 보행자가 도로 위에 있는 구간 (0 → 1)
  cwBand: 0.8,          // 차 가운데가 횡단보도 가운데 이만큼 앞까지 오면 횡단보도에 들어간 것
  hazardAhead: 3.5,     // 돌발: 차 이만큼 앞에 튀어나옴
  hazardStop: 0.3,      // 이보다 느리면 멈춤 인정
  hazardSecs: 2.5,      // 이 안에 멈추면 만점 · 늦으면 -5
  hazardHit: 0.7,       // 이만큼 가까이 가면 못 멈춘 것
  turnAhead: 5,         // 갈림길 이만큼 앞에서 방향 지시
  turnWindow: 1.2,      // 섬 가운데 앞뒤 이만큼에서 어느 쪽 길인지 봄
  laneSide: 0.3,        // 코스 가운데에서 이만큼 옆이면 그쪽 길
  offPenaltyAt: 1,      // 코스 이탈 누적이 이만큼 넘으면 -5 (한 번)
});

export const PASS_SCORE = 60;
export const DEDUCT = Object.freeze({ retry: 5, off: 5, event: 10, late: 5, fail: 100 });
// 1103: 실격(시험 중단)은 그 구간 줄에 -100 '실격' · 총점 = 100 - 줄마다 보인 감점 합 (0점 아래로는 안 내려감)

// 무작위 사건 (판마다 2~3개)
export const EVENT_LABELS = Object.freeze({ crosswalk: '횡단보도 양보', hazard: '돌발 정지', turn: '갈림길 방향' });
export const PEDESTRIANS = Object.freeze([
  Object.freeze({ id: 'duck', name: '오리', subj: '오리가', emoji: '🦆' }),
  Object.freeze({ id: 'rabbit', name: '토끼', subj: '토끼가', emoji: '🐰' }),
  Object.freeze({ id: 'bear', name: '곰', subj: '곰이', emoji: '🐻' }),
]);
// 1103: 돌발 정지 = 길을 건너는 동물 (차 앞을 가로질러 걸어감 · 다 건널 때까지 멈춰야 함)
export const HAZARDS = Object.freeze([
  Object.freeze({ id: 'dog', name: '강아지', subj: '강아지가', emoji: '🐶' }),
  Object.freeze({ id: 'cat', name: '고양이', subj: '고양이가', emoji: '🐱' }),
  Object.freeze({ id: 'duckling', name: '아기 오리', subj: '아기 오리가', emoji: '🐥' }),
]);
export const EVENT_SPOTS = Object.freeze({
  crosswalk: Object.freeze({ north: along(CROSSWALKS.north.x, CROSSWALKS.north.z), school: along(CROSSWALKS.school.x, CROSSWALKS.school.z) }),
  turn: Object.freeze({ from: along(FORK.x, FORK.z0), p: along(ISLAND.x, (ISLAND.z0 + ISLAND.z1) / 2) }),
  // 돌발 자리 범위 (직선) · 횡단보도 · 갈림길과 겹치지 않는 곳만 고름
  hazard: Object.freeze({ north: [30.8, 35], west: [56.8, 58.6], school: [72.8, 77.4] }),
});

// 판마다 같은 seed → 같은 사건 (mulberry32 · 상태는 숫자 하나라 판 상태를 그대로 복사 · 비교할 수 있음)
export function rngNext(s) {
  let t = (s.rs = (s.rs + 0x6D2B79F5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = (r, list) => list[Math.min(list.length - 1, Math.floor(rngNext(r) * list.length))];

/** 사건 고르기: seed 로 2~3개 · 자리 · 방향 · 동물. only 를 주면 그 사건만 (테스트) */
export function planLicenseEvents(seed, only = null) {
  const r = { rs: seed >>> 0 };
  const order = ['crosswalk', 'hazard', 'turn'];
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rngNext(r) * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  const count = rngNext(r) < 0.5 ? 2 : 3;
  const ids = only ?? order.slice(0, count);
  const cwSpot = pick(r, ['north', 'school']), dir = pick(r, ['left', 'right']), side = pick(r, [-1, 1]);
  const ped = pick(r, PEDESTRIANS), thing = pick(r, HAZARDS), hz = rngNext(r), hp = rngNext(r);
  const events = [];
  if (ids.includes('crosswalk')) events.push({ id: 'crosswalk', spot: cwSpot, p: EVENT_SPOTS.crosswalk[cwSpot], side, who: ped.id, state: 'todo', ped: 0, bad: false });
  if (ids.includes('turn')) events.push({ id: 'turn', dir, from: EVENT_SPOTS.turn.from, p: EVENT_SPOTS.turn.p, state: 'todo' });
  if (ids.includes('hazard')) {
    const spots = Object.keys(EVENT_SPOTS.hazard).filter((k) => !(k === 'west' && ids.includes('turn')) && !(ids.includes('crosswalk') && k === cwSpot));
    const spot = spots[Math.floor(hz * spots.length)], [lo, hi] = EVENT_SPOTS.hazard[spot];
    events.push({ id: 'hazard', spot, p: lo + (hi - lo) * hp, thing: thing.id, state: 'todo', at: 0, end: 0 });
  }
  return events.sort((a, b) => a.p - b.p);
}

// 진행도 p 의 코스 가운데 점 · 진행 방향
export function coursePoint(p) {
  const target = (((S_START + p) % COURSE_LEN) + COURSE_LEN) % COURSE_LEN;
  for (let i = 1; i < COURSE.length; i++) {
    const [ax, az, as] = COURSE[i - 1], [bx, bz, bs] = COURSE[i];
    if (target <= bs || i === COURSE.length - 1) {
      const L = Math.hypot(bx - ax, bz - az) || 1, t = Math.max(0, Math.min(1, (target - as) / ((bs - as) || 1)));
      return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, dx: (bx - ax) / L, dz: (bz - az) / L };
    }
  }
  return { x: COURSE[0][0], z: COURSE[0][1], dx: 1, dz: 0 };
}
/** 코스 가운데 선에서 옆으로 떨어진 거리: 운전자 왼쪽 + · 오른쪽 - (북쪽이 -z 라 왼쪽 = (dz, -dx)) */
export function lateralOffset(x, z) {
  const c = coursePoint(courseProgress(x, z));
  return (x - c.x) * c.dz - (z - c.z) * c.dx;
}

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

export function createLicenseTest({ bay = 1, seed = 1, events = null } = {}) {
  return {
    seed: seed >>> 0, rs: (seed ^ 0x9e3779b9) >>> 0, score: 100, marks: [],
    events: Array.isArray(events) && events.every((e) => typeof e === 'object') ? events : planLicenseEvents(seed, events),
    status: 'running', reason: null, mission: 0, t: 0, bay: Math.max(0, Math.min(PARKING.zs.length - 1, bay | 0)),
    p: 0, maxP: 0, off: 0, held: 0, fast: 0, stopped: false, light: 'red', green: 0, wrongBay: false,
    retries: 0, retry: null, offTotal: 0, stars: 0, reaction: { key: 'start', at: 0 },
  };
}

const react = (s, key) => { s.reaction = { key, at: s.t, n: s.rs == null ? 0 : Math.floor(rngNext(s) * 6) }; };
const deduct = (s, id, pts, why) => { s.marks.push({ id, pts, why }); s.score = Math.max(0, s.score - pts); };
/** 실격: 그 구간(id · 없으면 지금 구간) 줄에 실격 감점 -100 → 총점 0점 (불합격인데 합격 점수처럼 보이지 않게) */
const fail = (s, reason, id = MISSIONS[s.mission]?.id ?? 'finish') => {
  s.status = 'failed'; s.reason = reason;
  s.marks.push({ id, pts: DEDUCT.fail, why: reason, fail: true }); s.score = Math.max(0, s.score - DEDUCT.fail);
  react(s, 'failed'); return s;
};

/** 별 3개 등급 (점수): 90점부터 ★★★ · 75점부터 ★★ · 그 밖 ★ */
export const licenseStars = (s) => (s.score >= 90 ? 3 : s.score >= 75 ? 2 : 1);

/**
 * 정지 구간 실수 → 남은 기회가 있으면 그 구간 처음부터 다시 (화면이 retry.pose 로 차를 옮긴 뒤 retry 를 비움), 없으면 불합격.
 * 다시 하는 동안 진행도 기준도 그 자리로 되돌린다 (역주행 판정이 걸리지 않게).
 */
function retryOrFail(s, id, reason) {
  if (s.retries >= RULES.maxRetries) return fail(s, reason);
  s.retries++;
  deduct(s, id, DEDUCT.retry, reason);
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
    if (s.offTotal > RULES.offPenaltyAt && !s.marks.some((m) => m.id === 'off')) deduct(s, 'off', DEDUCT.off, '코스 이탈');
    if (s.off > RULES.offCourseMax) return fail(s, '코스를 너무 많이 벗어났어요. (연석 밖 3초)', 'off');
  }
  s.held = v < RULES.stopSpeed ? s.held + dt : 0;
  stepEvents(s, car, p, v, dt);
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
  if (id === 'finish' && p >= LANDMARKS.finish) {
    s.mission = MISSIONS.length;
    for (const e of s.events) if (e.state === 'todo' || e.state === 'now') e.state = 'done'; // 끝까지 안 걸린 사건은 감점 없음
    if (s.score < PASS_SCORE) { s.status = 'failed'; s.reason = `점수 ${s.score}점 — 합격은 ${PASS_SCORE}점부터예요.`; react(s, 'lowScore'); return s; } // 감점만으로 모자람 (실격 줄 없음)
    s.status = 'passed'; s.stars = licenseStars(s); react(s, 'passed');
  }
  return s;
}

// 무작위 사건 한 프레임 (지금 구간과 상관없이 코스 자리로): 실격 없이 감점만
function stepEvents(s, car, p, v, dt) {
  const near = (ahead) => ahead + 0.75 * v;
  for (const e of s.events) {
    if (e.state === 'done' || e.state === 'miss') continue;
    if (e.id === 'crosswalk') {
      if (e.state === 'todo') { if (p >= e.p - near(RULES.cwAhead) && p < e.p) { e.state = 'now'; e.ped = 0; react(s, 'cwStart'); } continue; }
      e.ped = Math.min(1, e.ped + dt / RULES.pedSecs);
      const onRoad = e.ped > RULES.pedRoad[0] && e.ped < RULES.pedRoad[1];
      if (onRoad && !e.bad && p >= e.p - RULES.cwBand) { e.bad = true; deduct(s, 'crosswalk', DEDUCT.event, '보행자가 건너는 중에 횡단보도에 들어감'); react(s, 'cwFail'); }
      if (e.ped >= 1) { e.state = e.bad ? 'miss' : 'done'; if (!e.bad) react(s, 'cwPass'); }
    } else if (e.id === 'hazard') {
      if (e.state === 'todo') { if (p >= e.p - near(RULES.hazardAhead) && p < e.p) { e.state = 'now'; e.at = s.t; react(s, 'hazard'); } continue; }
      if (v < RULES.hazardStop) {
        const late = s.t - e.at > RULES.hazardSecs;
        if (late) deduct(s, 'hazard', DEDUCT.late, '돌발 상황에서 늦게 멈춤');
        e.state = late ? 'miss' : 'done'; e.end = s.t; react(s, late ? 'hazardLate' : 'hazardPass');
      } else if (p >= e.p - RULES.hazardHit) {
        deduct(s, 'hazard', DEDUCT.event, '돌발 상황에서 멈추지 못함');
        e.state = 'miss'; e.end = s.t; react(s, 'hazardFail');
      }
    } else if (e.id === 'turn') {
      if (e.state === 'todo') { if (p >= e.from - near(RULES.turnAhead) && p < e.p) { e.state = 'now'; react(s, e.dir === 'left' ? 'turnLeft' : 'turnRight'); } continue; }
      if (p > e.p + RULES.turnWindow) { e.state = 'miss'; deduct(s, 'turn', DEDUCT.event, '지시한 쪽 길로 가지 않음'); react(s, 'turnFail'); continue; }
      if (p < e.p - RULES.turnWindow) continue;
      const off = lateralOffset(car.x, car.z);
      if (Math.abs(off) < RULES.laneSide) continue;
      const ok = (off > 0) === (e.dir === 'left');
      e.state = ok ? 'done' : 'miss';
      if (!ok) deduct(s, 'turn', DEDUCT.event, '지시와 반대쪽 길로 감');
      react(s, ok ? 'turnPass' : 'turnFail');
    }
  }
}

// 구간 목록 (코스 순서): 기본 구간 + 이 판의 사건 · 점수표 · HUD 가 같이 씀
const MISSION_AT = { stop: () => STOP_LINES.stop.p, light: () => STOP_LINES.light.p, park: () => LANDMARKS.parkEnd - 4, curve: () => LANDMARKS.curveEnd - 6, speed: () => LANDMARKS.speedFrom, finish: () => LANDMARKS.finish };
export function licenseSections(s) {
  const lost = (id) => s.marks.filter((m) => m.id === id).reduce((a, m) => a + m.pts, 0);
  const out = (id) => s.marks.some((m) => m.id === id && m.fail);
  const core = MISSIONS.map((m, i) => ({
    id: m.id, label: m.label, at: MISSION_AT[m.id](), lost: lost(m.id), event: false, ...(out(m.id) ? { fail: true } : {}),
    state: i < s.mission ? 'done' : i === s.mission && s.status === 'running' ? 'now' : s.status === 'failed' && i === s.mission ? 'fail' : 'todo',
  }));
  const ev = s.events.map((e) => ({
    id: e.id, label: e.id === 'turn' && e.state !== 'todo' ? `${EVENT_LABELS.turn} ${e.dir === 'left' ? '⬅️' : '➡️'}` : EVENT_LABELS[e.id],
    at: e.p, lost: lost(e.id), event: true, state: e.state,
  }));
  return [...core, ...ev].sort((a, b) => a.at - b.at).map(({ at, ...rest }) => rest);
}
/**
 * 점수표: 구간별 감점 · 코스 이탈 · 합계. 총점 = 100 - 줄마다 보인 감점 합 (0점 아래로는 안 내려감) · HUD 💯 와 같은 값.
 * 실격한 줄은 fail (화면에 '실격'). failed: 판은 통과했지만 서버가 불합격으로 답함 (그때도 합격 색이 아님)
 */
export function licenseScorecard(s, { failed = s.status === 'failed' } = {}) {
  const rows = licenseSections(s).map(({ id, label, lost, event, fail }) => ({ id, label, lost, event, ...(fail ? { fail } : {}) }));
  const off = s.marks.filter((m) => m.id === 'off').reduce((a, m) => a + m.pts, 0);
  if (off) rows.push({ id: 'off', label: '코스 이탈', lost: off, event: false, ...(s.marks.some((m) => m.id === 'off' && m.fail) ? { fail: true } : {}) });
  const score = Math.max(0, 100 - rows.reduce((a, r) => a + r.lost, 0));
  return { rows, score, pass: PASS_SCORE, passed: !failed && score >= PASS_SCORE };
}

// HUD 에 보일 글: 지금 임무 · 큰 안내 (tone: go | stop | warn | ok) · 임무 목록
export function licenseTestHud(s, car = {}) {
  const missions = licenseSections(s);
  const kmh = Math.round(Math.abs(car.speed || 0) * SPEEDOMETER_KMH_PER_UNIT);
  let prompt = '', big = null, tone = 'go';
  const id = MISSIONS[s.mission]?.id, p = s.p;
  if (id === 'stop') {
    prompt = '"일시정지" 표지판 앞 정지선에서 멈췄다 가세요 (Space 브레이크)';
    if (p < 0.6 && s.t < 3) big = '출발! 🚦';
    else if (p > STOP_LINES.stop.p - 2.2) { big = s.held > 0 ? '좋아요, 잠깐 멈춤…' : '멈추세요! ✋'; tone = 'stop'; }
  } else if (id === 'light') {
    if (s.light === 'green') { prompt = '초록불! 교차로에서 왼쪽으로 도세요'; big = '초록불! 출발 🟢'; }
    else {
      prompt = '빨간불이에요. 정지선 앞에서 Space를 누른 채 기다리세요';
      if (s.stopped) { big = '기다리세요… 🔴'; tone = 'stop'; }
      else if (p > STOP_LINES.light.p - 5) { big = '빨간불! 멈추세요! 🛑'; tone = 'stop'; }
    }
  } else if (id === 'park') {
    prompt = `노란 ★ ${s.bay + 1}번 칸에 차를 넣고 멈추세요 (Space 브레이크 · S/↓ 후진)`;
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
  // 무작위 사건 안내가 기본 구간 안내보다 먼저
  const ev = s.status === 'running' && s.events.find((e) => e.state === 'now');
  if (ev?.id === 'crosswalk' && ev.ped < 1) {
    const who = PEDESTRIANS.find((w) => w.id === ev.who) ?? PEDESTRIANS[0];
    prompt = `${who.emoji} ${who.subj} 횡단보도를 건너요. 다 건널 때까지 횡단보도 앞에서 기다리세요`;
    big = ev.bad ? `${who.emoji} 보행자 보호! 감점 -${DEDUCT.event}` : `${who.emoji} ${who.subj} 건너요! 멈추세요 ✋`; tone = ev.bad ? 'warn' : 'stop';
  } else if (ev?.id === 'hazard') {
    const it = HAZARDS.find((h) => h.id === ev.thing) ?? HAZARDS[0];
    prompt = `${it.emoji} ${it.subj} 길을 건너요! Space 브레이크로 멈추세요`;
    big = `${it.emoji} 앗! ${it.subj} 건너요! 급정지! (Space)`; tone = 'stop';
  } else if (ev?.id === 'turn') {
    const left = ev.dir === 'left';
    prompt = `감독관 지시: 갈림길에서 ${left ? '왼쪽' : '오른쪽'} 길로 가세요 (가운데 섬을 ${left ? '오른쪽' : '왼쪽'}에 두고)`;
    big = left ? '⬅️ 왼쪽 길로!' : '오른쪽 길로! ➡️'; tone = 'go';
  }
  const offNow = car.x != null && !onCourse(car.x, car.z);
  if (s.status === 'running' && offNow) { big = '코스 이탈! 도로로 돌아가세요 ⚠️'; tone = 'warn'; }
  if (s.retry) { big = `한 번 더! ${s.retry.reason}`; tone = 'warn'; }
  const reaction = s.reaction && s.t - s.reaction.at <= RULES.reactionSecs ? examinerLine(s.reaction) : null;
  return {
    status: s.status, reason: s.reason, missions, prompt, big, tone, bay: s.bay + 1, light: s.light,
    controls: 'W/↑ 가속 · S/↓ 후진 · A/D 조향 · Space를 누르고 있으면 제동 후 정지 유지',
    examiner: reaction, retries: s.retries, retriesLeft: RULES.maxRetries - s.retries, stars: s.stars, score: s.score, passScore: PASS_SCORE,
    scorecard: s.status === 'running' ? null : licenseScorecard(s),
    time: Math.max(0, Math.ceil(RULES.timeLimit - s.t)), off: Math.round(s.off * 10) / 10, offMax: RULES.offCourseMax,
  };
}

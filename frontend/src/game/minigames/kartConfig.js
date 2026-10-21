// ============================================================
//  카트 레이스 튜닝 값 (한 곳에서만 고친다)
//  - 물리·드리프트·노면·난이도·카메라·경기 규칙 숫자를 여기 모아 둠. 게임 코드에 숫자를 흩뿌리지 않음
//  - 거리 m · 시간 초 · 속도 m/s · 각도 rad. 화면 km/h 는 toKmh() 한 곳에서만 바꿈 (아케이드 배율)
//  - DOM·Three.js 를 쓰지 않음 (Node 테스트에서 그대로 읽음)
// ============================================================

// 시뮬레이션 주파수: G0 oracle(tests/kartPhysics.test.js 'SIM_HZ oracle')로 60/90/120Hz 를 비교해 고른 가장 낮은 합격값
//  60Hz·90Hz 모두 120Hz 기준을 벗어남 (drift 위치 0.20m · 벽 반사 속도 0.127m/s · 옆 충돌 이벤트 수 · 3바퀴 기록 1 tick 초과)
//  → 규칙대로 120Hz. 카트 4대 × 120Hz 는 브라우저에서도 프레임당 0.1ms 안팎 (docs/performance/kart-benchmark-profile.md)
export const SIM_HZ = 120;
export const SIM_VERSION = 1;          // 물리·규칙 숫자가 바뀌면 올림 (trace·checksum 이 다른 버전과 섞이지 않게)
export const MAX_CATCHUP_STEPS = 8;    // 한 프레임에 따라잡는 최대 step 수 (남은 backlog 는 버림)
export const MAX_FRAME_DELTA = 0.25;   // 이보다 긴 프레임은 멈춤으로 보고 버림 (초)

// 화면 속도 = 물리 속도 × 9 (기존 HUD 와 같은 아케이드 배율). drift 45km/h 문턱도 이 변환을 씀
export const KMH_PER_MPS = 9;
export const toKmh = (mps) => mps * KMH_PER_MPS;
export const fromKmh = (kmh) => kmh / KMH_PER_MPS;

// 모든 카트(플레이어·AI)가 같은 값. 외형은 여기에 영향을 주지 않음
export const KART_PHYSICS = Object.freeze({
  maxSpeed: 14,          // 아스팔트 최고 속도 (부스터 없이)
  acceleration: 12,      // 정지 근처 가속 (최고 속도에 가까울수록 줄어듦)
  brakeForce: 24,        // 전진 중 브레이크 감속
  reverseSpeed: 4,       // 후진 최고 속도
  lowSpeedSteer: 2.5,    // 저속 최대 yaw (rad/s)
  highSpeedSteer: 1.45,  // 최고 속도 최대 yaw (rad/s)
  steerResponse: 9,      // 조향 입력 추종 빠르기 (1/s)
  grip: 9,               // 옆미끄러짐을 앞 방향으로 되돌리는 빠르기 (1/s)
  offroadGrip: 0.6,      // 잔디 grip 배율
  mass: 1,
});

export const KART_TUNING = Object.freeze({
  coastDrag: 0.7,          // 가속 안 할 때 자연 감속 (1/s)
  offroadDrag: 1.6,        // 잔디에서 목표 속도로 내려가는 빠르기 (1/s) — 순간 정지 없음
  overspeedDrag: 1.2,      // 부스터가 끝난 뒤 최고 속도로 돌아오는 빠르기 (1/s)
  reverseAccel: 7,
  stopSpeed: 0.3,          // 이보다 느리면 브레이크 → 후진 전환 · yaw 없음
  steerFullSpeed: 4,       // 이 속도부터 조향 yaw 가 100%
  maxLateralAccel: 24,     // 고속 급회전 yaw 상한 (yaw ≤ a/v)
  radius: 0.75,            // 모든 카트 같은 원형 collider
  speedCap: 21,            // 어떤 경우에도 넘지 않는 물리 속도 (부스터 포함)
});

// 노면: 중심선까지의 옆 거리로 판정. 모든 카트 같은 함수
export const TRACK_SHAPE = Object.freeze({
  halfRoad: 3,           // 아스팔트 반폭 (기존 W=6)
  curb: 0.6,             // 연석 폭
  wall: 7,               // 타이어 벽(수학 경계) = 중심선에서 이 거리
  samples: 480,          // 기존 N
  checkpoints: 8,        // finish 제외 순서형 gate 수
  laps: 3,
  pads: [70, 200, 330],  // 부스터 패드 샘플 번호 (기존 위치)
  padRadius: 1.6,
});
export const SURFACES = Object.freeze({
  asphalt: { speed: 1.0, grip: 1.0 },
  curb: { speed: 0.9, grip: 0.85 },
  grass: { speed: 0.45, grip: KART_PHYSICS.offroadGrip },
});

export const DRIFT = Object.freeze({
  minSpeed: fromKmh(45),   // 진입 최소 속도 (5 m/s)
  minSteer: 0.3,
  enterTime: 0.12,         // ENTERING 길이
  releaseTime: 0.12,       // RELEASE 동안 grip 이 돌아옴
  baseYaw: 1.0,           // SLIDING 중 드리프트 방향 기본 yaw (rad/s)
  steerYaw: 1.5,          // 조향에 따른 추가 yaw · 반대 조향은 yaw 를 줄여 slip 을 줄임
  enterKick: 0.8,          // ENTERING 동안 꼬리를 미는 추가 yaw
  yawGrowth: 0.15,         // 오래 꺾고 버틸수록 yaw 가 커짐 (초당) — 너무 오래 버티면 spin 위험
  grip: 3.8,               // SLIDING 중 진행 방향이 차체를 따라오는 빠르기 (1/s) — 낮을수록 더 미끄러짐
  maxYaw: 3.6,             // 드리프트 yaw 상한 (rad/s)
  drag: 0.18,              // SLIDING 중 속도 손실 (1/s)
  minSlip: 0.1,            // 이 slip 보다 작으면 charge 안 쌓임
  spinSlip: 0.85,          // 이 slip 을 넘긴 채 spinHold 동안 버티면 spin
  spinHold: 0.45,
  spinTime: 0.9,           // spin 지속
  spinYaw: 7,              // spin 중 회전 (rad/s)
  spinDrag: 2.2,
  chargeRate: 52,          // 유효 SLIDING 1초당 charge
  chargeMinSpeed: 4,
  minValidTime: 0.45,      // 이만큼 유효하게 미끄러져야 release boost
  releaseCooldown: 0.5,    // release/취소 뒤 다시 진입하기까지 (Space 연타 방지)
  tiers: [[90, 1.4], [60, 1.0], [30, 0.6]], // [charge 하한, boost 초]
});

export const BOOST = Object.freeze({
  padTime: 1.0,
  padCooldown: 2.0,        // 같은 카트가 같은 패드를 다시 밟기까지
  speedMul: 1.5,           // 부스터 중 목표 속도 배율 (speedCap 안)
  accel: 22,
  // 쌓기 규칙: 새 부스터는 남은 시간을 max(남은, 새 값) 으로 갱신 (더하지 않음) · 상한 maxRemaining
  stack: 'refresh-max',
  maxRemaining: 1.5,
});

export const COLLISION = Object.freeze({
  restitution: 0.3,
  damping: 0.85,           // 한 번 부딪혔을 때 속도 감쇠 하한
  dampingPerImpulse: 0.025, // impulse 1 m/s 당 속도 감쇠
  sfxCooldown: 0.3,        // 같은 카트 쌍 충돌 이벤트 간격
  aiPlayerImpulseScale: 0.55, // AI 가 플레이어를 미는 힘 상한 배율 (반복 밀어내기 방지)
  wallRestitution: 0.35,
  wallEventSpeed: 0.6,     // 벽 법선 속도가 이보다 크면 wall 이벤트
  wallCooldown: 0.3,
});

export const RECOVERY = Object.freeze({
  offTrackTime: 4,
  stuckTime: 3,
  stuckSpeed: 0.2,
  stuckThrottle: 0.5,
  stuckDisplacement: 0.25,
  penalty: 2,
  immunity: 1.5,
  candidates: [[0, 0], [0, -1.6], [0, 1.6], [-3, 0], [-3, -1.6], [-3, 1.6], [-6, 0], [-6, -1.6], [-6, 1.6]], // [뒤로 m, 옆 m]
  clearance: 1.8,          // 후보와 다른 카트 사이 최소 거리
});

export const RACE = Object.freeze({
  countdown: 3.0,          // 카트만 정확히 3.0초 잠금 (다른 미니게임은 base 기본값 그대로)
  goOverlay: 0.5,
  duration: 150,
  reverseWarn: 2,
  rewardByRank: [120, 80, 50, 30],
});

export const DIFFICULTIES = Object.freeze({
  BEGINNER: { reaction: 0.18, speedFactor: 0.84, steerNoise: 0.025, driftCurv: 0.9, driftSpeed: 6.5, boostStraight: 0.05 },
  NORMAL: { reaction: 0.12, speedFactor: 0.92, steerNoise: 0.015, driftCurv: 0.75, driftSpeed: 6, boostStraight: 0.09 },
  EXPERT: { reaction: 0.08, speedFactor: 1.0, steerNoise: 0.005, driftCurv: 0.6, driftSpeed: 5.6, boostStraight: 0.14 },
});
export const DEFAULT_DIFFICULTY = 'NORMAL';

// 같은 난이도 안의 성격: 주행선과 판단만 다름 (물리·collider·최고속도는 같음)
export const PERSONALITIES = Object.freeze({
  technician: { label: 'Technician', brakeLook: 1.15, apex: 1.2, entryWide: 0, block: 0, driftBias: 0, lookahead: 1.0 },
  bully: { label: 'Bully', brakeLook: 0.85, apex: 0.8, entryWide: 0, block: 1, driftBias: 0, lookahead: 0.95 },
  drifter: { label: 'Drifter', brakeLook: 1.0, apex: 0.6, entryWide: 1.1, block: 0, driftBias: 0.25, lookahead: 1.05 },
});

export const AI = Object.freeze({
  lookBase: 3.2, lookPerSpeed: 0.42,     // 조향 lookahead = base + v × perSpeed (m)
  curvNear: 6, curvFar: 26,              // 곡률을 재는 앞 구간 (m)
  curvSpeed: 1.0,                        // 목표 속도 = max × factor / (1 + curvSpeed × 누적 heading 변화)
  minTarget: 6.5,
  steerGain: 2.4,
  driftYaw: 2.0,                         // 드리프트로 코너를 돌 때 기대하는 yaw (목표 속도 계산)
  catchUp: 0.08,                         // 목표 속도 보정 상한 (±8%) · physics maxSpeed 는 그대로
  catchUpDead: 1.0,                      // 진행도 차이(gate 단위)가 이 안이면 보정 없음
  catchUpGap: 3.0,                       // dead zone 밖으로 이만큼 더 벌어지면 상한까지
  ttcAvoid: 1.4,                         // 앞차 충돌 예상 시간이 이보다 짧으면 추월/회피
  laneWidth: 1.7, laneMax: 2.2,
  playerClearance: 1.2,                  // AI 가 플레이어 옆에 붙지 않으려는 최소 간격
  stuckRecover: 2.2,
});

export const CAMERA = Object.freeze({
  back: 7, height: 3.6, aheadLook: 4, lookHeight: 0.8,
  posSpring: 6, aimSpring: 9,            // 1/s
  fovBoost: 8, fovSpeed: 14,             // 최고 속도 근처에서 +fovBoost 도
  driftOffset: 1.3,                      // slip 쪽으로 옆 이동 (m)
  shake: 0.35, shakeDecay: 7,
  minHeight: 1.2, minDistance: 3.2,
});

export const STEER_SENSITIVITY = Object.freeze({ low: 0.75, normal: 1.0, high: 1.3 });
export const DEFAULT_SENSITIVITY = 'normal';
// 키보드·손이 함께 쓰는 gain curve: 작은 입력은 부드럽게, 끝은 1 에서 자름
export function steerCurve(x, level = DEFAULT_SENSITIVITY) {
  const g = STEER_SENSITIVITY[level] ?? 1, a = Math.min(1, Math.abs(x));
  return Math.sign(x) * Math.min(1, a ** 1.15 * g);
}

export const INPUT_DEAD = 0.05; // 이보다 작은 입력은 실제 제어로 치지 않음 (inputMode 계산)

// 설정 확인: 테스트·개발에서 숫자를 잘못 바꾸면 바로 알게
export function validateConfig(p = KART_PHYSICS) {
  const keys = ['maxSpeed', 'acceleration', 'brakeForce', 'reverseSpeed', 'lowSpeedSteer', 'highSpeedSteer', 'steerResponse', 'grip', 'offroadGrip', 'mass'];
  const bad = keys.filter((k) => !(Number.isFinite(p[k]) && p[k] > 0));
  if (bad.length) throw new Error(`kart physics config invalid: ${bad.join(', ')}`);
  if (p.maxSpeed * BOOST.speedMul > KART_TUNING.speedCap + 1e-9) throw new Error('boost speed exceeds speedCap');
  return true;
}

// 완주 보상 (서버와 같은 공식 · 손님은 이걸로 이번 판만 갱신)
export function raceReward({ dnf, finishRank, finishTime }) {
  if (dnf || !finishRank) return 0;
  return RACE.rewardByRank[finishRank - 1] + Math.ceil(Math.max(0, RACE.duration - finishTime));
}

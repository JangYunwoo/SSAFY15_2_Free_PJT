// 오리배 페달 규칙 — 연타 빠르기(회/초) → 목표 속도, 봇과 같은 방식으로 목표까지 부드럽게 가속
// 키보드·마우스·터치·손(첨벙) 입력 모두 누를 때마다 taps 에 시각 하나 = 페달 한 번

// 레이스 전체 빠르기: 유저·봇·최고 속도·가속을 같은 비율로 (균형은 그대로, 레이스만 빨라짐)
export const SPEED = 1.3;
export const MAX_V = 9.5 * SPEED;
export const DRAG = 0.75;        // 물의 저항 (초당 비율)
export const ACCEL = 7 * SPEED;  // 목표 속도까지 초당 가속 (봇과 같음)
export const TAP_WINDOW = 1.0;   // 최근 몇 초 동안 누른 것을 셀지

// 연타 빠르기 → 목표 속도 (SPEED 곱하기 전 값). 4~5회/초 ≈ 봇 평균, 6~7회/초는 조금 더 빠르게
const CURVE = [[0, 0], [1, 2.0], [2, 3.8], [3, 5.3], [4, 6.75], [5, 7.3], [6, 7.7], [7, 8.1], [8, 8.7], [10, 9.5]].map(([r, v]) => [r, v * SPEED]);

export function pedalTarget(rate) {
  if (rate <= 0) return 0;
  for (let i = 1; i < CURVE.length; i++) {
    const [r1, v1] = CURVE[i];
    if (rate <= r1) { const [r0, v0] = CURVE[i - 1]; return v0 + (v1 - v0) * (rate - r0) / (r1 - r0); }
  }
  return MAX_V;
}

// 최근 창 안에서 누른 간격으로 빠르기를 잼 (개수로만 세면 4↔5처럼 계단이 져서 간격을 씀)
// 마지막으로 누른 뒤 시간이 흐를수록 1.3/경과시간 으로 떨어져서 (한 박자 늦는 정도는 봐줌), 멈추면 바로 느려짐
export function tapRate(taps, now) {
  while (taps.length && now - taps[0] > TAP_WINDOW) taps.shift();
  if (!taps.length) return 0;
  const since = Math.max(1e-3, now - taps[taps.length - 1]);
  const rate = taps.length < 2 ? 1 : (taps.length - 1) / Math.max(1e-3, taps[taps.length - 1] - taps[0]);
  return Math.min(rate, 1.3 / since);
}

// 저항을 받은 뒤 목표보다 느리면 목표까지 가속 (목표보다 빠르면 — 물살 등 — 저항으로만 줄어듦)
export function approach(v, target, dt) {
  return v < target ? Math.min(target, v + ACCEL * dt) : v;
}

// 봇 실력 (strongest: 첫 번째 상대는 조금 더 셈)
export const botSkill = (rand, strongest) => (6.2 + rand * 1.4 + (strongest ? 0.4 : 0)) * SPEED;

// 봇 목표 속도: 실력 + 흔들림 + 고무줄 (gap = 봇 z − 유저 z, +면 봇이 뒤)
export function aiTarget(skill, wob, t, gap, sprint) {
  let target = skill + Math.sin(t * 0.7 + wob) * 0.6 * SPEED;
  if (gap < -12) target *= 0.9; else if (gap > 10) target *= 1.12;
  if (sprint) target *= 1.03;
  return target;
}

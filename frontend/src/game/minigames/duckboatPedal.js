// 오리배 페달 규칙 — 연타 빠르기(회/초) → 목표 속도, 봇과 같은 방식으로 목표까지 부드럽게 가속
// 키보드·마우스·터치·손(첨벙) 입력 모두 누를 때마다 taps 에 시각 하나 = 페달 한 번
// 숫자는 shared/duckboat-race.json 한 곳 (멀티 서버도 같은 파일을 읽음)
import RULES from '../../../../shared/duckboat-race.json' with { type: 'json' };
import { rng } from '../rng.js';

export { RULES };
export const L = RULES.course.length;     // 결승선까지 거리 (-z 방향)
export const HW = RULES.course.halfWidth; // 물길 반폭
// 레이스 전체 빠르기: 유저·봇·최고 속도·가속을 같은 비율로 (균형은 그대로, 레이스만 빨라짐)
export const SPEED = RULES.speed;
// 유저 페달 힘: 같은 빠르기로 눌러도 이만큼 더 멀리 나감 + 누를 때마다 바로 밀어 줌 (KICK)
export const USER_POWER = RULES.userPower;
// 봇 빠르기: 1초 3번이면 2등 안팎, 그보다 빨리 누르면 1등
export const BOT_POWER = RULES.botPower;
export const MAX_V = RULES.maxSpeed * SPEED * USER_POWER;
export const KICK = RULES.kick * SPEED;          // 누르는 순간 바로 밀어 주는 힘
export const KICK_OVER = RULES.kickOver * SPEED; // 밀어 주기는 목표 속도 + 이만큼까지만 (연타로 끝없이 쌓이지 않게)
export const DRAG = RULES.drag;                  // 물의 저항 (초당 비율)
export const ACCEL = RULES.accel * SPEED;        // 목표 속도까지 초당 가속 (봇과 같음 · 저항과 맞서도 목표 속도까지 닿게 넉넉히)
export const TAP_WINDOW = RULES.tapWindow;       // 최근 몇 초 동안 누른 것을 셀지

// 연타 빠르기 → 목표 속도 (JSON 은 SPEED·USER_POWER 곱하기 전 값)
const CURVE = RULES.tapCurve.map(([r, v]) => [r, v * SPEED * USER_POWER]);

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
  return Math.min(rate, RULES.tapGrace / since);
}

// 누른 순간: 바로 앞으로 툭 (taps 에 이번 것을 넣은 뒤 부름)
export function tapKick(v, taps, now) {
  return Math.max(v, Math.min(MAX_V, v + KICK, pedalTarget(tapRate(taps, now)) + KICK_OVER));
}

// 저항을 받은 뒤 목표보다 느리면 목표까지 가속 (목표보다 빠르면 — 물살 등 — 저항으로만 줄어듦)
export function approach(v, target, dt) {
  return v < target ? Math.min(target, v + ACCEL * dt) : v;
}

// 봇 실력 (strongest: 첫 번째 상대는 조금 더 셈)
const B = RULES.bot;
export const botSkill = (rand, strongest) => (B.skillBase + rand * B.skillRange + (strongest ? B.strongestBonus : 0)) * SPEED * BOT_POWER;

// 봇 목표 속도: 실력 + 흔들림 + 고무줄 (gap = 봇 z − 유저 z, +면 봇이 뒤)
export function aiTarget(skill, wob, t, gap, sprint) {
  let target = skill + Math.sin(t * B.wobbleRate + wob) * B.wobble * SPEED * BOT_POWER;
  if (gap < B.aheadGap) target *= B.aheadMul; else if (gap > B.behindGap) target *= B.behindMul;
  if (sprint) target *= B.sprintMul;
  return target;
}

// 봇이 이 부표를 못 보고 지나치는지 (봇·부표마다 정해짐 — 서버도 같은 식)
export function botMisses(itemZ, boatIndex) {
  const v = Math.sin(itemZ * 12.9898 + boatIndex * 78.233) * 43758.5453;
  return v - Math.floor(v) <= B.missBuoy;
}

// 부표·통나무(감속)·물살(가속) 배치: 시드 하나면 어디서나 같은 배치 (멀티에서는 서버가 시드만 내려줌)
//  kind: 'buoy'(부딪히면 감속) | 'boost' · look: 'buoy' | 'log' | 'boost' · rot: 통나무 기울기 (통나무는 좌우로 둥실둥실 떠다님 · duckboatCourse.itemX)
export function itemLayout(seed) {
  const I = RULES.items, r = rng(seed), out = [];
  for (let z = I.start; z > -L + I.endMargin; z -= I.gapMin + r() * I.gapRange) {
    const k = r();
    const x = (r() * 2 - 1) * (HW - I.xMargin);
    if (k < I.obstacleChance) {
      const log = r() >= 1 - I.logChance;
      out.push({ kind: 'buoy', look: log ? 'log' : 'buoy', x, z, r: I.buoyRadius, rot: log ? r() - 0.5 : 0 });
    } else out.push({ kind: 'boost', look: 'boost', x, z, r: I.boostRadius, rot: 0 });
  }
  return [...out, ...extraLayout(seed)];
}

// 소용돌이(빨려 들며 느려짐) · 아이템 상자(주우면 랜덤 아이템 · 가짜 상자는 꽥!): 위 배치와 따로 굴리는 난수
//  소용돌이는 코스를 from~to 비율 구간에 고르게 나눠 하나씩 + jitter 만큼 흔듦
//  아이템 상자는 rows 줄 · 줄마다 perRow 개를 가로로 (누구나 하나는 주울 수 있게) · 줄마다 하나쯤 가짜 상자
export function extraLayout(seed) {
  const W = RULES.whirl, B = RULES.box, r = rng((seed ^ 0x2545f491) >>> 0), out = [];
  for (let k = 0; k < W.count; k++) {
    const f = W.count > 1 ? W.from + (W.to - W.from) * k / (W.count - 1) : W.from;
    const z = -L * f + (r() * 2 - 1) * W.jitter, x = (r() * 2 - 1) * (HW - W.xMargin);
    out.push({ kind: 'whirl', look: 'whirl', x, z, r: W.radius, rot: 0 });
  }
  for (let k = 0; k < B.rows; k++) {
    const f = B.rows > 1 ? B.from + (B.to - B.from) * k / (B.rows - 1) : B.from;
    const z = -L * f + (r() * 2 - 1) * B.jitter;
    const fake = r() < B.fakeChance ? Math.floor(r() * B.perRow) : -1;
    for (let j = 0; j < B.perRow; j++) {
      const x = (j - (B.perRow - 1) / 2) * B.spread + (r() * 2 - 1) * B.wobble;
      const kind = j === fake ? 'fake' : 'box';
      out.push({ kind, look: kind, x, z, r: B.radius, rot: 0 });
    }
  }
  return out;
}

// 리듬 페달: 왼발(1) · 오른발(2)을 번갈아, 박자(간격)를 고르게 밟으면 콤보 +1 · combo 번이면 리듬 부스트
//  foot 0(스페이스 · 클릭 등 한 키)은 페달만 되고 콤보는 0 · 같은 발 두 번 · 박자가 흔들리면 1부터 다시
//  state: { foot, last, gap, combo } → 새 state 와 boost(이번에 부스트가 터졌는지)
export function rhythmStep(state, foot, now) {
  const R = RULES.rhythm;
  if (!foot) return { state: { foot: 0, last: now, gap: 0, combo: 0 }, boost: false };
  const gap = now - state.last;
  const steady = foot !== state.foot && state.foot !== 0 && gap >= R.minGap && gap <= R.maxGap
    && (state.gap <= 0 || Math.abs(gap - state.gap) <= R.tolerance * state.gap);
  const combo = steady ? state.combo + 1 : 1;
  const boost = combo >= R.combo;
  return { state: { foot, last: now, gap: gap >= R.minGap && gap <= R.maxGap ? gap : 0, combo: boost ? 0 : combo }, boost };
}

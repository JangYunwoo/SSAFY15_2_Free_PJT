import { RULES, L, HW, SPEED, MAX_V, DRAG, pedalTarget, tapRate, tapKick, approach, aiTarget, botSkill, botMisses, itemLayout, rhythmStep } from './duckboatPedal.js';
import { rng } from '../rng.js';

// ============================================================
//  오리배 레이스 계산 (순수 · 그리기·소리 없음) — 혼자 하기 화면과 멀티 서버(DuckboatMatch.java)가 같은 규칙
//   createRace({ seed, humans }) → stepRace(race, dt) 반복. 사람 배는 tap()·steer() 로 조종, 나머지는 봇
//   난수는 seed 로만 (같은 seed·같은 입력이면 어디서나 같은 결과) · 화면 효과는 race.events 로 알려 줌
//   서버와 맞추려고 고정 간격(STEP)으로 계산: advance(race, dt) 가 쌓아 두었다가 STEP 씩 진행
// ============================================================
const { bump: BUMP, boost: BOOST, steer: STEER, items: ITEMS, course: C, whirl: WHIRL, cannon: CANNON } = RULES;
export const STEP = 1 / 60;
const MAX_STEPS = 8; // 한 프레임이 길어도 (탭 전환 등) 따라잡기는 이만큼만

// 출발 레인: n척을 2.2 간격으로, 사람(앞쪽 번호)부터 가운데 레인
export function startLanes(n) {
  const lanes = Array.from({ length: n }, (_, i) => -((n - 1) * 1.1) + i * 2.2);
  const mid = Math.floor((n - 1) / 2);
  const order = [mid, ...Array.from({ length: n }, (_, i) => i).filter((i) => i !== mid)];
  return order.map((k) => lanes[k]);
}

// humans: 앞에서부터 사람 배 수 (0번 배부터). 봇 실력도 모든 배에 미리 정해 둠 → 사람이 나가면 그 배를 봇이 이어 달림
export function createRace({ seed, boats = RULES.maxBoats, humans = 1 }) {
  const rand = rng((seed ^ 0x5bd1e995) >>> 0), xs = startLanes(boats);
  const list = xs.map((x, i) => ({
    i, human: i < humans, x, z: 2, v: 0, steer: 0, done: false, rank: 0, finishT: 0, bump: 0, boost: 0, taps: [],
    rhythm: { foot: 0, last: -1, gap: 0, combo: 0 }, whirl: false, item: 0, itemT: 0,
    skill: botSkill(rand(), i === humans), wob: rand() * 6, aim: x,
  }));
  return { t: 0, acc: 0, seed, items: itemLayout(seed), boats: list, finished: 0, rand, events: [] };
}

// 페달 한 번 (사람 배만 · 결승한 뒤엔 무시) · foot: 0 = 한 키(스페이스 등), 1 = 왼발, 2 = 오른발
//  왼발 · 오른발을 고른 박자로 번갈아 밟으면 리듬 콤보 → 리듬 부스트 (duckboatPedal.rhythmStep)
export function tap(race, i, foot = 0) {
  const b = race.boats[i];
  if (!b || !b.human || b.done) return false;
  b.taps.push(race.t);
  b.v = tapKick(b.v, b.taps, race.t);
  const f = foot === 1 || foot === 2 ? foot : 0;
  const r = rhythmStep(b.rhythm, f, race.t);
  b.rhythm = r.state;
  if (r.boost) { b.boost = Math.max(b.boost, RULES.rhythm.boostSeconds); race.events.push({ type: 'rhythm', i: b.i }); }
  return true;
}
// 물대포: 가진 배가 쏨 → 앞쪽 range 안 · 좌우 width 안에서 가장 가까운 배가 물을 맞고 느려지며 옆으로 밀림 (없으면 헛방)
export function useItem(race, i) {
  const b = race.boats[i];
  if (!b || b.done || !b.item) return false;
  b.item = 0; b.itemT = 0;
  const target = cannonTarget(race, b);
  if (target) {
    target.v *= CANNON.speedMul; target.bump = Math.max(target.bump, CANNON.bump);
    target.x += Math.sign(target.x - b.x || 1) * CANNON.push;
    target.x = Math.min(HW - C.boatMargin, Math.max(-HW + C.boatMargin, target.x));
  }
  race.events.push({ type: 'splash', i: b.i, target: target ? target.i : -1 });
  return true;
}
// 물대포가 맞힐 배 (앞쪽 = z 가 더 작음)
export function cannonTarget(race, b) {
  let best = null, bestGap = Infinity;
  for (const c of race.boats) {
    if (c === b || c.done) continue;
    const gap = b.z - c.z;
    if (gap < 0.5 || gap > CANNON.range || Math.abs(c.x - b.x) > CANNON.width) continue;
    if (gap < bestGap) { bestGap = gap; best = c; }
  }
  return best;
}
export function steer(race, i, dir) {
  const b = race.boats[i];
  if (b?.human) b.steer = dir < 0 ? -1 : dir > 0 ? 1 : 0;
}
// 사람이 나감 → 그 배는 봇이 이어 달림
export function toBot(race, i) {
  const b = race.boats[i];
  if (b) { b.human = false; b.aim = b.x; b.taps = []; }
}

// 프레임 시간만큼 STEP 단위로 진행 (남은 시간은 다음 프레임으로)
export function advance(race, dt) {
  race.acc = Math.min(race.acc + dt, STEP * MAX_STEPS);
  let n = 0;
  while (race.acc >= STEP - 1e-9) { race.acc -= STEP; stepRace(race, STEP); n++; }
  return n;
}

export function stepRace(race, dt) {
  race.t += dt;
  const sprint = race.t > RULES.duration * 0.75; // 마지막 25% 시간은 봇 막판 스퍼트
  const humans = race.boats.filter((b) => b.human);
  for (const b of race.boats) {
    if (b.human) { if (!b.done) b.v = approach(b.v, pedalTarget(tapRate(b.taps, race.t)), dt); }
    else botStep(race, b, dt, humans, sprint);
    // 물의 저항
    b.v *= Math.exp(-(b.done ? RULES.finishedDrag : DRAG) * dt);
    if (b.boost > 0) { b.boost -= dt; b.v = Math.min(MAX_V + BOOST.extra * SPEED, b.v + BOOST.accel * SPEED * dt); }
    if (b.bump > 0) b.bump -= dt;
    if (b.item) b.itemT += dt;
    b.x += b.steer * (STEER.base + b.v * STEER.perSpeed) * dt;
    b.x = Math.min(HW - C.boatMargin, Math.max(-HW + C.boatMargin, b.x));
    b.z -= b.v * dt;
    // 장애물 / 물살 / 소용돌이 / 물대포 상자
    let inWhirl = false;
    for (const it of race.items) {
      if (it.kind === 'whirl') {
        // 소용돌이: 반경 안이면 가운데로 끌려가고 물의 저항이 커짐 (방향키로 빠져나옴)
        if (Math.abs(b.z - it.z) > it.r || Math.abs(b.x - it.x) > it.r) continue;
        inWhirl = true;
        b.x += (it.x - b.x) * WHIRL.pull * dt;
        b.v *= Math.exp(-WHIRL.drag * dt);
        continue;
      }
      if (Math.abs(b.z - it.z) > ITEMS.hitDepth || Math.abs(b.x - it.x) > it.r + ITEMS.hitPad) continue;
      if (it.kind === 'cannon') {
        if (!b.item && !b.done) { b.item = 1; b.itemT = 0; race.events.push({ type: 'pickup', i: b.i }); }
      } else if (it.kind === 'buoy' && b.bump <= 0) {
        b.v *= BUMP.speedMul; b.bump = BUMP.seconds; b.x += Math.sign(b.x - it.x || 1) * BUMP.push; // 부딪히면 느려지지만 다시 따라잡을 만큼
        race.events.push({ type: 'bump', i: b.i });
      } else if (it.kind === 'boost' && b.boost <= 0) {
        b.boost = BOOST.seconds;
        race.events.push({ type: 'boost', i: b.i });
      }
    }
    if (inWhirl && !b.whirl) race.events.push({ type: 'whirl', i: b.i });
    b.whirl = inWhirl;
    // 결승
    if (!b.done && b.z <= -L) {
      b.done = true; b.rank = ++race.finished; b.finishT = race.t; b.steer = 0;
      race.events.push({ type: 'finish', i: b.i, rank: b.rank });
    }
  }
  // 배끼리 부딪힘
  const bs = race.boats;
  for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) {
    const a = bs[i], c = bs[j];
    const dx = c.x - a.x, dz = c.z - a.z;
    if (Math.abs(dx) < 1.35 && Math.abs(dz) < 1.9) {
      const push = (1.35 - Math.abs(dx)) / 2 * Math.sign(dx || 1);
      a.x -= push; c.x += push;
      if (Math.abs(dz) < 1.5) { const back = dz > 0 ? c : a; back.v *= 0.97; }
    }
  }
}

// 봇: 실력 + 흔들림 + 고무줄(가장 가까운 사람 기준으로 너무 앞서면 살짝 늦추고, 뒤처지면 힘냄) · 부표 피하기, 물살 노리기
function botStep(race, b, dt, humans, sprint) {
  if (b.done) { b.steer = 0; return; }
  let gap = 0, best = Infinity;
  for (const h of humans) { const d = b.z - h.z; if (Math.abs(d) < best) { best = Math.abs(d); gap = d; } }
  b.v = approach(b.v, aiTarget(b.skill, b.wob, race.t, gap, sprint), dt);
  let aim = b.aim;
  for (const it of race.items) {
    const ahead = b.z - it.z;
    if (ahead < 0.5 || ahead > 9) continue;
    // 봇도 부표 다섯 개 중 하나쯤은 못 보고 지나침 (봇·부표마다 정해짐)
    if ((it.kind === 'buoy' || it.kind === 'whirl') && Math.abs(it.x - b.x) < it.r + 0.9 && !botMisses(it.z, b.i)) { aim = it.x + (b.x >= it.x ? 1 : -1) * (it.r + 1.4); if (Math.abs(aim) > HW - 1) aim = it.x - Math.sign(aim) * (it.r + 1.4); break; }
    if (it.kind === 'boost' && Math.abs(it.x - b.x) < 3 && race.rand() < 0.5) { aim = it.x; break; }
  }
  // 물대포: 들고 botDelay 초 지나서 앞에 맞힐 배가 botMinGap 보다 멀리 있으면 쏨 (난수 안 씀)
  if (b.item && b.itemT >= CANNON.botDelay) { const c = cannonTarget(race, b); if (c && b.z - c.z >= CANNON.botMinGap) useItem(race, b.i); }
  if (race.rand() < dt * 0.3) b.aim = (race.rand() * 2 - 1) * (HW - 2);
  const d = aim - b.x;
  b.steer = Math.abs(d) < 0.25 ? 0 : Math.sign(d) * Math.min(1, Math.abs(d));
}

// 지금 순위 (결승한 배는 그 순위, 나머지는 앞에 있는 순서)
export function liveRanks(race) {
  const order = [...race.boats].sort((a, b) => (a.done !== b.done ? (a.done ? -1 : 1) : a.done ? a.rank - b.rank : a.z - b.z));
  const out = new Array(race.boats.length);
  order.forEach((b, k) => { out[b.i] = k + 1; });
  return out;
}

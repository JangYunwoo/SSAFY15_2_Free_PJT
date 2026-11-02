import { RULES, L, HW, SPEED, MAX_V, DRAG, pedalTarget, tapRate, tapKick, approach, aiTarget, botSkill, botMisses, itemLayout, rhythmStep } from './duckboatPedal.js';
import { rng } from '../rng.js';
import { courseLayout, currentAt, currentZone, driftSpeed, shipX, itemX, rollItem, ITEM_NAMES, itemCode } from './duckboatCourse.js';

// ============================================================
//  오리배 레이스 계산 (순수 · 그리기·소리 없음) — 혼자 하기 화면과 멀티 서버(DuckboatRace.java)가 같은 규칙
//   createRace({ seed, humans }) → stepRace(race, dt) 반복. 사람 배는 tap()·steer()·useItem() 으로 조종, 나머지는 봇
//   난수는 seed 로만 (같은 seed·같은 입력이면 어디서나 같은 결과) · 화면 효과는 race.events 로 알려 줌
//   서버와 맞추려고 고정 간격(STEP)으로 계산: advance(race, dt) 가 쌓아 두었다가 STEP 씩 진행
//   코스: 굽은 물길(바깥으로 밀림) · 물살 구간(연어처럼 거슬러 오르기 / 순풍) · 유람선 · 떠다니는 통나무 · 아이템 상자
//   시간이 얼마 안 남으면 한강 구조대가 끌어 줘서 페달을 밟고 있는 배는 모두 골인 (TOW)
// ============================================================
const { bump: BUMP, boost: BOOST, steer: STEER, items: ITEMS, course: C, whirl: WHIRL, cannon: CANNON, cruise: SHIP, loot: LOOT, tow: TOW } = RULES;
export const STEP = 1 / 60;
const MAX_STEPS = 8; // 한 프레임이 길어도 (탭 전환 등) 따라잡기는 이만큼만
const CURSE = itemCode('curse');

// 출발 레인: n척을 2.2 간격으로, 사람(앞쪽 번호)부터 가운데 레인
export function startLanes(n) {
  const lanes = Array.from({ length: n }, (_, i) => -((n - 1) * 1.1) + i * 2.2);
  const mid = Math.floor((n - 1) / 2);
  const order = [mid, ...Array.from({ length: n }, (_, i) => i).filter((i) => i !== mid)];
  return order.map((k) => lanes[k]);
}

// humans: 앞에서부터 사람 배 수 (0번 배부터). 봇 실력도 모든 배에 미리 정해 둠 → 사람이 나가면 그 배를 봇이 이어 달림
//  배마다 걸린 효과 (초): dive 잠수 · giant 대왕 고무오리 · curse 방향 반대 · spin 바나나에 미끄러짐 · peck 비둘기 떼
export function createRace({ seed, boats = RULES.maxBoats, humans = 1 }) {
  const rand = rng((seed ^ 0x5bd1e995) >>> 0), xs = startLanes(boats);
  const list = xs.map((x, i) => ({
    i, human: i < humans, x, z: 2, v: 0, steer: 0, done: false, rank: 0, finishT: 0, bump: 0, boost: 0, taps: [],
    rhythm: { foot: 0, last: -1, gap: 0, combo: 0 }, whirl: false, item: 0, itemT: 0,
    dive: 0, giant: 0, curse: 0, spin: 0, peck: 0, tow: false, edge: false, wake: false, cur: -1, lastTap: -1e9,
    skill: botSkill(rand(), i === humans), wob: rand() * 6, aim: x,
  }));
  const { currents, ships } = courseLayout(seed);
  return { t: 0, acc: 0, seed, items: itemLayout(seed), currents, ships, drops: [], boats: list, finished: 0, rand, loot: rng((seed ^ 0x1b873593) >>> 0), events: [] };
}

// 페달 한 번 (사람 배만 · 결승한 뒤엔 무시) · foot: 0 = 한 키(스페이스 등), 1 = 왼발, 2 = 오른발
//  왼발 · 오른발을 고른 박자로 번갈아 밟으면 리듬 콤보 → 리듬 부스트 (duckboatPedal.rhythmStep)
export function tap(race, i, foot = 0) {
  const b = race.boats[i];
  if (!b || !b.human || b.done) return false;
  b.taps.push(race.t); b.lastTap = race.t;
  b.v = tapKick(b.v, b.taps, race.t);
  const f = foot === 1 || foot === 2 ? foot : 0;
  const r = rhythmStep(b.rhythm, f, race.t);
  b.rhythm = r.state;
  if (r.boost) { b.boost = Math.max(b.boost, RULES.rhythm.boostSeconds); race.events.push({ type: 'rhythm', i: b.i }); }
  return true;
}
// 들고 있는 아이템 쓰기 (한 키 · F): 종류마다 효과 — duckboatCourse.ITEM_NAMES
//  cannon 물대포(앞 배) · dive 잠수(다 피함) · rocket 로켓 오리발 · banana 바나나 껍질(뒤에 떨굼) · pigeon 빵가루(1등 배에 비둘기 떼) · giant 대왕 고무오리
export function useItem(race, i) {
  const b = race.boats[i];
  if (!b || b.done || !b.item) return false;
  const name = ITEM_NAMES[b.item - 1];
  b.item = 0; b.itemT = 0;
  if (name === 'cannon') {
    const target = cannonTarget(race, b);
    if (target) {
      target.v *= CANNON.speedMul; target.bump = Math.max(target.bump, CANNON.bump);
      target.x += Math.sign(target.x - b.x || 1) * CANNON.push;
      clampX(target);
    }
    race.events.push({ type: 'splash', i: b.i, target: target ? target.i : -1 });
  } else if (name === 'dive') { b.dive = RULES.dive.seconds; race.events.push({ type: 'dive', i: b.i }); }
  else if (name === 'rocket') { b.boost = Math.max(b.boost, RULES.rocket.seconds); race.events.push({ type: 'rocket', i: b.i }); }
  else if (name === 'banana') {
    race.drops.push({ x: b.x, z: b.z + RULES.banana.back, t: race.t, by: b.i });
    if (race.drops.length > RULES.banana.max) race.drops.shift();
    race.events.push({ type: 'banana', i: b.i });
  } else if (name === 'pigeon') {
    const target = pigeonTarget(race, b);
    if (target) target.peck = RULES.pigeon.seconds;
    race.events.push({ type: 'pigeon', i: b.i, target: target ? target.i : -1 });
  } else if (name === 'giant') { b.giant = RULES.giant.seconds; race.events.push({ type: 'giant', i: b.i }); }
  else { b.curse = RULES.curse.seconds; race.events.push({ type: 'curse', i: b.i }); }
  return true;
}
// 물대포가 맞힐 배 (앞쪽 = z 가 더 작음 · 잠수한 배는 못 맞힘)
export function cannonTarget(race, b) {
  let best = null, bestGap = Infinity;
  for (const c of race.boats) {
    if (c === b || c.done || c.dive > 0) continue;
    const gap = b.z - c.z;
    if (gap < 0.5 || gap > CANNON.range || Math.abs(c.x - b.x) > CANNON.width) continue;
    if (gap < bestGap) { bestGap = gap; best = c; }
  }
  return best;
}
// 비둘기 떼가 갈 배: 나 말고 맨 앞 배 (내가 1등이면 바로 뒤 배) · 잠수한 배 · 골인한 배는 빼고
export function pigeonTarget(race, b) {
  let lead = null, near = null;
  for (const c of race.boats) {
    if (c === b || c.done || c.dive > 0) continue;
    if (!lead || c.z < lead.z) lead = c;
    if (c.z >= b.z && (!near || c.z < near.z)) near = c;
  }
  return lead && lead.z < b.z ? lead : near;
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

function clampX(b) { b.x = Math.min(HW - C.boatMargin, Math.max(-HW + C.boatMargin, b.x)); }
// 내 앞에 있는 배 수 (골인한 배 포함) — 아이템 뽑기
function aheadOf(race, b) {
  let n = 0;
  for (const c of race.boats) if (c !== b && (c.done || c.z < b.z)) n++;
  return n;
}

export function stepRace(race, dt) {
  race.t += dt;
  const sprint = race.t > RULES.duration * 0.75; // 마지막 25% 시간은 봇 막판 스퍼트
  const humans = race.boats.filter((b) => b.human);
  // 오래된 바나나 껍질은 가라앉음
  for (let k = race.drops.length - 1; k >= 0; k--) if (race.t - race.drops[k].t > RULES.banana.life) race.drops.splice(k, 1);
  const towAt = RULES.duration * TOW.from, deadline = RULES.duration - TOW.margin;
  for (const b of race.boats) {
    const zPrev = b.z;
    if (b.human) { if (!b.done) b.v = approach(b.v, pedalTarget(tapRate(b.taps, race.t)), dt); }
    else botStep(race, b, dt, humans, sprint);
    // 물의 저항 (비둘기 떼가 붙으면 더)
    b.v *= Math.exp(-(b.done ? RULES.finishedDrag : DRAG) * dt);
    if (b.peck > 0) { b.peck -= dt; b.v *= Math.exp(-RULES.pigeon.drag * dt); }
    if (b.boost > 0) { b.boost -= dt; b.v = Math.min(MAX_V + BOOST.extra * SPEED, b.v + BOOST.accel * SPEED * dt); }
    if (b.bump > 0) b.bump -= dt;
    if (b.dive > 0) b.dive -= dt;
    if (b.giant > 0) b.giant -= dt;
    if (b.curse > 0) b.curse -= dt;
    if (b.spin > 0) b.spin -= dt;
    if (b.item) b.itemT += dt;
    // 방향 (바나나에 미끄러지는 동안은 안 먹힘 · 저주면 반대로) + 굽은 곳에서 바깥으로 밀림
    const st = b.spin > 0 ? 0 : b.curse > 0 ? -b.steer : b.steer;
    b.x += st * (STEER.base + b.v * STEER.perSpeed) * dt;
    if (!b.done) b.x += driftSpeed(b.z, b.v) * dt;
    b.z -= b.v * dt;
    const under = b.dive > 0;
    if (!b.done) {
      // 물살 (+ 면 뒤로 밀림 · 잠수하면 물살 아래로 빠져나감)
      const zone = currentZone(race.currents, b.z);
      if (zone >= 0 && zone !== b.cur) race.events.push({ type: 'current', i: b.i, up: race.currents[zone].push > 0 });
      b.cur = zone;
      if (!under) b.z += currentAt(race.currents, b.x, b.z) * dt;
      // 유람선: 배에 부딪히면 쿵 + 튕겨 나감, 지나간 뒤 물결(뒤쪽)은 옆으로 밀고 느리게 (잠수 · 대왕 오리는 끄떡없음)
      let inWake = false;
      if (!under && b.giant <= 0) for (const s of race.ships) {
        const dx = b.x - shipX(s, race.t), dz = b.z - s.z;
        if (Math.abs(dz) < SHIP.halfWidth + 0.9 && Math.abs(dx) < SHIP.halfLength + 0.6) {
          if (b.bump <= 0) {
            b.v *= SHIP.speedMul; b.bump = BUMP.seconds; b.z += Math.sign(dz || 1) * SHIP.knock; b.x += s.dir * BUMP.push;
            race.events.push({ type: 'ship', i: b.i });
          }
          continue;
        }
        const behind = -s.dir * dx;
        if (behind > SHIP.halfLength && behind < SHIP.halfLength + SHIP.wakeLength && Math.abs(dz) < SHIP.wakeDepth) {
          inWake = true; b.x += s.dir * SHIP.wakePush * dt; b.v *= Math.exp(-SHIP.wakeDrag * dt);
        }
      }
      if (inWake && !b.wake) race.events.push({ type: 'wake', i: b.i });
      b.wake = inWake;
    }
    // 물길 가장자리 밧줄에 쓸리면 느려짐
    const edge = !b.done && Math.abs(b.x) >= HW - C.boatMargin;
    clampX(b);
    if (edge) b.v *= Math.exp(-C.edgeDrag * dt);
    if (edge && !b.edge) race.events.push({ type: 'edge', i: b.i });
    b.edge = edge;
    // 장애물 / 물살 / 소용돌이 / 아이템 상자 (잠수 중엔 다 지나침)
    let inWhirl = false;
    if (!under) for (const it of race.items) {
      if (it.kind === 'whirl') {
        // 소용돌이: 반경 안이면 가운데로 끌려가고 물의 저항이 커짐 (방향키로 빠져나옴)
        if (Math.abs(b.z - it.z) > it.r || Math.abs(b.x - it.x) > it.r) continue;
        inWhirl = true;
        b.x += (it.x - b.x) * WHIRL.pull * dt;
        b.v *= Math.exp(-WHIRL.drag * dt);
        continue;
      }
      const ix = itemX(it, race.t);
      if (Math.abs(b.z - it.z) > ITEMS.hitDepth || Math.abs(b.x - ix) > it.r + ITEMS.hitPad) continue;
      if (it.kind === 'box') {
        if (!b.item && !b.done) {
          const code = rollItem(race.loot(), aheadOf(race, b), race.boats.length);
          if (code === CURSE) { b.curse = RULES.curse.seconds; race.events.push({ type: 'curse', i: b.i }); }
          else { b.item = code; b.itemT = 0; race.events.push({ type: 'pickup', i: b.i, item: code }); }
        }
      } else if ((it.kind === 'buoy' || it.kind === 'fake') && b.bump <= 0 && b.giant <= 0) {
        // 부딪히면 느려지지만 다시 따라잡을 만큼 · 가짜 상자는 꽥! 하고 더 느려짐
        b.v *= it.kind === 'fake' ? RULES.fake.speedMul : BUMP.speedMul; b.bump = BUMP.seconds; b.x += Math.sign(b.x - ix || 1) * BUMP.push;
        race.events.push({ type: it.kind === 'fake' ? 'fake' : 'bump', i: b.i });
      } else if (it.kind === 'boost' && b.boost <= 0) {
        b.boost = BOOST.seconds;
        race.events.push({ type: 'boost', i: b.i });
      }
    }
    if (inWhirl && !b.whirl) race.events.push({ type: 'whirl', i: b.i });
    b.whirl = inWhirl;
    // 바나나 껍질: 밟으면 미끄러져 뱅글 (잠수 · 대왕 오리는 그냥 지나감)
    if (!under && b.giant <= 0 && !b.done) for (let k = 0; k < race.drops.length; k++) {
      const d = race.drops[k];
      if (Math.abs(b.z - d.z) > 1 || Math.abs(b.x - d.x) > RULES.banana.radius + 0.5) continue;
      b.v *= RULES.banana.speedMul; b.spin = RULES.banana.spin; b.bump = Math.max(b.bump, BUMP.seconds);
      race.drops.splice(k, 1);
      race.events.push({ type: 'slip', i: b.i });
      break;
    }
    // 한강 구조대: 시간이 얼마 안 남으면 아직 못 온 배를 (사람은 계속 페달 밟는 배만) 끌어 줘서 모두 시간 안에 골인
    if (!b.done && race.t >= towAt && (!b.human || race.t - b.lastTap <= TOW.idle)) {
      const need = Math.max(TOW.minSpeed, (b.z + L) / Math.max(0.5, deadline - race.t));
      const floor = zPrev - need * dt;
      if (b.z > floor) { b.z = floor; if (!b.tow) { b.tow = true; race.events.push({ type: 'tow', i: b.i }); } }
    }
    // 결승
    if (!b.done && b.z <= -L) {
      b.done = true; b.rank = ++race.finished; b.finishT = race.t; b.steer = 0;
      race.events.push({ type: 'finish', i: b.i, rank: b.rank });
    }
  }
  // 배끼리 부딪힘 (잠수한 배는 밑으로 지나감 · 대왕 고무오리는 작은 배를 옆으로 튕겨 냄)
  const bs = race.boats;
  for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) {
    const a = bs[i], c = bs[j];
    if (a.dive > 0 || c.dive > 0) continue;
    const big = (a.giant > 0) !== (c.giant > 0) ? (a.giant > 0 ? a : c) : null;
    const reach = big ? RULES.giant.reach : 0;
    const dx = c.x - a.x, dz = c.z - a.z;
    if (Math.abs(dx) >= 1.35 + reach || Math.abs(dz) >= 1.9 + reach) continue;
    if (big) {
      const small = big === a ? c : a;
      small.x += Math.sign(small.x - big.x || 1) * (1.35 + reach - Math.abs(dx)); clampX(small);
      if (small.bump <= 0 && !small.done) {
        small.v *= RULES.giant.speedMul; small.bump = BUMP.seconds;
        race.events.push({ type: 'squash', i: big.i, target: small.i });
      }
      continue;
    }
    const push = (1.35 - Math.abs(dx)) / 2 * Math.sign(dx || 1);
    a.x -= push; c.x += push;
    if (Math.abs(dz) < 1.5) { const back = dz > 0 ? c : a; back.v *= 0.97; }
  }
}

// 봇: 실력 + 흔들림 + 고무줄(가장 가까운 사람 기준으로 너무 앞서면 살짝 늦추고, 뒤처지면 힘냄) · 부표 피하기, 물살 노리기
//  물살 구간 앞에선 잔잔한 쪽(거슬러 오를 때) / 센 쪽(순풍일 때)으로 · 아이템은 들고 botDelay 초 뒤에 씀
function botStep(race, b, dt, humans, sprint) {
  if (b.done) { b.steer = 0; return; }
  let gap = 0, best = Infinity;
  for (const h of humans) { const d = b.z - h.z; if (Math.abs(d) < best) { best = Math.abs(d); gap = d; } }
  b.v = approach(b.v, aiTarget(b.skill, b.wob, race.t, gap, sprint), dt);
  let aim = b.aim, dodged = false;
  for (const c of race.currents) if (b.z < c.z0 + 12 && b.z > c.z1) { aim = (c.push > 0 ? c.side : -c.side) * (HW - 2); break; }
  for (const it of race.items) {
    const ahead = b.z - it.z;
    if (ahead < 0.5 || ahead > 9) continue;
    const ix = itemX(it, race.t);
    // 봇도 부표 다섯 개 중 하나쯤은 못 보고 지나침 (봇·부표마다 정해짐)
    if ((it.kind === 'buoy' || it.kind === 'whirl') && Math.abs(ix - b.x) < it.r + 0.9 && !botMisses(it.z, b.i)) { aim = ix + (b.x >= ix ? 1 : -1) * (it.r + 1.4); if (Math.abs(aim) > HW - 1) aim = ix - Math.sign(aim) * (it.r + 1.4); dodged = true; break; }
    if (it.kind === 'boost' && Math.abs(ix - b.x) < 3 && race.rand() < 0.5) { aim = ix; dodged = true; break; }
  }
  if (!dodged) for (const d of race.drops) {
    const ahead = b.z - d.z;
    if (ahead > 0.5 && ahead < 7 && Math.abs(d.x - b.x) < 1.4) { aim = d.x + (b.x >= d.x ? 1.8 : -1.8); break; }
  }
  // 아이템: 물대포는 앞에 맞힐 배가 botMinGap 보다 멀리 있을 때, 나머지는 바로 (난수 안 씀)
  if (b.item && b.itemT >= LOOT.botDelay) {
    if (ITEM_NAMES[b.item - 1] !== 'cannon') useItem(race, b.i);
    else { const c = cannonTarget(race, b); if (c && b.z - c.z >= CANNON.botMinGap) useItem(race, b.i); }
  }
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

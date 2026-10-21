import { AI, DIFFICULTIES, PERSONALITIES, KART_PHYSICS, KART_TUNING, DRIFT, BOOST, DEFAULT_DIFFICULTY, SIM_HZ } from './kartConfig.js';
import { headingChange, sampleAhead } from './kartTrack.js';
import { speedOf, isDrifting, PHASE } from './kartPhysics.js';

// ============================================================
//  카트 AI: 위치를 직접 바꾸지 않고 intent 만 돌려줌 → 플레이어와 같은 stepKart 를 탐
//  - 판단(목표 속도·주행선·추월·drift)은 난이도 reaction 간격마다, 조향은 매 step
//  - 성격(Technician·Bully·Drifter)은 주행선·판단만 다름. 물리 config·collider·최고속도는 같음
//  - 난수는 주입한 seeded rng 만 씀 (Math.random 금지)
// ============================================================

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
export const AI_ROSTER = ['technician', 'bully', 'drifter']; // kart 1·2·3

export function createDriver({ difficulty = DEFAULT_DIFFICULTY, personality = 'technician', rng, scripted = false, hz = SIM_HZ }) {
  const prof = DIFFICULTIES[difficulty], pers = PERSONALITIES[personality];
  if (!prof || !pers) throw new Error(`unknown AI profile ${difficulty}/${personality}`);
  if (typeof rng !== 'function') throw new Error('AI needs an injected rng');
  return {
    difficulty, personality, prof, pers, rng, scripted,
    reactionTicks: Math.max(1, Math.round(prof.reaction * hz)), wait: 0,
    plan: { target: KART_PHYSICS.maxSpeed, lane: 0, noise: 0, drift: false, boost: false, avoid: 0 },
    stats: { decisions: 0, overtakes: 0, avoidBrakes: 0 },
  };
}

// 코너 앞 감속: 앞 구간마다 "돌 수 있는 속도" → 지금 속도로 환산(제동 거리) → 가장 작은 값
function cornerTarget(track, s, pers, drift = false, cfg = KART_PHYSICS) {
  const decel = cfg.brakeForce * 0.55;
  let best = cfg.maxSpeed * BOOST.speedMul; // 부스터 중에도 코너 전에는 감속
  for (let a = 0; a <= AI.curvFar * pers.brakeLook; a += 3) {
    const win = 8, h = headingChange(track, s, a, a + win).abs;
    if (h < 1e-3) continue;
    // v·h/win ≤ yawMax(v) 를 만족하는 가장 큰 v
    let vc = cfg.maxSpeed * BOOST.speedMul;
    for (; vc > AI.minTarget; vc -= 0.25) {
      const rate = cfg.lowSpeedSteer + (cfg.highSpeedSteer - cfg.lowSpeedSteer) * Math.min(1, vc / cfg.maxSpeed);
      const yawMax = drift ? AI.driftYaw : Math.min(rate, KART_TUNING.maxLateralAccel / vc); // 드리프트는 더 크게 돎
      if ((vc * h) / win <= yawMax * 0.92) break;
    }
    best = Math.min(best, Math.sqrt(vc * vc + 2 * decel * Math.max(0, a - 1)));
  }
  return Math.max(AI.minTarget, best);
}

// 뒤처지면 조금 힘내고 앞서면 살살: 진행도 차이(gate 단위) → 목표 속도 배율 (항상 1 ± AI.catchUp 안)
export function catchUpFactor(gap) {
  const over = Math.sign(gap) * Math.max(0, Math.abs(gap) - AI.catchUpDead); // 가까이 붙어 달릴 땐 보정 없음
  return 1 + clamp(over / AI.catchUpGap, -1, 1) * AI.catchUp;
}

// 다시 생각하기 (reaction 간격마다)
function replan(ai, k, race, player) {
  const { track } = race, pers = ai.pers, prof = ai.prof, v = speedOf(k);
  const plan = ai.plan;
  ai.stats.decisions++;
  let target = cornerTarget(track, k.s, pers);
  if (ai.scripted) target = cornerTarget(track, k.s, PERSONALITIES.technician);
  // 주행선: 코너 안쪽(apex) · Drifter 는 진입 전 바깥으로 넓게
  const near = headingChange(track, k.s, 2, 14), far = headingChange(track, k.s, 12, 26);
  // drift: 드리프트 가능한 코너에서만. 드리프트로 돌 거면 그만큼 덜 감속
  const cornerHard = Math.max(near.abs, far.abs * 0.8) > prof.driftCurv - pers.driftBias;
  const driftOk = !ai.scripted && k.surface !== 'grass' && cornerHard;
  if (driftOk) target = Math.max(target, cornerTarget(track, k.s, pers, true));
  plan.drift = driftOk && v >= prof.driftSpeed;
  let lane = 0;
  if (!ai.scripted) {
    lane = Math.sign(near.signed) * pers.apex * Math.min(1, Math.abs(near.signed) / 0.8);
    if (pers.entryWide && Math.abs(far.signed) > 0.5 && Math.abs(near.signed) < 0.3) lane = -Math.sign(far.signed) * pers.entryWide;
  }
  // 추월·회피: 앞차와 충돌 예상 시간
  plan.avoid = 0;
  if (!ai.scripted) {
    let threat = null;
    for (const o of race.karts) {
      if (o === k || o.race.finished) continue;
      let ds = o.s - k.s; if (ds < -track.len / 2) ds += track.len; if (ds > track.len / 2) ds -= track.len;
      if (ds <= 0 || ds > 12) continue;
      const closing = v - speedOf(o);
      const ttc = closing > 0.1 ? (ds - KART_TUNING.radius * 2) / closing : Infinity;
      if (Math.abs(o.lateral - (k.lateral + lane) / 2) < AI.laneWidth && ttc < AI.ttcAvoid && (!threat || ds < threat.ds)) threat = { o, ds, ttc };
    }
    if (threat) {
      const o = threat.o, sides = [o.lateral + AI.laneWidth, o.lateral - AI.laneWidth].filter((l) => Math.abs(l) <= AI.laneMax);
      const free = sides.filter((l) => race.karts.every((x) => x === k || x === o || Math.abs(x.lateral - l) > AI.laneWidth * 0.8 || Math.abs(x.s - o.s) > 4));
      if (free.length) { lane = free.sort((a, b) => Math.abs(a - k.lateral) - Math.abs(b - k.lateral))[0]; ai.stats.overtakes++; }
      else { target = Math.min(target, speedOf(o) + (threat.ds - 2.2) * 0.8); plan.avoid = 1; ai.stats.avoidBrakes++; } // 막히면 간격을 두고 앞차 속도에 맞춤
    }
    // 옆에 나란히 있는 카트 쪽으로 붙지 않기 (플레이어와는 간격을 더 둠)
    // Bully 는 뒤에 붙은 플레이어 앞을 막는 방어 line (옆으로 들이받지는 않음)
    for (const o of race.karts) {
      if (o === k || o.race.finished) continue;
      let ds = o.s - k.s; if (ds < -track.len / 2) ds += track.len; if (ds > track.len / 2) ds -= track.len;
      const dl = o.lateral - k.lateral, gap = KART_TUNING.radius * 2 + (o === player ? AI.playerClearance : 0.4);
      if (Math.abs(ds) < 2.6 && Math.abs(dl) < gap) lane = clamp(o.lateral - Math.sign(dl || (k.id < o.id ? 1 : -1)) * gap, -AI.laneMax, AI.laneMax);
      else if (o === player && pers.block && ds < -3 && ds > -9) lane = clamp(player.lateral, -AI.laneMax * 0.7, AI.laneMax * 0.7);
    }
    // 뒤처지면 조금 힘내고 앞서면 살살 (목표 속도만, ±8% 안)
    if (player && player !== k) {
      const gap = player.race.progress - k.race.progress;
      target *= catchUpFactor(gap);
    }
  }
  // 잔디: 중심선 복귀 우선
  if (k.surface === 'grass') { lane = 0; target = Math.min(target, KART_PHYSICS.maxSpeed * 0.5); }
  // 부스터 패드: 곧은 길에서 패드가 앞에 있으면 중심선(패드 위)으로
  plan.boost = false;
  if (!ai.scripted && Math.abs(near.abs) < prof.boostStraight * 4) {
    for (const pad of track.pads) {
      let ds = track.s[pad.index] - k.s; if (ds < 0) ds += track.len;
      if (ds > 3 && ds < 18 && plan.avoid === 0) { lane = lane * 0.3; plan.boost = true; }
    }
  }
  plan.lane = clamp(lane, -AI.laneMax, AI.laneMax);
  // 난이도 배율은 마지막에: catch-up 이 최고 속도에 막혀 난이도 차이를 지우지 않게
  const factor = ai.scripted ? 1 : prof.speedFactor;
  plan.target = Math.min(target, KART_PHYSICS.maxSpeed) * factor;
  plan.boostTarget = Math.min(target, KART_PHYSICS.maxSpeed * BOOST.speedMul) * factor;
  plan.noise = (ai.rng() * 2 - 1) * prof.steerNoise;
}

/** 이번 step 의 intent: { throttle, brake, steer, drift, boost, recover } */
export function decide(ai, k, race, player = null) {
  if (ai.wait <= 0) { replan(ai, k, race, player); ai.wait = ai.reactionTicks; }
  ai.wait--;
  const { track } = race, plan = ai.plan, v = speedOf(k);
  // 조향: 속도에 따라 lookahead 를 늘린 목표점
  const look = (AI.lookBase + AI.lookPerSpeed * v) * ai.pers.lookahead;
  const q = sampleAhead(track, k.s, look);
  const tx = q.x - q.tangent.z * plan.lane, tz = q.z + q.tangent.x * plan.lane;
  const drifting = isDrifting(k);
  // 드리프트 중에는 진행 방향 기준으로 조향 (차체는 옆으로 돌아가 있음)
  const base = drifting && v > 1 ? Math.atan2(k.velocity.x, k.velocity.z) : k.heading;
  const err = wrapAngle(Math.atan2(tx - k.position.x, tz - k.position.z) - base);
  let steer = clamp(-err * AI.steerGain + plan.noise, -1, 1);
  let drift = false;
  if (drifting) {
    // 미끄러지는 중: 목표점으로 가는 진행 곡률(pure pursuit)을 drift yaw 식에 거꾸로 넣어 조향을 고름
    const d = k.drift, Ld = Math.max(1, Math.hypot(tx - k.position.x, tz - k.position.z));
    const yawNeed = ((2 * Math.sin(err)) / Ld) * v; // + = 왼쪽(heading 증가)
    const grow = 1 + DRIFT.yawGrowth * Math.min(d.phaseTime, 3), kick = d.phase === PHASE.ENTERING ? DRIFT.enterKick : 0;
    const along = (-yawNeed * d.dir / grow - DRIFT.baseYaw - kick) / DRIFT.steerYaw;
    steer = d.dir * clamp(along, -1, 1);
    // 코너가 남아 있고 spin 위험이 없고 곧게 펴야 할 만큼(along < -1)이 아니면 유지
    const safe = d.slip < DRIFT.spinSlip * (ai.personality === 'drifter' ? 0.95 : 0.85);
    const left = headingChange(track, k.s, 0, 9).abs;
    drift = safe && left > 0.15 && along > -1.15 && k.surface !== 'grass';
  } else if (plan.drift && Math.abs(steer) >= DRIFT.minSteer && k.drift.phase === PHASE.NORMAL) {
    drift = Math.sign(steer) === Math.sign(headingChange(track, k.s, 2, 14).signed); // 코너 방향으로 꺾을 때만 (+ = 오른쪽)
  }
  let throttle = 0, brake = 0;
  const target = k.boost.remaining > 0 ? plan.boostTarget : plan.target; // 부스터 중엔 곧은 길에서 브레이크로 버리지 않음
  if (v < target - 0.15) throttle = ai.scripted ? 1 : ai.prof.speedFactor; // 난이도는 가속(throttle)에도 같은 배율
  else if (v > target + 0.6) brake = clamp((v - target) / 4, 0.15, 1);
  else throttle = 0.35;
  const recover = k.recovery.stuckTime > AI.stuckRecover;
  return { throttle, brake, steer, drift, boost: plan.boost, recover };
}

// 테스트·G4 용 플레이어 스크립트: start lane 에서 중심선을 throttle 1 로 따라감 · 코너는 같은 목표 속도 controller · 추월·회피 없음
export function scriptedPlayer(rng, hz = SIM_HZ) {
  const ai = createDriver({ difficulty: 'EXPERT', personality: 'technician', rng, scripted: true, hz });
  return (k, race) => decide(ai, k, race, null);
}

// 경기용 AI 3대 (kart 1·2·3)
export function createRoster({ difficulty = DEFAULT_DIFFICULTY, rng, hz = SIM_HZ }) {
  return AI_ROSTER.map((personality) => createDriver({ difficulty, personality, rng, hz }));
}

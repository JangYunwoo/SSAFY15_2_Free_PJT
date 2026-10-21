import { KART_PHYSICS, KART_TUNING, SURFACES, DRIFT, BOOST, COLLISION } from './kartConfig.js';
import { project, surfaceAt, wallContact } from './kartTrack.js';

// ============================================================
//  카트 물리 (고정 step · 순수 평면 수학)
//  - heading(차체 방향)과 velocity(진행 방향)를 따로 적분: grip 이 velocity 를 앞 방향으로 끌어당김
//  - 드리프트 상태 머신: NORMAL → ENTERING → SLIDING → RELEASE(boost) 또는 SPIN → NORMAL
//  - 플레이어·AI 가 같은 함수와 같은 config 를 씀. 외형(appearance)은 이 파일에 들어오지 않음
//  - 이벤트(벽·패드·드리프트·카트 충돌)는 events 배열에 넣기만 함. 소리·효과는 presentation 이 읽음
// ============================================================

export const PHASE = Object.freeze({ NORMAL: 'NORMAL', ENTERING: 'ENTERING', SLIDING: 'SLIDING', RELEASE: 'RELEASE', SPIN: 'SPIN' });
export const NO_INPUT = Object.freeze({ throttle: 0, brake: 0, steer: 0, drift: false, recover: false });

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const decay = (rate, dt) => Math.exp(-rate * dt);

export function createKart({ id, isPlayer = false, pose, padCount = 3, cfg = KART_PHYSICS }) {
  return {
    id, isPlayer, cfg,
    position: { x: pose.x, z: pose.z },
    prevPosition: { x: pose.x, z: pose.z },
    velocity: { x: 0, z: 0 },
    heading: pose.heading,
    steer: 0,
    surface: 'asphalt',
    trackIndex: pose.index ?? null,
    lateral: 0,
    drift: { phase: PHASE.NORMAL, dir: 0, charge: 0, validTime: 0, releaseCooldown: 0, spinTime: 0, phaseTime: 0, slip: 0, slipOver: 0 },
    boost: { remaining: 0, padCooldowns: new Array(padCount).fill(0) },
    recovery: { offTrackTime: 0, stuckTime: 0, invulnerableTime: 0, anchor: { x: pose.x, z: pose.z }, count: 0, penalty: 0 },
    race: null, // kartRace.js 가 채움
    stats: { driftCount: 0, boostCount: 0, offroadTime: 0 },
    wallCooldown: 0,
  };
}

export const speedOf = (k) => Math.hypot(k.velocity.x, k.velocity.z);
export const forwardSpeed = (k) => k.velocity.x * Math.sin(k.heading) + k.velocity.z * Math.cos(k.heading);
export const isDrifting = (k) => k.drift.phase === PHASE.ENTERING || k.drift.phase === PHASE.SLIDING;

// 부스터 쌓기 규칙: 남은 시간을 max(남은, 새 값) 으로 (더하지 않음) · 상한
export function grantBoost(k, seconds) {
  k.boost.remaining = Math.min(BOOST.maxRemaining, Math.max(k.boost.remaining, seconds));
  k.stats.boostCount++;
}

export function boostForCharge(charge) {
  for (const [min, sec] of DRIFT.tiers) if (charge >= min) return sec;
  return 0;
}

function enterPhase(d, phase) { d.phase = phase; d.phaseTime = 0; }

// 드리프트 취소 (잔디·벽): charge 0, boost 없음
export function cancelDrift(k, events, reason) {
  const d = k.drift;
  if (d.phase !== PHASE.ENTERING && d.phase !== PHASE.SLIDING) { d.charge = 0; return; }
  d.charge = 0; d.validTime = 0; d.releaseCooldown = DRIFT.releaseCooldown;
  enterPhase(d, PHASE.NORMAL);
  events?.push({ type: 'driftCancel', kart: k.id, reason });
}

function driftMachine(k, input, vf, dt, events) {
  const d = k.drift;
  d.releaseCooldown = Math.max(0, d.releaseCooldown - dt);
  d.phaseTime += dt;
  const road = k.surface !== 'grass';
  const sp = speedOf(k);
  // slip: 진행 방향 - 차체 방향 (드리프트 방향 기준 +)
  d.slip = sp > 1 ? wrapAngle(Math.atan2(k.velocity.x, k.velocity.z) - k.heading) * (d.dir || 1) : 0;
  switch (d.phase) {
    case PHASE.NORMAL:
      if (input.drift && road && vf > 0 && sp >= DRIFT.minSpeed && Math.abs(input.steer) >= DRIFT.minSteer && d.releaseCooldown <= 0) {
        d.dir = Math.sign(input.steer); d.charge = 0; d.validTime = 0; d.slipOver = 0;
        enterPhase(d, PHASE.ENTERING);
        events.push({ type: 'driftStart', kart: k.id, dir: d.dir });
      }
      break;
    case PHASE.ENTERING:
      if (!road) cancelDrift(k, events, 'grass');
      else if (!input.drift || sp < DRIFT.chargeMinSpeed * 0.75) cancelDrift(k, events, 'released');
      else if (d.phaseTime >= DRIFT.enterTime) enterPhase(d, PHASE.SLIDING);
      break;
    case PHASE.SLIDING: {
      if (!road) { cancelDrift(k, events, 'grass'); break; }
      if (sp < DRIFT.chargeMinSpeed * 0.75) { cancelDrift(k, events, 'slow'); break; }
      const valid = sp >= DRIFT.chargeMinSpeed && d.slip >= DRIFT.minSlip && d.slip <= DRIFT.spinSlip && input.steer * d.dir >= -0.5;
      if (valid) { d.charge = Math.min(100, d.charge + DRIFT.chargeRate * dt); d.validTime += dt; }
      d.slipOver = d.slip > DRIFT.spinSlip ? d.slipOver + dt : 0;
      if (d.slipOver >= DRIFT.spinHold) {
        d.charge = 0; d.validTime = 0; d.spinTime = DRIFT.spinTime;
        enterPhase(d, PHASE.SPIN);
        events.push({ type: 'spin', kart: k.id });
        break;
      }
      if (!input.drift) {
        const sec = d.validTime >= DRIFT.minValidTime ? boostForCharge(d.charge) : 0;
        if (d.validTime >= DRIFT.minValidTime) k.stats.driftCount++;
        if (sec > 0) { grantBoost(k, sec); events.push({ type: 'driftBoost', kart: k.id, seconds: sec, charge: d.charge }); }
        else events.push({ type: 'driftCancel', kart: k.id, reason: 'short' });
        d.charge = 0; d.validTime = 0; d.releaseCooldown = DRIFT.releaseCooldown;
        enterPhase(d, PHASE.RELEASE);
      }
      break;
    }
    case PHASE.RELEASE:
      if (d.phaseTime >= DRIFT.releaseTime) enterPhase(d, PHASE.NORMAL);
      break;
    case PHASE.SPIN:
      d.spinTime = Math.max(0, d.spinTime - dt);
      if (d.spinTime <= 0) { d.releaseCooldown = DRIFT.releaseCooldown; enterPhase(d, PHASE.NORMAL); }
      break;
  }
}

/**
 * 카트 한 대를 dt 만큼 진행
 *  input: { throttle 0..1, brake 0..1, steer -1..1 (+ = 오른쪽), drift bool }
 *  ctx: { track, events[] }
 */
export function stepKart(k, input, dt, ctx) {
  const { track, events } = ctx, cfg = k.cfg, T = KART_TUNING, d = k.drift;
  k.prevPosition.x = k.position.x; k.prevPosition.z = k.position.z;
  const surf = SURFACES[k.surface];
  // 1) 조향 입력 평활화
  const rawSteer = clamp(input.steer || 0, -1, 1);
  k.steer += (rawSteer - k.steer) * (1 - decay(cfg.steerResponse, dt));
  let fx = Math.sin(k.heading), fz = Math.cos(k.heading);
  let vf = k.velocity.x * fx + k.velocity.z * fz;
  // 2) 드리프트 상태
  driftMachine(k, input, vf, dt, events);
  const spinning = d.phase === PHASE.SPIN, drifting = d.phase === PHASE.ENTERING || d.phase === PHASE.SLIDING;
  // 3) yaw
  let yaw;
  if (spinning) yaw = -d.dir * DRIFT.spinYaw;
  else if (drifting) {
    const along = clamp(k.steer * d.dir, -1, 1), grow = 1 + DRIFT.yawGrowth * Math.min(d.phaseTime, 3);
    const kick = d.phase === PHASE.ENTERING ? DRIFT.enterKick : 0;
    yaw = -d.dir * (DRIFT.baseYaw + kick + along * DRIFT.steerYaw) * grow;
  } else {
    const a = Math.abs(vf);
    const rate = cfg.lowSpeedSteer + (cfg.highSpeedSteer - cfg.lowSpeedSteer) * clamp(a / cfg.maxSpeed, 0, 1);
    const ramp = clamp((a - T.stopSpeed) / (T.steerFullSpeed - T.stopSpeed), 0, 1); // 정지 근처 yaw 없음
    yaw = -k.steer * rate * ramp * Math.sign(vf); // 후진이면 반대로 돎
  }
  const yawLimit = spinning ? Infinity : drifting ? DRIFT.maxYaw : T.maxLateralAccel / Math.max(Math.abs(vf), 1);
  k.heading = wrapAngle(k.heading + clamp(yaw, -yawLimit, yawLimit) * dt);
  // 4) 새 차체 축으로 속도 분해
  fx = Math.sin(k.heading); fz = Math.cos(k.heading);
  const lx = fz, lz = -fx;
  vf = k.velocity.x * fx + k.velocity.z * fz;
  let vl = k.velocity.x * lx + k.velocity.z * lz;
  // 5) 앞뒤 속도 (드리프트·spin 중에는 진행 속력 전체에 적용하고 slip 각은 따로 둠)
  const boosting = k.boost.remaining > 0;
  const target = cfg.maxSpeed * surf.speed * (boosting ? BOOST.speedMul : 1);
  const thr = spinning ? 0 : clamp(input.throttle || 0, 0, 1), brk = spinning ? 0 : clamp(input.brake || 0, 0, 1);
  const sliding = drifting || spinning;
  let slipA = 0;
  if (sliding) { slipA = Math.atan2(vl, vf); vf = Math.hypot(vf, vl); }
  if (spinning) vf *= decay(DRIFT.spinDrag, dt);
  else if (brk > 0 && thr <= 0) {
    if (vf > T.stopSpeed) vf = Math.max(0, vf - cfg.brakeForce * brk * dt);           // 먼저 제동
    else vf = Math.max(-cfg.reverseSpeed * surf.speed, vf - T.reverseAccel * brk * dt); // 멈춘 뒤 후진
  } else if (thr > 0) {
    if (vf < -T.stopSpeed) vf = Math.min(0, vf + cfg.brakeForce * dt);
    else if (vf < target) {
      const A = (boosting ? BOOST.accel : cfg.acceleration) * thr;
      vf = target - (target - vf) * decay(A / target, dt); // dv/dt = A(1 - v/target): 단조롭게 다가감
    }
  } else {
    vf *= decay(T.coastDrag, dt);
    if (Math.abs(vf) < 0.02) vf = 0;
  }
  if (vf > target) vf = target + (vf - target) * decay(k.surface === 'grass' ? T.offroadDrag : T.overspeedDrag, dt); // 잔디·부스터 끝: 점진 감속
  // 6) 옆미끄러짐 → grip
  if (sliding) {
    // 드리프트: 속력은 지키고 진행 방향만 차체 쪽으로 돌림 (slip 이 yaw/grip 근처에서 버팀)
    if (drifting) vf *= decay(DRIFT.drag, dt);
    slipA *= decay(DRIFT.grip * surf.grip, dt);
    vl = vf * Math.sin(slipA); vf *= Math.cos(slipA);
  } else vl *= decay((d.phase === PHASE.RELEASE ? (DRIFT.grip + cfg.grip) / 2 : cfg.grip) * surf.grip, dt);
  let vx = fx * vf + lx * vl, vz = fz * vf + lz * vl;
  const sp = Math.hypot(vx, vz);
  if (sp > T.speedCap) { vx *= T.speedCap / sp; vz *= T.speedCap / sp; }
  // 7) 적분 (이전·새 속도의 평균: step 크기에 덜 민감)
  k.position.x += (k.velocity.x + vx) * 0.5 * dt; k.position.z += (k.velocity.z + vz) * 0.5 * dt;
  k.velocity.x = vx; k.velocity.z = vz;
  // 8) 벽 (수학 경계: 몇 m/s 든 경계 밖으로 못 나감)
  let proj = project(track, k.position, k.trackIndex);
  const wall = wallContact(track, k.position, proj);
  k.wallCooldown = Math.max(0, k.wallCooldown - dt);
  if (wall) resolveWall(k, wall, events), proj = project(track, k.position, proj.index);
  k.trackIndex = proj.index; k.lateral = proj.lateral; k.s = proj.s;
  k.surface = surfaceAt(track, proj.dist);
  if (k.surface === 'grass') { k.stats.offroadTime += dt; if (drifting) cancelDrift(k, events, 'grass'); }
  // 9) 부스터 패드 (패드별·카트별 cooldown)
  for (const pad of track.pads) {
    const cd = k.boost.padCooldowns;
    cd[pad.id] = Math.max(0, cd[pad.id] - dt);
    if (cd[pad.id] <= 0 && Math.hypot(pad.p.x - k.position.x, pad.p.z - k.position.z) < track.shape.padRadius) {
      cd[pad.id] = BOOST.padCooldown; grantBoost(k, BOOST.padTime);
      events.push({ type: 'pad', kart: k.id, pad: pad.id });
    }
  }
  k.boost.remaining = Math.max(0, k.boost.remaining - dt);
  return k;
}

// 벽: 법선 입사 속도가 클수록 크게 감속·반사, 접선 긁힘은 조금만
export function resolveWall(k, wall, events) {
  const n = wall.normal, v = k.velocity;
  k.position.x = wall.limit.x + n.x * 1e-3; k.position.z = wall.limit.z + n.z * 1e-3;
  const vn = -(v.x * n.x + v.z * n.z); // 벽 쪽으로 들어가는 속도 (+)
  if (vn <= 0) return 0;
  const sp = Math.hypot(v.x, v.z) || 1, ratio = vn / sp;
  let tx = v.x + n.x * vn, tz = v.z + n.z * vn; // 접선 성분
  const keep = 1 - Math.min(0.6, 0.04 + 0.6 * ratio * ratio);
  tx *= keep; tz *= keep;
  const out = vn * COLLISION.wallRestitution;
  v.x = tx + n.x * out; v.z = tz + n.z * out;
  if (vn > COLLISION.wallEventSpeed) {
    cancelDrift(k, events, 'wall');
    if (k.wallCooldown <= 0) {
      k.wallCooldown = COLLISION.wallCooldown;
      events.push({ type: 'wall', kart: k.id, speed: vn, headOn: ratio > 0.6 });
    }
  }
  return vn;
}

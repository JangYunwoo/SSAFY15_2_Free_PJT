import { SIM_HZ, SIM_VERSION, MAX_CATCHUP_STEPS, MAX_FRAME_DELTA, KART_PHYSICS, KART_TUNING, COLLISION, RECOVERY, RACE, TRACK_SHAPE, INPUT_DEAD } from './kartConfig.js';
import { buildTrack, gateCrossing, gridPoses, project, respawnPoses, wallContact } from './kartTrack.js';
import { createKart, stepKart, resolveWall, speedOf, NO_INPUT, PHASE } from './kartPhysics.js';

// ============================================================
//  카트 경기 판정 (순수 · 고정 step)
//  - 출발 잠금 → 순서형 checkpoint 8개 → finish gate 로만 lap 인정 → 3바퀴 완주 / 150초 시간 종료
//  - 카트 갱신 순서는 id 순서로 고정. 카트 충돌·복구·역주행 경고·순위·기록 집계
//  - race clock = 완료된 simulation tick 의 active time. 숨김·버린 프레임은 들어가지 않음
//  - 결정론: 같은 seed + 같은 입력 trace → 같은 checksum (개발·테스트 계약 · 사용자 replay 기능 아님)
// ============================================================

// 한 바퀴의 non-finish gate 수는 트랙마다 (지금 트랙은 모두 8). progress 한 바퀴 = gate 수 + 1
const gatesPerLap = (track) => track.gates.length;

let sharedTrack = null;
export const defaultTrack = () => (sharedTrack ||= buildTrack());

export function createRace({ seed = 1, hz = SIM_HZ, track = defaultTrack(), kartCount = 4, playerIds = [0], countdown = 0, duration = RACE.duration, laps = track.shape.laps ?? TRACK_SHAPE.laps, collisions = true, cfg = KART_PHYSICS, gridOrder = null } = {}) {
  const poses = gridPoses(track, kartCount);
  const order = gridOrder || poses.map((_, i) => i); // order[slot] = kart id
  const karts = order.map((id, slot) => createKart({ id, isPlayer: playerIds.includes(id), pose: poses[slot], padCount: track.pads.length, cfg }))
    .sort((a, b) => a.id - b.id);
  for (const k of karts) {
    k.race = { lap: 0, started: false, nextCheckpoint: 0, lastSafeCheckpoint: -1, progress: 0, finished: false, finishTime: null, finishTick: null, rank: 0,
      checkpointCount: 0, lastGateTick: 0, lapStart: 0, lapTimes: [], bestLap: null, reverseTime: 0, reverseWarning: false, missedCheckpoint: 0 };
    const p = project(track, k.position, null);
    k.trackIndex = p.index; k.lateral = p.lateral; k.s = p.s;
  }
  const race = {
    version: SIM_VERSION, seed, hz, dt: 1 / hz, track, karts, laps, duration, collisions,
    tick: 0, countdownTicks: Math.round(countdown * hz), activeTicks: 0, phase: countdown > 0 ? 'countdown' : 'racing',
    finishOrder: [], events: [], eventCounts: {}, pairCooldown: {}, lastRecover: {},
  };
  race.sink = { push: (ev) => emit(race, ev) }; // physics 이벤트에 id·tick 을 붙여 race.events 로
  for (const k of karts) k.race.progress = progressOf(race, k);
  return race;
}

export const activeTime = (race) => race.activeTicks * race.dt;
export const raceTimeLeft = (race) => Math.max(0, race.duration - activeTime(race));

// 0-based 진행도 = 완료 lap × 9 + 이번 lap 에 승인된 gate 수(0~8) + 다음 gate 까지 비율(0 이상 1 미만)
export function progressOf(race, k) {
  const { track } = race, r = k.race, L = track.len;
  if (!track.finish) return 0; // gate 없는 시험용 길
  if (!r.started) { // 출발선 뒤: -1 이상 0 미만 (출발선에 가까울수록 큼)
    const behind = ((L - k.s) % L + L) % L;
    return -Math.min(0.9999, behind / (L - track.gateS[gatesPerLap(track)]));
  }
  const acc = r.nextCheckpoint, a = track.gateS[acc], b = track.gateS[acc + 1];
  let rel = k.s - a;
  if (rel < -L / 2) rel += L; else if (rel > L / 2) rel -= L;
  const frac = Math.min(0.9999, Math.max(0, rel / (b - a)));
  return r.lap * (gatesPerLap(track) + 1) + acc + frac;
}

function emit(race, ev) {
  const key = ev.type === 'kartHit' ? `kart:${ev.a}-${ev.b}` : ev.type === 'wall' ? `wall:${ev.kart}` : null;
  if (key) { race.eventCounts[key] = (race.eventCounts[key] || 0) + 1; ev.id = `${key}:${race.eventCounts[key]}`; }
  ev.tick = race.tick;
  race.events.push(ev);
}

// gate · lap 판정 (prev → cur 선분 교차)
function judgeGates(race, k) {
  const { track } = race, r = k.race, prev = k.prevPosition, cur = k.position, N = track.N;
  if (r.finished || !track.finish) return;
  const fin = gateCrossing(track.finish, prev, cur, k.trackIndex, N);
  if (!r.started) {
    if (fin > 0) { r.started = true; r.lapStart = activeTime(race); r.lastGateTick = race.tick; emit(race, { type: 'start', kart: k.id }); }
    return;
  }
  if (r.nextCheckpoint < gatesPerLap(track)) {
    const g = track.gates[r.nextCheckpoint];
    if (gateCrossing(g, prev, cur, k.trackIndex, N) > 0) {
      r.lastSafeCheckpoint = r.nextCheckpoint; r.nextCheckpoint++; r.checkpointCount++; r.lastGateTick = race.tick;
      emit(race, { type: 'checkpoint', kart: k.id, gate: g.id });
    } else if (fin > 0) { r.missedCheckpoint = 2; emit(race, { type: 'missedCheckpoint', kart: k.id, gate: r.nextCheckpoint }); }
    return;
  }
  if (fin > 0) { // 8개 모두 지난 뒤 finish 를 올바른 방향으로
    const now = activeTime(race), lapTime = now - r.lapStart;
    r.lap++; r.nextCheckpoint = 0; r.lastSafeCheckpoint = -1; r.lapStart = now; r.lastGateTick = race.tick;
    r.lapTimes.push(lapTime);
    const newBest = r.bestLap == null || lapTime < r.bestLap;
    if (newBest) r.bestLap = lapTime;
    emit(race, { type: 'lap', kart: k.id, lap: r.lap, lapTime, newBest });
    if (r.lap >= race.laps) {
      r.finished = true; r.finishTick = race.tick; r.finishTime = now + k.recovery.penalty;
      race.finishOrder.push(k.id); r.rank = race.finishOrder.length;
      emit(race, { type: 'finish', kart: k.id, rank: r.rank, time: r.finishTime });
    }
  }
}

// 복구: 마지막 유효 checkpoint 의 안전 자리 (다른 카트와 겹치면 뒤쪽 후보부터)
export function recoverKart(race, k, reason) {
  const { track } = race, r = k.race;
  const gate = r.lastSafeCheckpoint < 0 ? track.finish : track.gates[r.lastSafeCheckpoint];
  const poses = respawnPoses(track, gate, RECOVERY.candidates);
  const others = race.karts.filter((o) => o !== k);
  const pose = poses.find((p) => others.every((o) => Math.hypot(o.position.x - p.x, o.position.z - p.z) >= RECOVERY.clearance)) || poses[poses.length - 1];
  k.position.x = pose.x; k.position.z = pose.z; k.prevPosition.x = pose.x; k.prevPosition.z = pose.z;
  k.velocity.x = 0; k.velocity.z = 0; k.heading = pose.heading; k.steer = 0;
  Object.assign(k.drift, { phase: PHASE.NORMAL, charge: 0, validTime: 0, slip: 0, slipOver: 0, phaseTime: 0, spinTime: 0 });
  k.boost.remaining = 0;
  const p = project(track, k.position, pose.index);
  k.trackIndex = p.index; k.lateral = p.lateral; k.s = p.s; k.surface = 'asphalt';
  const rc = k.recovery;
  rc.penalty += RECOVERY.penalty; rc.count++; rc.invulnerableTime = RECOVERY.immunity;
  rc.offTrackTime = 0; rc.stuckTime = 0; rc.anchor = { x: pose.x, z: pose.z };
  emit(race, { type: 'recover', kart: k.id, reason, gate: r.lastSafeCheckpoint, penalty: RECOVERY.penalty });
  return pose;
}

function checkRecovery(race, k, input) {
  const rc = k.recovery, dt = race.dt, sp = speedOf(k);
  rc.invulnerableTime = Math.max(0, rc.invulnerableTime - dt);
  const edge = !!input.recover && !race.lastRecover[k.id];
  race.lastRecover[k.id] = !!input.recover;
  if (k.race.finished) return;
  if (edge) { recoverKart(race, k, 'manual'); return; }
  rc.offTrackTime = k.surface === 'grass' ? rc.offTrackTime + dt : 0;
  if (rc.offTrackTime >= RECOVERY.offTrackTime) { recoverKart(race, k, 'offtrack'); return; }
  const moved = Math.hypot(k.position.x - rc.anchor.x, k.position.z - rc.anchor.z);
  if ((input.throttle || 0) > RECOVERY.stuckThrottle && sp < RECOVERY.stuckSpeed && moved < RECOVERY.stuckDisplacement && k.drift.phase !== PHASE.SPIN) rc.stuckTime += dt;
  else { rc.stuckTime = 0; rc.anchor = { x: k.position.x, z: k.position.z }; }
  if (rc.stuckTime >= RECOVERY.stuckTime) recoverKart(race, k, 'stuck');
}

function checkReverse(race, k) {
  const r = k.race, t = race.track.tan[k.trackIndex];
  const along = k.velocity.x * t.x + k.velocity.z * t.z;
  r.reverseTime = r.started && !r.finished && along < -1 ? r.reverseTime + race.dt : 0;
  const warn = r.reverseTime >= RACE.reverseWarn;
  if (warn && !r.reverseWarning) emit(race, { type: 'reverse', kart: k.id });
  r.reverseWarning = warn;
  r.missedCheckpoint = Math.max(0, r.missedCheckpoint - race.dt);
}

// 카트끼리: 같은 반지름 원. 쌍마다 한 step 에 한 번 · 지나쳐 빠져나가는 것(swept)도 잡음
function collidePair(race, A, B) {
  const R = KART_TUNING.radius * 2;
  let ax = A.position.x, az = A.position.z, bx = B.position.x, bz = B.position.z;
  let dx = bx - ax, dz = bz - az, d = Math.hypot(dx, dz);
  if (d >= R) {
    // 이번 step 동안 가장 가까웠던 순간이 겹쳤다면 그 순간(TOI)으로 되돌림
    const p0x = B.prevPosition.x - A.prevPosition.x, p0z = B.prevPosition.z - A.prevPosition.z;
    const ex = dx - p0x, ez = dz - p0z, ee = ex * ex + ez * ez;
    if (ee < 1e-12) return;
    // 천천히 스치는 건 다음 step 에 겹침으로 잡힘 · 한 step 에 지름 절반 넘게 움직였을 때만 (빠져나감 방지)
    if (Math.hypot(p0x, p0z) < R || ee < (R * 0.5) ** 2) return;
    const t = Math.max(0, Math.min(1, -(p0x * ex + p0z * ez) / ee));
    if (Math.hypot(p0x + ex * t, p0z + ez * t) >= R) return;
    const b = 2 * (p0x * ex + p0z * ez), c = p0x * p0x + p0z * p0z - R * R, disc = Math.max(0, b * b - 4 * ee * c);
    const tc = Math.max(0, Math.min(1, (-b - Math.sqrt(disc)) / (2 * ee))) - 1e-3;
    for (const K of [A, B]) { K.position.x = K.prevPosition.x + (K.position.x - K.prevPosition.x) * Math.max(0, tc); K.position.z = K.prevPosition.z + (K.position.z - K.prevPosition.z) * Math.max(0, tc); }
    ax = A.position.x; az = A.position.z; bx = B.position.x; bz = B.position.z;
    dx = bx - ax; dz = bz - az; d = Math.hypot(dx, dz);
  }
  let nx, nz;
  if (d > 1e-6) { nx = dx / d; nz = dz / d; } else { nx = Math.sin(A.heading + Math.PI / 2); nz = Math.cos(A.heading + Math.PI / 2); }
  const ma = A.cfg.mass, mb = B.cfg.mass, pen = Math.max(0, R - d);
  A.position.x -= nx * pen * mb / (ma + mb); A.position.z -= nz * pen * mb / (ma + mb);
  B.position.x += nx * pen * ma / (ma + mb); B.position.z += nz * pen * ma / (ma + mb);
  const vn = (B.velocity.x - A.velocity.x) * nx + (B.velocity.z - A.velocity.z) * nz;
  if (vn < 0) {
    const j = (-(1 + COLLISION.restitution) * vn) / (1 / ma + 1 / mb);
    // AI 가 플레이어를 미는 힘은 줄임 (반복 밀어내기 방지). 플레이어가 AI 를 미는 건 그대로
    const sa = A.isPlayer && !B.isPlayer ? COLLISION.aiPlayerImpulseScale : 1, sb = B.isPlayer && !A.isPlayer ? COLLISION.aiPlayerImpulseScale : 1;
    A.velocity.x -= (nx * j * sa) / ma; A.velocity.z -= (nz * j * sa) / ma;
    B.velocity.x += (nx * j * sb) / mb; B.velocity.z += (nz * j * sb) / mb;
    const loss = 1 - Math.min(1 - COLLISION.damping, j * COLLISION.dampingPerImpulse); // 세게 부딪힐수록 둘 다 느려짐
    for (const K of [A, B]) { K.velocity.x *= loss; K.velocity.z *= loss; }
    // 뒤 충돌: 법선이 앞차 진행 방향과 거의 같음 · 아니면 옆
    const fa = Math.abs(nx * Math.sin(A.heading) + nz * Math.cos(A.heading));
    const key = `${A.id}-${B.id}`;
    if ((race.pairCooldown[key] || 0) <= 0) {
      race.pairCooldown[key] = COLLISION.sfxCooldown;
      emit(race, { type: 'kartHit', a: A.id, b: B.id, kind: fa > 0.7 ? 'rear' : 'side', strength: -vn, x: (ax + bx) / 2, z: (az + bz) / 2 });
    }
  }
  for (const K of [A, B]) { // 밀려서 벽 밖으로 나가지 않게
    const p = project(race.track, K.position, K.trackIndex), w = wallContact(race.track, K.position, p);
    if (w) resolveWall(K, w, race.sink);
  }
}

function collideAll(race) {
  for (const key in race.pairCooldown) race.pairCooldown[key] = Math.max(0, race.pairCooldown[key] - race.dt);
  if (!race.collisions) return;
  const ks = race.karts;
  for (let a = 0; a < ks.length; a++) for (let b = a + 1; b < ks.length; b++) {
    const A = ks[a], B = ks[b];
    if (A.race.finished || B.race.finished || A.recovery.invulnerableTime > 0 || B.recovery.invulnerableTime > 0) continue;
    collidePair(race, A, B);
  }
}

// 순위: 완주 순서 고정 → 미완주는 progress ↓, 마지막 유효 gate 시각 ↑, id ↑
export function standings(race) {
  return [...race.karts].sort((a, b) => {
    const ra = a.race, rb = b.race;
    if (ra.finished && rb.finished) return ra.rank - rb.rank;
    if (ra.finished !== rb.finished) return ra.finished ? -1 : 1;
    return rb.progress - ra.progress || ra.lastGateTick - rb.lastGateTick || a.id - b.id;
  });
}

// 완주 뒤 자동 운전 (입력은 막힘): 중심선을 천천히 따라감
function cruiseInput(race, k) {
  const p = race.track.pts[(k.trackIndex + 12) % race.track.N];
  const want = Math.atan2(p.x - k.position.x, p.z - k.position.z), err = Math.atan2(Math.sin(want - k.heading), Math.cos(want - k.heading));
  return { throttle: speedOf(k) < 6 ? 0.6 : 0, brake: speedOf(k) > 8 ? 0.4 : 0, steer: Math.max(-1, Math.min(1, -err * 2)), drift: false, recover: false };
}

/**
 * 한 tick 진행. inputs[id] = { throttle, brake, steer, drift, recover }
 * 반환: 이번 tick 의 events (race.events 는 누적)
 */
export function stepRace(race, inputs = []) {
  const start = race.events.length;
  race.tick++;
  if (race.phase === 'done') return [];
  if (race.phase === 'countdown') { // 정확히 countdownTicks 동안 움직이지 않음
    if (race.tick >= race.countdownTicks) race.phase = 'racing';
    return race.events.slice(start);
  }
  race.activeTicks++;
  const ctx = { track: race.track, events: race.sink };
  const applied = {};
  for (const k of race.karts) { // id 순서 고정
    const input = k.race.finished ? cruiseInput(race, k) : inputs[k.id] || NO_INPUT;
    applied[k.id] = input;
    stepKart(k, input, race.dt, ctx);
  }
  collideAll(race);
  for (const k of race.karts) {
    judgeGates(race, k);
    checkRecovery(race, k, applied[k.id]);
    checkReverse(race, k);
    k.race.progress = progressOf(race, k);
  }
  standings(race).forEach((k, i) => { if (!k.race.finished) k.race.rank = i + 1; });
  const allDone = race.karts.every((k) => k.race.finished);
  if (allDone || activeTime(race) >= race.duration - 1e-9) {
    race.phase = 'done';
    emit(race, { type: allDone ? 'allFinished' : 'timeout' });
  }
  return race.events.slice(start);
}

// 경기 결과 요약 (한 카트) — 서버 상세 기록 요청 모양의 재료
export function kartSummary(race, k) {
  const r = k.race, dnf = !r.finished;
  return {
    dnf,
    finishRank: dnf ? null : r.rank,
    finishTime: dnf ? null : round3(r.finishTime),
    bestLapTime: r.bestLap == null ? null : round3(r.bestLap),
    completedLaps: Math.min(race.laps, r.lap),
    checkpointCount: r.checkpointCount,
    driftCount: k.stats.driftCount,
    boostCount: k.stats.boostCount,
    offroadTime: round3(k.stats.offroadTime),
    recoveries: k.recovery.count,
    penalty: k.recovery.penalty,
    place: standings(race).indexOf(k) + 1,
  };
}
const round3 = (v) => Math.round(v * 1000) / 1000;

// ---------- 결정론 계약: checksum · trace ----------
const q = (v) => Math.round(v * 1e6);
export function checksum(race) {
  let h = 0x811c9dc5;
  const mix = (n) => { const s = String(n); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } h ^= 44; h = Math.imul(h, 0x01000193) >>> 0; };
  mix(race.version); mix(race.seed); mix(race.hz); mix(race.tick); mix(race.activeTicks);
  if (race.track.id && race.track.id !== 'rookie') mix(race.track.id); // 기존 초보 코스 checksum 은 그대로
  for (const k of race.karts) {
    mix(k.id); mix(q(k.position.x)); mix(q(k.position.z)); mix(q(k.velocity.x)); mix(q(k.velocity.z)); mix(q(k.heading)); mix(q(k.steer));
    mix(k.drift.phase); mix(q(k.drift.charge)); mix(q(k.boost.remaining)); mix(k.race.lap); mix(k.race.nextCheckpoint); mix(k.race.checkpointCount); mix(k.recovery.count);
  }
  return h.toString(16).padStart(8, '0');
}

// 입력 trace: 바뀐 입력만 tick 과 함께 · pause/resume marker
export function createTrace(race) {
  return { version: race.version, seed: race.seed, hz: race.hz, track: race.track.id ?? null, inputs: [], markers: [], checksums: { initial: checksum(race), periodic: [], final: null } };
}
const sameInput = (a, b) => !!a && !!b && a.throttle === b.throttle && a.brake === b.brake && a.steer === b.steer && !!a.drift === !!b.drift && !!a.recover === !!b.recover;
export function recordInput(trace, tick, input) {
  const last = trace.inputs[trace.inputs.length - 1]?.input;
  if (!sameInput(last, input)) trace.inputs.push({ tick, input: { throttle: input.throttle || 0, brake: input.brake || 0, steer: input.steer || 0, drift: !!input.drift, recover: !!input.recover } });
}
export function inputAt(trace, tick) { // trace.inputs 는 tick 오름차순
  let out = NO_INPUT;
  for (const e of trace.inputs) { if (e.tick > tick) break; out = e.input; }
  return out;
}
export const CHECKSUM_EVERY = 60;

// ---------- 고정 step accumulator ----------
//  프레임 delta 가 MAX_FRAME_DELTA 초과면 그 시간은 버림(멈춤으로 기록) · 프레임당 최대 MAX_CATCHUP_STEPS
export class FixedStep {
  constructor(hz = SIM_HZ, { maxSteps = MAX_CATCHUP_STEPS, maxFrame = MAX_FRAME_DELTA } = {}) {
    this.dt = 1 / hz; this.maxSteps = maxSteps; this.maxFrame = maxFrame; this.acc = 0; this.paused = false;
  }
  advance(frameDt, step, onMarker) {
    if (this.paused) return 0;
    if (!(frameDt >= 0)) frameDt = 0;
    if (frameDt > this.maxFrame) { this.acc = 0; onMarker?.('pause', frameDt); onMarker?.('resume', 0); return 0; }
    this.acc += frameDt;
    let n = 0;
    while (this.acc + 1e-9 >= this.dt && n < this.maxSteps) { step(); this.acc -= this.dt; n++; }
    if (this.acc + 1e-9 >= this.dt) { onMarker?.('drop', this.acc); this.acc = 0; }
    return n;
  }
  get alpha() { return Math.max(0, Math.min(1, this.acc / this.dt)); }
  pause() { this.paused = true; this.acc = 0; }
  resume() { this.paused = false; this.acc = 0; }
}

// ---------- inputMode: dead zone 을 넘어 실제 제어에 적용된 입력만 셈 ----------
export class InputModeTracker {
  constructor() { this.keyboard = false; this.hand = false; this.handAttempted = false; this.handFailures = 0; }
  // source: 'keyboard' | 'hand', input: 실제로 차에 넣은 값
  record(source, input) {
    if (!input) return;
    const acted = (input.throttle || 0) > INPUT_DEAD || (input.brake || 0) > INPUT_DEAD || Math.abs(input.steer || 0) > INPUT_DEAD || !!input.drift || !!input.recover;
    if (!acted) return;
    if (source === 'hand') this.hand = true; else this.keyboard = true;
  }
  get mode() { return this.keyboard && this.hand ? 'MIXED' : this.hand ? 'HAND' : 'KEYBOARD'; }
}

/**
 * headless 경기 (테스트·개발): controllers[id](kart, race) → intent
 *  trace 가 있으면 플레이어 입력을 기록, replay 가 있으면 플레이어 입력을 trace 에서 읽음
 */
export function runRace({ controllers, maxTicks = null, onTick = null, replay = null, record = true, ...opts }) {
  const race = createRace(opts);
  const trace = record ? createTrace(race) : null;
  const limit = maxTicks ?? Math.ceil((race.duration + 5) * race.hz) + race.countdownTicks;
  while (race.phase !== 'done' && race.tick < limit) {
    const inputs = [];
    for (const k of race.karts) {
      if (replay && k.isPlayer) inputs[k.id] = inputAt(replay, race.tick + 1);
      else inputs[k.id] = controllers[k.id]?.(k, race) ?? NO_INPUT;
    }
    if (trace) for (const k of race.karts) if (k.isPlayer) recordInput(trace, race.tick + 1, inputs[k.id]);
    stepRace(race, inputs);
    if (trace && race.tick % CHECKSUM_EVERY === 0) trace.checksums.periodic.push(checksum(race));
    onTick?.(race);
  }
  if (trace) trace.checksums.final = checksum(race);
  return { race, trace };
}

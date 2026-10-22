import { SIM_VERSION, SIM_HZ } from './kartConfig.js';
import { createRace, stepRace, checksum } from './kartRace.js';
import { NO_INPUT } from './kartPhysics.js';

// ============================================================
//  카트 고스트 (17단계 · 순수): 타임어택 한 판의 입력 trace → 다른 판에서 겹쳐 달리는 비충돌 고스트
//  - 고스트는 따로 만든 혼자 경기(createRace kartCount 1)에 같은 seed·입력을 넣어 tick 마다 같이 돌림 → 플레이어 경기와 충돌 없음
//  - 시뮬레이션 버전이 다르거나, 다시 돌린 결과(완주 tick · checksum)가 저장된 값과 다르면 보여 주지 않음
//  - 서버 형식: inputs[i] = [tick, throttle, brake, steer, drift(0/1), recover(0/1)] (바뀐 tick 만)
// ============================================================

export const MAX_GHOST_INPUTS = 20000;

// trace(kartRace.createTrace) + 완주 순간 → 서버에 올릴 고스트 본문
export function ghostBody(trace, { finishTick, checksum: sum }) {
  const inputs = trace.inputs.slice(0, MAX_GHOST_INPUTS).filter((e) => e.tick <= finishTick)
    .map(({ tick, input: i }) => [tick, round4(i.throttle), round4(i.brake), round4(i.steer), i.drift ? 1 : 0, i.recover ? 1 : 0]);
  return { simVersion: trace.version, hz: trace.hz, seed: trace.seed, checksum: sum, finishTick, inputs };
}
const round4 = (v) => Math.round((v || 0) * 1e4) / 1e4;

// 서버 형식 → trace 입력 (round4 를 거친 값이라 녹화 때도 같은 값으로 달려야 재현됨 → 녹화 입력도 round4)
export const quantize = (input) => ({ throttle: round4(input.throttle), brake: round4(input.brake), steer: round4(input.steer), drift: !!input.drift, recover: !!input.recover });
const toInput = (e) => ({ throttle: e[1], brake: e[2], steer: e[3], drift: e[4] === 1, recover: e[5] === 1 });

export class GhostRunner {
  // ghost: 서버 응답 { simVersion, hz, seed, checksum, finishTick, inputs } · setup: kartTracks.raceSetup (track · laps · duration)
  constructor(ghost, setup) {
    this.ghost = ghost; this.setup = setup;
    this.race = createRace({ seed: ghost.seed, hz: ghost.hz, track: setup.track, kartCount: 1, laps: setup.laps, duration: setup.duration });
    this.kart = this.race.karts[0]; this.next = 0; this.input = NO_INPUT; this.finishTick = null;
  }
  // 플레이어 경기와 같은 tick 하나 진행
  step() {
    if (this.race.phase === 'done') return;
    const t = this.race.tick + 1, list = this.ghost.inputs;
    while (this.next < list.length && list[this.next][0] <= t) this.input = toInput(list[this.next++]);
    stepRace(this.race, [this.input]);
    if (this.finishTick == null && this.kart.race.finished) { this.finishTick = this.race.tick; this.finalChecksum = checksum(this.race); }
  }
}

/** 미리 끝까지 돌려 보고 { ok, reason } — 버전·완주 tick·checksum 이 저장된 값과 같을 때만 ok */
export function verifyGhost(ghost, setup) {
  if (!ghost || ghost.simVersion !== SIM_VERSION) return { ok: false, reason: 'version' };
  if (ghost.hz !== SIM_HZ) return { ok: false, reason: 'hz' };
  const r = new GhostRunner(ghost, setup), limit = ghost.finishTick + 10;
  while (r.finishTick == null && r.race.tick < limit && r.race.phase !== 'done') r.step();
  if (r.finishTick !== ghost.finishTick) return { ok: false, reason: 'finishTick', got: r.finishTick };
  if (r.finalChecksum !== ghost.checksum) return { ok: false, reason: 'checksum', got: r.finalChecksum };
  return { ok: true };
}

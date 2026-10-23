import { respawnPoses, project } from './kartTrack.js';
import { activeTime, checksum, progressOf } from './kartRace.js';
import { speedOf } from './kartPhysics.js';
import { toKmh } from './kartConfig.js';

// ============================================================
//  카트 개발 도구 (개발 빌드 전용 · kart.js 가 import.meta.env.DEV 일 때만 씀)
//  - URL ?kart=트랙:모드:난이도 → 그 설정으로 소개 화면 없이 대기 화면 · &skipcd 면 대기 · 카운트다운도 건너뜀
//  - 키: F2 패널 · ] 다음 gate 앞으로 · [ 지금 gate 앞으로 다시 · L 마지막 바퀴 · P AI 멈춤 · O 자동 주행 · , . 배속
//  - 순간이동 · 바퀴 점프 · AI 멈춤 · 자동 주행을 쓴 판은 record.debug → 서버 · 손님 기록에 남기지 않음 (kartRecord)
//  아래 함수는 DOM 없이 코어 상태만 바꿈 (tests/kartDebug.test.js)
// ============================================================

export const TIME_SCALES = [0.25, 0.5, 1, 2, 4];
export const DEV_KEYS = 'F2 패널 · ] 다음 gate · [ 다시 · L 마지막 바퀴 · P AI 멈춤 · O 자동 주행 · , . 배속';
const WARP_BACK = 6; // gate 몇 m 앞에 세울지

// '?kart=speed:TIME_ATTACK:EXPERT&skipcd' → { track, mode, difficulty, skipCountdown } (없으면 null · 빈 칸은 null)
export function parseDevQuery(search) {
  const q = new URLSearchParams(search), v = q.get('kart');
  if (v == null) return null;
  const [track, mode, difficulty] = v.split(':').map((s) => s?.trim() || null);
  return { track: track ?? null, mode: mode?.toUpperCase() ?? null, difficulty: difficulty?.toUpperCase() ?? null, skipCountdown: q.has('skipcd') };
}

// 다음 배속 (dir +1 빠르게 · -1 느리게, 끝에서 멈춤)
export function nextScale(cur, dir) {
  const i = TIME_SCALES.indexOf(cur), j = Math.max(0, Math.min(TIME_SCALES.length - 1, (i < 0 ? TIME_SCALES.indexOf(1) : i) + dir));
  return TIME_SCALES[j];
}

const gateRef = (track, i) => (i < track.gates.length ? track.gates[i] : track.finish);

// 카트를 gate i (gates.length = finish) 6m 앞 중심선에 멈춰 세움. 그 앞 gate 들은 이번 바퀴에 지난 것으로 침
export function warpBeforeGate(race, k, i) {
  const { track } = race, r = k.race, C = track.gates.length;
  if (r.finished || !track.finish) return null;
  i = Math.max(0, Math.min(C, i));
  if (!r.started) { r.started = true; r.lapStart = activeTime(race); }
  r.checkpointCount += i - r.nextCheckpoint;
  r.nextCheckpoint = i; r.lastSafeCheckpoint = i - 1; r.lastGateTick = race.tick;
  const [pose] = respawnPoses(track, gateRef(track, i), [[1.5 - WARP_BACK, 0]]);
  k.position.x = pose.x; k.position.z = pose.z; k.prevPosition.x = pose.x; k.prevPosition.z = pose.z;
  k.velocity.x = 0; k.velocity.z = 0; k.heading = pose.heading; k.steer = 0;
  const p = project(track, k.position, pose.index);
  k.trackIndex = p.index; k.lateral = p.lateral; k.s = p.s; k.surface = 'asphalt';
  const rc = k.recovery; rc.offTrackTime = 0; rc.stuckTime = 0; rc.anchor = { x: pose.x, z: pose.z };
  r.progress = progressOf(race, k);
  return pose;
}
// ] 지금 노리는 gate 를 지난 것으로 치고 그다음 gate 앞으로 (모두 지났으면 finish 앞)
export const warpAhead = (race, k) => warpBeforeGate(race, k, Math.min(race.track.gates.length, k.race.nextCheckpoint + 1));
// [ 지금 노리는 gate 앞으로 다시 (코너 반복 연습)
export const warpRetry = (race, k) => warpBeforeGate(race, k, k.race.nextCheckpoint);

// L 마지막 바퀴로: 이번 바퀴를 끝내면 완주
export function jumpLastLap(race, k) {
  const r = k.race;
  if (r.finished || r.lap >= race.laps - 1) return false;
  r.lap = race.laps - 1;
  return true;
}

// 패널 줄 (checksum 은 패널을 다시 그릴 때만 계산)
export function debugLines(race, k, { seed, scale = 1, aiPaused = false, autopilot = false } = {}) {
  const r = k.race, C = race.track.gates.length;
  return [
    `tick ${race.tick} · ${activeTime(race).toFixed(2)}초 · ${race.phase}`,
    `바퀴 ${Math.min(race.laps, r.lap + 1)}/${race.laps} · gate ${r.nextCheckpoint < C ? r.nextCheckpoint + 1 : 'finish'}/${C} · 통과 ${r.checkpointCount}`,
    `속도 ${toKmh(speedOf(k)).toFixed(0)}km/h · ${k.drift.phase} · ${k.surface}`,
    `진행도 ${r.progress.toFixed(2)} · 복구 ${k.recovery.count}번`,
    `seed ${seed} · checksum ${checksum(race)}`,
    `배속 ${scale}× · AI ${aiPaused ? '멈춤' : '달림'} · 자동 주행 ${autopilot ? '켬' : '끔'}`,
    DEV_KEYS,
  ];
}

// F2 패널 (miniOverlay 안 · 마우스 입력 통과)
export class DevPanel {
  constructor(parent, open = false) {
    const el = this.el = document.createElement('pre');
    el.className = 'kart-dev';
    Object.assign(el.style, { position: 'absolute', top: '64px', right: '14px', margin: 0, padding: '8px 10px', borderRadius: '8px', background: 'rgba(0,0,0,0.62)', color: '#e8ffe0',
      font: '12px/1.45 ui-monospace, Consolas, monospace', pointerEvents: 'none', whiteSpace: 'pre', zIndex: 5 });
    this.open = open; el.hidden = !open; this.next = 0;
    parent.appendChild(el);
  }
  toggle() { this.open = !this.open; this.el.hidden = !this.open; this.next = 0; return this.open; }
  // lines() 는 열려 있을 때 0.2초마다만 부름
  update(now, lines) {
    if (!this.open || now < this.next) return;
    this.next = now + 0.2;
    this.el.textContent = lines().join('\n');
  }
  dispose() { this.el.remove(); }
}

// ============================================================
//  섬 동기화 지표 (14번 T7) — 순수 함수. sync-probe.mjs 가 기록한 것을 넣으면 숫자가 나온다 (테스트는 합성 기록으로).
//
//  지표 (문종빈/1031/14번작업-추가할일-진행중.md T7 표)
//   순간이동 수   보간 결과 프레임 사이 이동 > 차 3m · 사람 1m 인 프레임 수 / 분 (정상 이동 구간 exclude 는 뺌)
//   고무줄        보간 자리가 진행 방향 반대로 0.3m 넘게 되돌아간 횟수 / 분
//   속도 CV       프레임 사이 이동거리 변동계수 (realtime-sync.md 와 같음)
//   동승 지연 p95 운전자 보낸 시각 → 동승자 화면 반영 (원 궤적을 알고 있으니 보이는 자리 → 보낸 시각으로 되짚음)
//   좌석 불일치   서버 동승 상태와 화면 rideAlong 상태가 1초 넘게 다른 횟수
//   중복 탑승     한 주민이 두 차의 riders 에 있거나 · 같은 차에 두 번 · 좌석 번호 중복
//   차 두 대      한 차(주인 기준) 를 운전 중(carOn && carDriving)인 주민이 2명 이상인 프레임
//   재접속 성공   끊김 ≤ 20초 → 같은 번호 · 같은 좌석, 20초 넘으면 양쪽 다 정리
// ============================================================
import { pushPose, samplePose, pushFastCar, sampleFastCar } from '../../frontend/src/game/remoteMotion.js';

export const FPS = 60;
export const TELEPORT_CAR = 3, TELEPORT_WALK = 1, RUBBER_BAND = 0.3;
export const LEAVE_GRACE_MS = 20_000, LOST_NOTICE_MS = 3000, MISMATCH_GRACE_MS = 1000;

export function percentile(xs, p) {
  const a = xs.filter(Number.isFinite).sort((x, y) => x - y);
  return a.length ? a[Math.min(a.length - 1, Math.floor(a.length * p))] : null;
}

const minutesOf = (frames) => (frames.length > 1 ? (frames[frames.length - 1].t - frames[0].t) / 60000 : 0);
const perMin = (count, minutes) => (minutes > 0 ? count / minutes : null);
const inWindows = (t, windows) => windows.some(([a, b]) => t >= a && t <= b);

/** 프레임 [{t,x,z}] → 사이 이동이 threshold 넘는 프레임 수. exclude: [[from, to], …] 정상 순간이동(택시 · 다시 태움) 구간 */
export function countTeleports(frames, { threshold = TELEPORT_CAR, exclude = [] } = {}) {
  let count = 0;
  for (let i = 1; i < frames.length; i++) {
    if (inWindows(frames[i].t, exclude)) continue;
    if (Math.hypot(frames[i].x - frames[i - 1].x, frames[i].z - frames[i - 1].z) > threshold) count++;
  }
  return { count, perMin: perMin(count, minutesOf(frames)) };
}

/**
 * 고무줄: 진행 방향(직전 window 프레임 동안의 순이동) 반대쪽으로 연달아 움직인 거리 합이 threshold 넘으면 1번.
 * 순간이동 크기(teleport) 이상은 고무줄로 안 셈 (따로 셈)
 */
export function countRubberBands(frames, { threshold = RUBBER_BAND, window = 6, teleport = TELEPORT_CAR } = {}) {
  let count = 0, back = 0;
  for (let i = window + 1; i < frames.length; i++) {
    const a = frames[i - 1 - window], p = frames[i - 1], c = frames[i];
    const hx = p.x - a.x, hz = p.z - a.z, hl = Math.hypot(hx, hz);
    const sx = c.x - p.x, sz = c.z - p.z, sl = Math.hypot(sx, sz);
    if (hl < 1e-6 || sl > teleport) { if (back > threshold) count++; back = 0; continue; }
    const proj = (sx * hx + sz * hz) / hl;
    if (proj < 0) back += -proj;
    else { if (back > threshold) count++; back = 0; }
  }
  if (back > threshold) count++;
  return { count, perMin: perMin(count, minutesOf(frames)) };
}

/** 프레임 사이 이동거리 변동계수 (표준편차 / 평균). 순간이동(teleport 넘는 걸음)은 뺌. 점이 모자라면 null */
export function speedCv(frames, { teleport = Infinity } = {}) {
  const d = [];
  for (let i = 1; i < frames.length; i++) {
    const s = Math.hypot(frames[i].x - frames[i - 1].x, frames[i].z - frames[i - 1].z);
    if (s <= teleport) d.push(s);
  }
  if (d.length < 3) return null;
  const m = d.reduce((p, q) => p + q, 0) / d.length;
  if (m <= 0) return null;
  return Math.sqrt(d.reduce((p, q) => p + (q - m) ** 2, 0) / d.length) / m;
}

/**
 * 원 궤적(중심 cx, cz · 각속도 w rad/ms · 시작 t0 · 시작 각 th0)으로 보낸 자리 → 보이는 프레임마다 지연(ms) = t − 보낸 시각.
 * 각은 한 바퀴마다 같아지므로 프레임 시각에서 [−반 바퀴, +반 바퀴) 안의 보낸 시각을 고른다
 */
export function circleLags(frames, { cx, cz, w, t0, th0 = 0 }) {
  const period = (Math.PI * 2) / w;
  return frames.map((f) => {
    let th = Math.atan2(f.z - cz, f.x - cx) - th0;
    const base = (f.t - t0) * w; // 지금 보낸다면 각
    th += Math.round((base - th) / (Math.PI * 2)) * Math.PI * 2;
    let sentAt = t0 + th / w;
    while (f.t - sentAt >= period / 2) sentAt += period;
    while (f.t - sentAt < -period / 2) sentAt -= period;
    return f.t - sentAt;
  });
}

/** 화면이 끊긴 뒤 "연결을 다시 잇는 중"(확인 대기)으로 동승 여부를 주장하지 않는 구간 — 불일치로 세지 않음 (14번 T3) */
export const WAITING = '?waiting';

/**
 * 두 계단 함수(server · client: [{t, v}] 시각순, v = 탄 차 운전자 id 또는 null · WAITING)가 graceMs 넘게 다르면 1번.
 * from ~ to 구간만 (to 에서 열려 있는 불일치도 길면 셈) → { count, longestMs, totalMs }
 */
export function seatMismatches(server, client, { graceMs = MISMATCH_GRACE_MS, from = -Infinity, to = Infinity } = {}) {
  const times = [...new Set([...server, ...client].map((e) => e.t))].sort((a, b) => a - b);
  const at = (line, t) => { let v = null; for (const e of line) { if (e.t > t) break; v = e.v ?? null; } return v; };
  let count = 0, longest = 0, total = 0, since = null;
  const close = (t) => {
    if (since == null) return;
    const len = t - since;
    total += len; longest = Math.max(longest, len);
    if (len > graceMs) count++;
    since = null;
  };
  for (const t of times) {
    if (t > to) break;
    const sv = at(server, t), cv = at(client, t);
    const differ = sv !== cv && sv !== WAITING && cv !== WAITING;
    const tt = Math.max(t, from);
    if (differ && since == null) since = tt;
    else if (!differ) close(tt);
  }
  if (since != null && Number.isFinite(to)) close(to);
  return { count, longestMs: Math.round(longest), totalMs: Math.round(total) };
}

/** 이 시간 안에 다음 ride 알림이 오면 같은 서버 묶음 (한 잠금 안에서 연달아 보낸 announce) → 앞 스냅숏은 판정 안 함 */
export const RIDE_BATCH_MS = 50;

/**
 * 동승 상태 스냅숏 [{t, cars: [{driver, riders: [id], seats?: {id: 좌석번호}}]}] → 문제가 있는 스냅숏 수와 내용.
 * 문제: 한 주민이 두 차에 · 같은 차 riders 에 두 번 · 운전자가 자기 차 동승자 · 좌석 번호 중복.
 * 다음 스냅숏이 batchMs 안에 오면 그 스냅숏은 건너뜀: 서버는 운전 바꾸기(IslandRides.swap · returnCar)에서 한 잠금 안에
 * announce(새 운전자) → announce(옛 운전자) 를 연달아 보내는데, 심판(운전자별 목록)이 둘 사이에 찍으면 옛 운전자의 낡은 목록이 남아
 * "두 차" 로 보인다 (14번 T7 재측정 조사). 실제 화면은 동승자별 상태라(최신 알림이 이김) 이 순간이 보이지 않는다.
 * 묶음이 끝난 뒤까지 남는 문제는 그대로 센다.
 */
export function duplicateBoarding(snapshots, { batchMs = RIDE_BATCH_MS } = {}) {
  let count = 0;
  const examples = [];
  for (let i = 0; i < snapshots.length; i++) {
    const s = snapshots[i], next = snapshots[i + 1];
    if (next && Number.isFinite(next.t) && Number.isFinite(s.t) && next.t - s.t <= batchMs) continue;
    const where = new Map(), issues = [];
    for (const car of s.cars ?? []) {
      const seen = new Set(), seatNos = new Set();
      for (const r of car.riders ?? []) {
        if (seen.has(r)) issues.push(`same-car:${r}`);
        seen.add(r);
        if (r === car.driver) issues.push(`self:${r}`);
        if (where.has(r) && where.get(r) !== car.driver) issues.push(`two-cars:${r}`);
        where.set(r, car.driver);
      }
      for (const n of Object.values(car.seats ?? {})) {
        if (seatNos.has(n)) issues.push(`seat:${car.driver}#${n}`);
        seatNos.add(n);
      }
    }
    if (issues.length) { count++; if (examples.length < 5) examples.push({ t: s.t, issues }); }
  }
  return { count, examples };
}

/** 주민 스냅숏 [{t, residents: [{id, driving, carOwner?}]}] → 한 차(carOwner ?? id)를 2명 이상 운전 중인 프레임 수 */
export function twoCars(snapshots) {
  let count = 0;
  for (const s of snapshots) {
    const n = new Map();
    for (const r of s.residents ?? []) if (r.driving) n.set(r.carOwner ?? r.id, (n.get(r.carOwner ?? r.id) ?? 0) + 1);
    if ([...n.values()].some((k) => k >= 2)) count++;
  }
  return { count };
}

/** 주민 스냅숏에서 주인 owner 의 차(carOwner === owner)를 운전 중인 주민이 하나도 없는 프레임 수 — 운전 바꾸기 중 "차 0대" (14번 T2) */
export function zeroCars(snapshots, owner) {
  let count = 0;
  for (const s of snapshots) {
    if (!(s.residents ?? []).some((r) => r.driving && (r.carOwner ?? r.id) === owner)) count++;
  }
  return { count };
}

/**
 * 재접속 시도 [{cutMs, sameId, serverRiding, clientRiding}] → ≤ grace: 같은 번호 · 서버도 화면도 같은 차면 성공,
 * > grace: 서버도 화면도 내렸으면(정리) 성공
 */
export function reconnectSummary(attempts, { graceMs = LEAVE_GRACE_MS } = {}) {
  const rows = attempts.map((a) => ({
    ...a,
    expect: a.cutMs <= graceMs ? 'same-seat' : 'cleaned',
    ok: a.cutMs <= graceMs ? !!(a.sameId && a.serverRiding && a.clientRiding) : !a.serverRiding && !a.clientRiding,
  }));
  const ok = rows.filter((r) => r.ok).length;
  return { total: rows.length, ok, rate: rows.length ? ok / rows.length : null, rows };
}

/** 끊긴 뒤 화면이 동승을 "확인 대기"로 두는 최대 시간 (frontend rideAlong.js RESUME_WAIT_MS) */
export const RESUME_WAIT_MS = 25000;

/**
 * 화면의 동승 상태 흉내 (frontend rideAlong.js receive · suspend · restore + engine reset): ride 메시지로 탐 · 내림.
 * 끊긴 뒤 LOST_NOTICE_MS(3초) 안에 못 붙으면 reset → lost(): 14번 T3 부터는 내리지 않고 확인 대기,
 * 다시 붙은 welcome 의 ride 로 결정 (없으면 그때 내림 · 옛 서버처럼 ride 칸이 없어도 내림), RESUME_WAIT_MS 넘으면 그 시각에 내림.
 * 서버 쪽 진실을 따라갈 때는 lost() 를 안 부른다
 */
export class RideView {
  constructor(me) { this.me = me; this.driver = null; this.line = [{ t: -Infinity, v: null }]; this.riders = new Map(); this.waiting = null; }

  set(t, v) { if (this.driver !== v) { this.driver = v; this.line.push({ t, v }); } }

  receive(m, t) {
    if (m?.t === 'ride.car') { if (this.me != null) this.set(t, null); return; } // 운전대가 나에게 (14번 T2, rideAlong.js 와 같이 동승 표시를 지움)
    if (m?.t !== 'ride') return;
    const riders = Array.isArray(m.riders) ? m.riders : [];
    if (riders.length) this.riders.set(m.driver, [...riders]); else this.riders.delete(m.driver);
    if (this.me == null) return;
    if (riders.includes(this.me)) this.set(t, m.driver);
    else if (this.driver && m.driver === this.driver) this.set(t, null);
  }

  lost(t) { if (this.driver) { this.waiting = t; this.line.push({ t, v: WAITING }); } }

  /** 확인 대기 끝: 결과가 같은 차여도 계단에 다시 적음 (WAITING 다음 값) */
  settle(t, v) { this.driver = v; this.line.push({ t, v }); }

  /** 다시 붙은 welcome (m.ride: 서버가 가진 내 동승 상태 · undefined = 옛 서버) */
  welcome(m, t) {
    const since = this.waiting;
    this.waiting = null;
    if (since != null && t > since + RESUME_WAIT_MS) { this.settle(since + RESUME_WAIT_MS, null); return; } // 확인 대기가 먼저 끝남
    const r = m?.ride;
    const put = (v) => (since != null ? this.settle(t, v) : this.set(t, v));
    if (r === undefined) { if (since != null) put(null); return; }
    const riders = Array.isArray(r?.riders) ? r.riders : [];
    if (r && r.driver !== this.me && riders.includes(this.me)) put(r.driver);
    else if (this.driver || since != null) put(null);
  }

  /** 지금 차들 (중복 탑승 스냅숏용) */
  cars() { return [...this.riders].map(([driver, riders]) => ({ driver, riders })); }
}

/** 일정한 프레임 시각들 */
function frameTimes(from, to, fps) {
  const out = [];
  for (let t = from; t <= to; t += 1000 / fps) out.push(t);
  return out;
}

/**
 * 구경꾼 화면: state 로 받은 한 주민의 기록 [{at, p}] (p = 디코드한 자세, car 포함) → 60fps 보간 프레임 [{t,x,z}].
 * 차가 있으면 차 자리, 없으면 사람 자리
 */
export function replayTick(events, { from, to, fps = FPS }) {
  const r = { buf: [] };
  const out = [];
  let i = 0;
  for (const t of frameTimes(from, to, fps)) {
    while (i < events.length && events[i].at <= t) { pushPose(r, events[i].p, events[i].at); i++; }
    const s = samplePose(r, t, 1 / fps);
    if (!s) continue;
    out.push(s.c ? { t, x: s.c.x, z: s.c.z } : { t, x: s.x, z: s.z });
  }
  return out;
}

/**
 * 동승자 화면: rc(빠른 길) 기록 [{at, m:{ts,x,z,h}}] + 운전자 state 기록 [{at, p}] → 60fps 프레임 [{t,x,z,src}].
 * 빠른 길이 끊기면(FAST_STALE) others.js 처럼 tick 의 차로
 */
export function replayRider(rcEvents, stateEvents, { from, to, fps = FPS }) {
  const r = { buf: [] };
  const out = [];
  let i = 0, j = 0;
  for (const t of frameTimes(from, to, fps)) {
    while (i < rcEvents.length && rcEvents[i].at <= t) { pushFastCar(r, rcEvents[i].m, rcEvents[i].at); i++; }
    while (j < stateEvents.length && stateEvents[j].at <= t) { pushPose(r, stateEvents[j].p, stateEvents[j].at); j++; }
    const fast = sampleFastCar(r, t);
    if (fast) { out.push({ t, x: fast.x, z: fast.z, src: 'fast' }); continue; }
    const s = samplePose(r, t, 1 / fps);
    if (s?.c) out.push({ t, x: s.c.x, z: s.c.z, src: 'tick' });
  }
  return out;
}

/**
 * 합격 판정 (T7 표). m = { rider: {teleports, rubberPerMin, cv, lagP95}, watcher: {...}, seatMismatch, duplicate, twoCars, reconnect }
 * baselineCv: 손실 없는 기준값 (없으면 CV 줄은 기록만). 값이 없는 줄(시나리오를 안 돌림)은 판정하지 않음
 */
export function judge(m, { baselineCv = null } = {}) {
  const rows = [];
  const row = (name, value, criterion, ok) => rows.push({ name, value, criterion, ok });
  if (m.rider) {
    row('순간이동 (동승자 화면)', m.rider.teleports, '0', m.rider.teleports === 0);
    row('고무줄 /분 (동승자)', m.rider.rubberPerMin, '≤ 2', m.rider.rubberPerMin != null && m.rider.rubberPerMin <= 2);
    row('동승 지연 p95 ms', m.rider.lagP95, '< 200', m.rider.lagP95 != null && m.rider.lagP95 < 200);
    row('속도 CV (동승자)', m.rider.cv, baselineCv != null ? `≤ ${(baselineCv * 1.5).toFixed(3)} (기준 ×1.5)` : '기록만',
      baselineCv != null ? m.rider.cv != null && m.rider.cv <= baselineCv * 1.5 : null);
  }
  if (m.watcher) {
    row('순간이동 /분 (구경꾼)', m.watcher.teleportsPerMin, '≤ 1', m.watcher.teleportsPerMin != null && m.watcher.teleportsPerMin <= 1);
    row('고무줄 /분 (구경꾼)', m.watcher.rubberPerMin, '≤ 2', m.watcher.rubberPerMin != null && m.watcher.rubberPerMin <= 2);
    row('속도 CV (구경꾼)', m.watcher.cv, '기록만', null);
  }
  if (m.seatMismatch != null) row('좌석 불일치', m.seatMismatch, '0', m.seatMismatch === 0);
  if (m.duplicate != null) row('중복 탑승', m.duplicate, '0', m.duplicate === 0);
  if (m.twoCars != null) row('차 두 대', m.twoCars, '0', m.twoCars === 0);
  if (m.swap && !m.swap.skipped) {
    row('운전 바꾸기 성공', `${m.swap.ok}/${m.swap.handoffs}`, '100%', m.swap.handoffs > 0 && m.swap.ok === m.swap.handoffs);
    row('차 0대 (운전 바꾸기 중)', m.swap.zeroCars, '0', m.swap.zeroCars === 0);
  }
  if (m.reconnect) row('재접속 성공', `${m.reconnect.ok}/${m.reconnect.total}`, '100%', m.reconnect.total > 0 && m.reconnect.ok === m.reconnect.total);
  return { pass: rows.every((r) => r.ok !== false), rows };
}

// 서버 시계 맞추기 (실시간 동기화 S4, docs/designs/realtime-sync.md B3) — NTP 식
//  화면이 { t:clk, c: 내 시각 } 을 보내면 서버가 { t:clk, c, now: 서버 시각 } 으로 답한다.
//  한 번 잴 때 offset = now + RTT/2 - 받은 시각 (서버 → 화면 길이 RTT 의 절반이라고 봄).
//  여러 번 재서 RTT 가 가장 짧은 값을 쓴다 (줄에서 덜 기다린 표본일수록 반쪽 가정이 맞음).
//  처음 맞출 때만 바로 바꾸고, 그다음부터는 1초에 10ms 까지만 따라간다 (NPC · 섬 시계가 튀지 않게).

export const CLOCK_SAMPLES = 5;          // 한 번 맞출 때 재는 횟수
export const CLOCK_GAP_MS = 150;         // 표본 사이 간격
export const CLOCK_EVERY_MS = 30_000;    // 다시 맞추는 주기
export const CLOCK_SLEW_MS_PER_S = 10;   // 처음 뒤로는 1초에 이만큼까지만 따라감

/** 표본 하나: c 보낸 시각 · now 서버 시각 · recv 받은 시각 (c · recv 는 같은 내 시계) → { rtt, offset } | null */
export function clockSample(c, now, recv) {
  if (![c, now, recv].every(Number.isFinite)) return null;
  const rtt = recv - c;
  if (rtt < 0) return null;
  return { rtt, offset: now + rtt / 2 - recv };
}

/** RTT 가 가장 짧은 표본의 offset (표본이 없으면 null) */
export function bestOffset(samples) {
  let best = null;
  for (const s of samples) if (s && (!best || s.rtt < best.rtt)) best = s;
  return best ? best.offset : null;
}

export class ClockSync {
  constructor({ slew = CLOCK_SLEW_MS_PER_S } = {}) {
    this.slew = slew;
    this.cur = null;     // 지금 쓰는 offset (서버 시각 - 내 시각)
    this.target = null;  // 따라가는 중인 offset
    this.at = 0;         // cur 를 마지막으로 계산한 내 시각
    this.synced = false; // RTT 를 보정해 한 번이라도 맞췄음
    this.samples = [];
    this.rtt = null;     // 마지막으로 맞출 때 가장 짧았던 왕복 (ms, 동승 지연 보고 14번 T8)
  }

  /** welcome 의 now 로 대강 (RTT 보정 없음). 이미 제대로 맞췄으면 그대로 둔다 */
  rough(offset, t) {
    if (this.synced || !Number.isFinite(offset)) return;
    this.cur = this.target = offset; this.at = t;
  }

  add(c, now, recv) { const s = clockSample(c, now, recv); if (s) this.samples.push(s); return !!s; }

  /** 모은 표본으로 맞춤 → 고른 offset (표본이 없으면 null, 그대로). 처음이면 바로, 아니면 천천히 따라감 */
  settle(t) {
    const b = bestOffset(this.samples);
    const rtts = this.samples.filter(Boolean).map((x) => x.rtt);
    if (rtts.length) this.rtt = Math.min(...rtts);
    this.samples = [];
    if (b === null) return null;
    if (!this.synced || this.cur === null) { this.cur = this.target = b; this.at = t; this.synced = true; return b; }
    this.read(t);
    this.target = b;
    return b;
  }

  /** 내 시각 t 의 offset (연결 전엔 null). target 쪽으로 지난 시간 × slew 만큼만 움직인다 */
  read(t) {
    if (this.cur === null) return null;
    const dt = Math.max(0, t - this.at);
    this.at = Math.max(this.at, t);
    const d = this.target - this.cur, step = (this.slew * dt) / 1000;
    this.cur = Math.abs(d) <= step ? this.target : this.cur + Math.sign(d) * step;
    return this.cur;
  }
}

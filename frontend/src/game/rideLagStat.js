// ============================================================
//  동승 화면 지연 보고 (14번 T8): 동승 중 받은 rc(운전자 차 자세)의 지연을 모아 1분마다 p95 하나를 서버에 {t:stat, rideLagP95}
//  - 운전자 보낸 시각 ts 는 운전자 쪽 performance.now() (u16) 라 내 시계와 바로 비교할 수 없다 → remoteMotion 과 같은
//    "보낸 쪽 타임라인"(offset = 최근 2초 min(도착 − ts))으로 바꿔, 가장 빨리 온 점보다 늦게 온 만큼(excess)을 잰다.
//  - 화면은 FAST_DELAY 만큼 늦게 그리므로, 그 안에 온 점은 FAST_DELAY 로 보이고 더 늦은 점은 늦은 만큼 보인다 → max(FAST_DELAY, excess).
//  - 가장 빠른 길 자체(운전자 → 서버 → 나)는 위 방식으로는 안 보이므로 내 왕복 시간(시계 맞추기 RTT)을 더한다 (대칭 가정, 추정).
//  - 서버는 이 값을 믿지 않는다: 동승 중일 때만 · 1분 1회 · 0 ~ 10초 숫자만 지표에 넣는다 (Island.stat).
// ============================================================
import { FAST_DELAY, sampleTime } from './remoteMotion.js';

export const STAT_EVERY_MS = 60_000; // 보고 간격 (서버는 55초 안의 두 번째를 버림)
export const MIN_SAMPLES = 20;       // 1분에 rc 가 이보다 적으면 보고하지 않음 (잠깐 탄 것 · 운전자 탭 숨김)
const MAX_SAMPLES = 1200;            // rc 10Hz × 1분 = 600 의 두 배까지만
const MAX_MS = 10_000;               // 이보다 큰 값은 서버가 버리므로 보내지 않음

export class RideLagStat {
  constructor() { this.samples = []; this.holder = null; this.driver = null; }

  /** rc 하나 (m = { id, ts }, now = performance.now(), rtt = 내 왕복 ms 또는 null) */
  add(m, now, rtt) {
    if (!Number.isInteger(m?.ts) || m.ts < 0 || m.ts > 0xffff || !Number.isFinite(now)) return;
    if (this.driver !== m.id) { this.driver = m.id; this.holder = {}; } // 운전자가 바뀜 → 타임라인 새로
    const t = sampleTime(this.holder, m.ts, now);
    const excess = Math.max(0, now - t);
    const base = Number.isFinite(rtt) && rtt >= 0 && rtt < MAX_MS ? rtt : 0;
    if (this.samples.length < MAX_SAMPLES) this.samples.push(Math.max(FAST_DELAY, excess) + base);
  }

  /** 모은 값의 p95 (ms, 정수) 를 꺼내고 비움. 표본이 모자라면 null */
  take() {
    const s = this.samples;
    this.samples = [];
    if (s.length < MIN_SAMPLES) return null;
    s.sort((a, b) => a - b);
    const p = s[Math.min(s.length - 1, Math.ceil(s.length * 0.95) - 1)];
    return Number.isFinite(p) && p >= 0 && p <= MAX_MS ? Math.round(p) : null;
  }

  clear() { this.samples = []; this.holder = null; this.driver = null; }
}

// 다른 주민 보간의 보낸 시각 타임라인 (실시간 동기화 S1, docs/designs/realtime-sync.md A1)
import test from 'node:test';
import assert from 'node:assert/strict';
import { pushPose, samplePose, markFar, sampleTime, DELAY } from '../src/game/remoteMotion.js';

const fresh = () => ({ buf: [] });
let seed = 11;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };

/**
 * 25m/s 로 직선을 달리는 차. 실제처럼: 보내는 쪽은 0.1초마다(프레임 경계로 0~17ms 흔들림) · 서버는 자기 0.1초 tick 에
 * 그사이 온 마지막 move 하나만 (A1: 두 개가 오면 하나 버림, 비면 안 보냄) · 받는 쪽 도착은 순서대로(TCP) + 흔들림
 */
function drive({ start = 1000, tsBase = 123, n = 60, withTs = true } = {}) {
  const moves = [];
  for (let i = 0; i < n; i++) {
    const sent = start + i * 100 + rnd() * 17, x = (sent - start) * 0.025; // 25m/s 그대로 (보낸 순간의 자리)
    moves.push({ at: sent + 10 + rnd() * 30, p: { id: 'a', x, y: 0, z: 0, yaw: 0, a: 'idle', car: { x, z: 0, h: 0, d: true }, ...(withTs ? { ts: (tsBase + sent - start) & 0xffff } : {}) } });
  }
  const arrivals = [];
  let j = 0, prev = 0;
  for (let tick = start + 37; j < moves.length; tick += 100) {
    let last = null;
    while (j < moves.length && moves[j].at <= tick) last = moves[j++];
    if (!last) continue;
    prev = Math.max(prev, tick + 10 + rnd() * 40);
    arrivals.push({ arrive: prev, p: last.p });
  }
  return arrivals;
}

const cv = (xs) => { const m = xs.reduce((a, b) => a + b, 0) / xs.length; return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length) / m; };

test('도착이 흔들려도 ts 가 맞으면 점 간격이 고르다 (0.1초)', () => {
  const r = fresh();
  for (const { arrive, p } of drive({ n: 20 })) pushPose(r, p, arrive);
  const gaps = [];
  for (let i = 1; i < r.buf.length; i++) gaps.push(r.buf[i].t - r.buf[i - 1].t);
  // 점 간격 = 보낸 간격 (0.1초 ± 프레임 흔들림, 버려진 점이면 0.2초). 도착 간격처럼 0.1초 tick 에 붙지 않음
  const sent = [];
  for (let i = 1; i < r.buf.length; i++) sent.push(r.buf[i].x / 25 * 1000 - r.buf[i - 1].x / 25 * 1000);
  const late = gaps.slice(8).map((g, i) => Math.abs(g - sent[i + 8]));
  assert.ok(late.every((d) => d < 18), `gaps ${gaps.map((g) => g.toFixed(0))} vs sent ${sent.map((g) => g.toFixed(0))}`);
});

test('그려지는 속도: ts 타임라인은 도착 시각보다 훨씬 고르다', () => {
  const run = (withTs) => {
    seed = 11;
    const r = fresh(), arr = drive({ n: 80, withTs });
    const speeds = [];
    let prev = null, j = 0;
    const end = arr[arr.length - 1].arrive;
    // 60fps 로 뽑아 프레임 사이 이동거리 (그 프레임까지 도착한 점만 넣고)
    for (let now = 1500; now < end; now += 1000 / 60) {
      while (j < arr.length && arr[j].arrive <= now) { pushPose(r, arr[j].p, arr[j].arrive); j++; }
      const s = samplePose(r, now, 1 / 60);
      if (prev) speeds.push(s.c.x - prev.c.x);
      prev = s;
    }
    return cv(speeds.slice(60));
  };
  const byArrival = run(false), byTs = run(true);
  assert.ok(byTs < 0.03, `ts CV ${byTs}`);
  assert.ok(byTs < byArrival / 5, `arrival CV ${byArrival} vs ts ${byTs}`);
});

test('u16 감김: 65535 → 0 을 지나도 시각이 이어진다', () => {
  const r = fresh();
  const ts0 = 65536 - 250;
  for (let i = 0; i < 6; i++) pushPose(r, { id: 'a', x: i, y: 0, z: 0, yaw: 0, ts: (ts0 + i * 100) & 0xffff }, 5000 + i * 100 + 30);
  const gaps = r.buf.slice(1).map((p, i) => p.t - r.buf[i].t);
  assert.deepEqual(gaps, [100, 100, 100, 100, 100]);
});

test('오래 조용했다 다시 오면(감김 여러 번) 도착 간격으로 감긴 횟수를 맞춘다', () => {
  const r = fresh();
  assert.equal(sampleTime(r, 1000, 10_000), 10_000);
  // 200초(감김 3번 + 3.4초) 뒤 → offset 그대로
  const later = 10_000 + 200_000;
  const t = sampleTime(r, (1000 + 200_000) & 0xffff, later);
  assert.equal(t, later);
});

test('보낸 쪽 시계가 뛰면(새로고침) 새로 잡고, ts 가 없으면 도착 시각', () => {
  const r = fresh();
  sampleTime(r, 100, 1000);
  sampleTime(r, 200, 1100);
  assert.equal(sampleTime(r, 40000, 1200), 1200, '뜀 → 새 offset');
  assert.equal(sampleTime(r, 40100, 1300), 1300);
  assert.equal(sampleTime(r, undefined, 1400), 1400);
  assert.equal(r.sync, null);
});

test('순간이동 · markFar 뒤에는 시각을 새로 잡고 roster 는 그대로', () => {
  const r = fresh();
  pushPose(r, { id: 'a', x: 0, y: 0, z: 0, yaw: 0, ts: 100 }, 1000);
  pushPose(r, { id: 'a', x: 1, y: 0, z: 0, yaw: 0, ts: 200 }, 1100);
  pushPose(r, { id: 'a', x: 100, y: 0, z: 0, yaw: 0, ts: 300 }, 1250); // 순간이동 (늦게 옴)
  assert.equal(r.buf.length, 1);
  assert.equal(r.buf[0].t, 1250, '새 offset (도착 시각)');
  assert.ok(markFar(r, { id: 'a', x: 5, z: 5, pl: 'world' }, 2000));
  assert.equal(r.far, true);
  assert.equal(r.sync, null);
  pushPose(r, { id: 'a', x: 5.5, y: 0, z: 5, yaw: 0, ts: 9000 }, 2600);
  assert.equal(r.far, false);
  assert.equal(r.buf[r.buf.length - 1].t, 2600);
  assert.ok(samplePose(r, 2600 + DELAY, 0));
});

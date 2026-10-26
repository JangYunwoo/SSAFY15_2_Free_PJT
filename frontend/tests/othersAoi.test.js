// 거리로 거르기 (서버 다듬기 S5): 중간 거리(hz:2) 보간 · roster 의 "멂" 처리 — 퇴장 없이 숨기고 대강 자리만
import test from 'node:test';
import assert from 'node:assert/strict';
import { pushPose, samplePose, markFar, DELAY, SLOW_DELAY } from '../src/game/remoteMotion.js';

const resident = () => ({ buf: [], anim: 'idle', place: 'world' });

test('roster 에 있는 주민은 멂: 대강 자리 · 장소만 바뀌고, 다시 state 가 오면 멂이 풀린다', () => {
  const r = resident();
  pushPose(r, { x: 10, y: 1, z: 10, yaw: 0.5, a: 'walk', pl: 'world', car: { x: 12, z: 10, h: 1, d: false } }, 1000);
  assert.equal(markFar(r, { id: 'm1', x: 240, z: -80, pl: 'world' }, 6000), true);
  assert.equal(r.far, true);
  assert.equal(r.anim, 'idle', '제자리 걷기 하지 않음');
  assert.deepEqual([r.buf.length, r.buf[0].x, r.buf[0].z, r.buf[0].y], [1, 240, -80, 1]);
  assert.deepEqual(r.buf[0].c, { x: 12, z: 10, h: 1, d: false }, '세워 둔 차 자리는 그대로');
  markFar(r, { id: 'm1', x: 0, z: 0, pl: 'shop:cafe', c: [5, 6, 0.3] }, 7000);
  assert.equal(r.place, 'shop:cafe');
  assert.deepEqual(r.buf[0].c, { x: 5, z: 6, h: 0.3, d: false });
  assert.equal(markFar(r, { id: 'm1', x: 'x', z: 0 }, 7500), false, '이상한 값은 무시');
  pushPose(r, { x: 1, y: 0, z: 1, yaw: 0, a: 'run', pl: 'world' }, 8000);
  assert.equal(r.far, false);
});

test('중간 거리(hz:2) 주민은 0.5초 간격 점 사이를 멈추지 않고 이어서 보간한다', () => {
  const r = resident();
  for (let k = 0; k <= 4; k++) pushPose(r, { x: k * 2, y: 0, z: 0, yaw: 0, a: 'walk', pl: 'world', hz: 2 }, 1000 + k * 500);
  assert.equal(r.slow, true);
  assert.equal(r.buf.length, 5, '0.5초 간격은 멈춤으로 보지 않음 (가짜 멈춤 점 없음)');
  const xs = [];
  for (let t = 2600; t <= 3000; t += 100) xs.push(samplePose(r, t, 0.1).x);
  for (let k = 1; k < xs.length; k++) assert.ok(xs[k] > xs[k - 1], `계속 앞으로 (${xs})`);
  assert.ok(xs.at(-1) < 8, '마지막 점에 붙어 서 있지 않음');
});

test('0.5초 간격으로 차를 타고 빨리 가도(한 번에 15m) 순간이동으로 보지 않는다', () => {
  const r = resident();
  for (let k = 0; k <= 3; k++) pushPose(r, { x: k * 15, y: 0, z: 0, yaw: 0, a: 'idle', pl: 'world', hz: 2, car: { x: k * 15, z: 0, h: 0, d: true } }, 1000 + k * 500);
  assert.equal(r.buf.length, 4);
  const s = samplePose(r, 2350, 0);
  assert.ok(s.x > 15 && s.x < 30 && s.c.x > 15 && s.c.x < 30, JSON.stringify(s));
});

test('가까운(10Hz) 주민은 0.15초 늦게, 중간 → 가까움이 되면 지연이 천천히 줄어 튀지 않는다', () => {
  const r = resident();
  pushPose(r, { x: 0, y: 0, z: 0, yaw: 0, a: 'walk', pl: 'world', hz: 2 }, 1000);
  samplePose(r, 1000, 0.016);
  assert.equal(r.delay, SLOW_DELAY);
  pushPose(r, { x: 0.4, y: 0, z: 0, yaw: 0, a: 'walk', pl: 'world' }, 1100);
  samplePose(r, 1116, 0.016);
  assert.ok(r.delay < SLOW_DELAY && r.delay > SLOW_DELAY - 10, `한 프레임에 조금만 (${r.delay})`);
  for (let k = 0; k < 120; k++) samplePose(r, 1116 + k * 16, 0.016);
  assert.equal(r.delay, DELAY);
});

test('가까운 주민: tick 하나를 건너뛰고 늦게 와도 멈추지 않고 계속 걸어간다 (버벅임)', () => {
  const r = resident();
  // 0.1초 간격으로 1m 씩 걷는데, 4번째 점은 오지 않고(서버 tick 건너뜀) 5번째 점은 60ms 늦게 옴
  const arrive = [1000, 1100, 1200, 1300, null, 1560, 1600, 1700, 1800];
  const frames = [];
  for (let now = 1000; now <= 1900; now += 16) {
    arrive.forEach((t, k) => { if (t != null && t > now - 16 && t <= now) pushPose(r, { x: k, y: 0, z: 0, yaw: 0, a: 'walk', pl: 'world' }, t); });
    if (now >= 1000 + DELAY) frames.push(samplePose(r, now, 0.016).x);
  }
  for (let i = 1; i < frames.length; i++) assert.ok(frames[i] > frames[i - 1], `${i} 번째 프레임에서 멈춤 (${frames[i - 1]} → ${frames[i]})`);
});

test('다른 주민의 방향은 짧은 쪽으로 부드럽게 돈다', () => {
  const r = resident();
  pushPose(r, { x: 0, y: 0, z: 0, yaw: 3.0, a: 'walk', pl: 'world' }, 1000);
  pushPose(r, { x: 0.1, y: 0, z: 0, yaw: -3.0, a: 'walk', pl: 'world' }, 1100);
  const yaw = samplePose(r, 1050 + DELAY, 0).yaw;
  assert.ok(Math.abs(Math.abs(yaw) - Math.PI) < 0.01, `반대쪽으로 크게 돌지 않고 π 근처 (${yaw})`);
});

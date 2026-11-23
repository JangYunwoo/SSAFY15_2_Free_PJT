import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MISTAKE, PEDAL, rollMistake, seededRandom, slew, STEER_LAG, STEER_RATE, steerLag, traitsFor } from '../src/racing/race/aiHumanize.ts';

const dt = 1 / 60;

test('시드 난수: 같은 시드 = 같은 수열, 0 이상 1 미만, 시드가 다르면 다름', () => {
  const a = seededRandom(7), b = seededRandom(7), c = seededRandom(8);
  const xs = Array.from({ length: 1000 }, () => a());
  assert.deepEqual(xs, Array.from({ length: 1000 }, () => b()));
  assert.ok(xs.every((x) => x >= 0 && x < 1));
  assert.notDeepEqual(xs.slice(0, 10), Array.from({ length: 10 }, () => c()));
  const mean = xs.reduce((s, x) => s + x, 0) / xs.length;
  assert.ok(Math.abs(mean - 0.5) < 0.05, String(mean));
});

test('조향: 핸들은 한 스텝에 STEER_RATE (가운데로는 1.5배) 넘게 안 돌아감 — 왼쪽 끝 → 오른쪽 끝도 몇 프레임에 걸쳐', () => {
  let steer = -1, steps = 0;
  while (steer < 1 && steps < 1000) {
    const next = slew(steer, 1, STEER_RATE, STEER_RATE * 1.5, dt);
    assert.ok(Math.abs(next - steer) <= STEER_RATE * 1.5 * dt + 1e-9);
    steer = next;
    steps++;
  }
  assert.equal(steer, 1);
  // 가운데까지 1.5배 속도, 그다음 끝까지 기본 속도 ≈ (1 / 1.5 + 1) / STEER_RATE 초
  assert.ok(steps >= Math.floor((1 / 1.5 + 1) / STEER_RATE / dt), String(steps));
  // 목표에 닿으면 그대로 (넘치지 않음)
  assert.equal(slew(0.5, 0.51, STEER_RATE, STEER_RATE, dt), 0.51);
});

test('조향 지연: 카트(느린 차)는 길게, 나머지는 짧게', () => {
  assert.equal(steerLag(25), STEER_LAG.slowCar);
  assert.equal(steerLag(140 / 3.6), STEER_LAG.slowCar, '140 km/h Z카트도 기존 조향 지연 유지');
  assert.equal(steerLag(90), STEER_LAG.fast);
  assert.ok(STEER_LAG.slowCar > STEER_LAG.fast && STEER_LAG.fast > 0 && STEER_LAG.slowCar <= 0.15);
});

test('페달: 브레이크는 빨리 밟고 천천히 떼고, 가속은 부드럽게 밟고 빨리 뗌', () => {
  assert.equal(slew(0, 1, PEDAL.brakeOn, PEDAL.brakeOff, dt), PEDAL.brakeOn * dt);
  assert.equal(slew(1, 0, PEDAL.brakeOn, PEDAL.brakeOff, dt), 1 - PEDAL.brakeOff * dt);
  assert.ok(PEDAL.brakeOn > PEDAL.brakeOff && PEDAL.throttleOff > PEDAL.throttleOn);
  // 브레이크 끝까지 0.1초 안팎 (늦게 밟아 앞차를 받지 않게)
  assert.ok(1 / PEDAL.brakeOn <= 0.1);
});

test('개인차: 브레이크 지점은 0.875~0.925 (평균은 예전 고정값 0.9), 실수 확률은 작음', () => {
  const shares = [];
  for (let seed = 1; seed <= 2000; seed++) {
    const t = traitsFor(seededRandom(seed), (seed % 11) / 10);
    assert.ok(t.brakeShare >= 0.875 && t.brakeShare <= 0.925, String(t.brakeShare));
    assert.ok(t.mistakeChance >= MISTAKE.chance[0] && t.mistakeChance <= MISTAKE.chance[1]);
    shares.push(t.brakeShare);
  }
  const mean = shares.reduce((s, x) => s + x, 0) / shares.length;
  assert.ok(Math.abs(mean - 0.9) < 0.002, String(mean));
  assert.ok(MISTAKE.chance[1] <= 0.05, '실수는 작은 확률로만');
  assert.ok(MISTAKE.lateBrakeShare <= 1, '늦은 브레이크도 차가 낼 수 있는 제동력 안');
});

test('실수: 시드가 같으면 같은 곳에서, 빈도는 확률대로, 두 종류 다 나옴', () => {
  const roll = (seed, n, p) => {
    const r = seededRandom(seed);
    return Array.from({ length: n }, () => rollMistake(r, p));
  };
  assert.deepEqual(roll(3, 500, 0.03), roll(3, 500, 0.03));
  const xs = roll(11, 100000, 0.03);
  const made = xs.filter(Boolean);
  assert.ok(Math.abs(made.length / xs.length - 0.03) < 0.003, String(made.length));
  const late = made.filter((k) => k === 'lateBrake').length;
  assert.ok(late > made.length * 0.4 && late < made.length * 0.6, String(late));
  assert.ok(made.every((k) => k === 'lateBrake' || k === 'wide'));
  assert.equal(roll(5, 1000, 0).filter(Boolean).length, 0);
});

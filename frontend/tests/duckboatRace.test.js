import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createRace, stepRace, advance, tap, steer, toBot, liveRanks, startLanes, STEP } from '../src/game/minigames/duckboatRace.js';
import { goldenScenarios, runScenario } from './duckboatGolden.js';

const golden = JSON.parse(readFileSync(new URL('../../backend/src/test/resources/duckboat-race-golden.json', import.meta.url), 'utf8'));

test('골든 기록과 같음 (서버 DuckboatMatchTest 도 같은 파일로 검사) — 다르면 node scripts/record-duckboat-golden.mjs', () => {
  const now = goldenScenarios();
  assert.equal(golden.scenarios.length, now.length);
  golden.scenarios.forEach((g, k) => {
    const { expect, ...sc } = g;
    assert.deepEqual(sc, now[k], `${g.name}: 시나리오 입력이 바뀜`);
    assert.deepEqual(runScenario(sc), expect, `${g.name}: 결과가 기록과 다름`);
  });
});

test('같은 seed·같은 입력이면 같은 결과, seed 가 다르면 다른 판', () => {
  const run = (seed) => { const r = createRace({ seed, humans: 1 }); for (let k = 1; k <= 1200; k++) { if (k % 18 === 0) tap(r, 0); stepRace(r, STEP); } return r.boats.map((b) => [b.x, b.z, b.v]); };
  assert.deepEqual(run(5), run(5));
  assert.notDeepEqual(run(5), run(6));
});

test('advance 는 프레임 길이와 상관없이 STEP 단위 (긴 프레임은 8번까지만 따라잡음)', () => {
  const a = createRace({ seed: 3, humans: 1 }), b = createRace({ seed: 3, humans: 1 });
  for (let k = 0; k < 120; k++) advance(a, 1 / 60);
  for (let k = 0; k < 60; k++) advance(b, 1 / 30);
  assert.ok(Math.abs(a.t - b.t) < 1e-9 && Math.abs(a.boats[0].z - b.boats[0].z) < 1e-9);
  const c = createRace({ seed: 3, humans: 1 });
  assert.equal(advance(c, 5), 8);
});

test('출발 레인: 0번(사람)이 가운데, 모두 2.2 간격 · 사람 배만 탭·방향이 먹힘', () => {
  const xs = startLanes(6);
  assert.equal(xs.length, 6); assert.ok(Math.abs(xs[0]) < 1.2);
  assert.deepEqual([...xs].sort((p, q) => p - q).map((x, i, all) => (i ? Math.round((x - all[i - 1]) * 10) / 10 : 0)).slice(1), [2.2, 2.2, 2.2, 2.2, 2.2]);
  const r = createRace({ seed: 1, humans: 2 });
  assert.equal(tap(r, 1), true); assert.equal(tap(r, 3), false);
  steer(r, 3, 1); assert.equal(r.boats[3].steer, 0);
  steer(r, 0, 5); assert.equal(r.boats[0].steer, 1);
});

test('사람이 나가면 그 배를 봇이 이어 달려서 결승함', () => {
  const r = createRace({ seed: 11, boats: 3, humans: 2 });
  for (let k = 1; k <= 60 * 5; k++) { if (k % 15 === 0) { tap(r, 0); tap(r, 1); } stepRace(r, STEP); }
  toBot(r, 1);
  assert.equal(tap(r, 1), false);
  for (let k = 0; k < 60 * 50 && !r.boats[1].done; k++) stepRace(r, STEP);
  assert.ok(r.boats[1].done && r.boats[1].finishT > 0);
});

test('실제 판(부표·물살 있음, 방향 조작 안 함): 1초 3번이면 2등 안팎, 2번이면 뒤쪽, 5번이면 거의 1등', () => {
  const avgRank = (tps, seeds = 40) => {
    let sum = 0;
    for (let s = 0; s < seeds; s++) {
      const r = createRace({ seed: 500 + s, humans: 1 }), gap = Math.round(60 / tps);
      for (let k = 1; k <= 60 * 70 && !r.boats[0].done; k++) { if (k % gap === 0) tap(r, 0); stepRace(r, STEP); }
      sum += r.boats[0].done ? r.boats[0].rank : liveRanks(r)[0];
    }
    return sum / seeds;
  };
  const two = avgRank(2), three = avgRank(3), five = avgRank(5);
  console.log(`  평균 순위 — 1초 2번: ${two.toFixed(2)} · 3번: ${three.toFixed(2)} · 5번: ${five.toFixed(2)}`);
  assert.ok(three <= 2.5, `3번 ${three}`);
  assert.ok(two > three + 1, `2번 ${two}`);
  assert.ok(five < 1.3, `5번 ${five}`);
});

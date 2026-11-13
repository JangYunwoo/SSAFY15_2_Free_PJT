// 위치 묶음(hello.stateMs 200: 서버가 실행기 접속에 0.2초마다 보냄) — 위치를 읽는 실행기 기능이 어떻게 달라지는지 잰다.
// 같은 움직임을 0.1초마다(예전) · 0.2초마다(묶음) 받은 시민을 나란히 돌려, 차이가 정한 상한 안인지 본다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ISLAND_STATE_MS } from '../core/island-wire.mjs';
import { Social } from '../social.mjs';
import { WalkGrid, Wanderer } from '../walk.mjs';
import { loadCards } from '../card.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const GRID = WalkGrid.load(join(ROOT, 'data', 'walkgrid.json'));
const CARD = loadCards(join(ROOT, 'cards'))[0];

test('실행기 hello 는 stateMs 200 을 보낸다 (서버가 모르면 무시 → 예전처럼 0.1초)', () => {
  assert.equal(ISLAND_STATE_MS, 200);
  const runner = readFileSync(join(ROOT, 'runner.mjs'), 'utf8');
  const hello = runner.split(/\r?\n/).find((line) => line.includes("t: 'hello'"));
  assert.match(hello, /stateMs: ISLAND_STATE_MS/);
});

function social(now) {
  return new Social({ card: { nickname: '나', speech: '반말', habits: { greetChance: 1 } }, agentNames: ['시민B'], send: () => {}, rng: () => 0, now });
}

/** 사람이 다가오는 동안 0.1초마다 social.tick — 처음 '가까움'(near 에 들어감)으로 본 시각(ms) */
function firstNear(feedEveryMs, phaseMs, speed = 1.4) {
  let t = 0;
  const s = social(() => t);
  s.onMessage({ t: 'welcome', you: 'me', players: [{ id: 'h', name: '사람', x: 30, z: 0, pl: 'world' }] }, { x: 0, z: 0 });
  for (t = 0; t <= 30_000; t += 10) {
    if ((t - phaseMs) % feedEveryMs === 0 && t >= phaseMs) s.onMessage({ t: 'state', ps: [{ id: 'h', x: 30 - speed * t / 1000, z: 0, pl: 'world' }] }, { x: 0, z: 0 });
    if (t % 100 === 0) { s.tick({ x: 0, z: 0, pl: 'world' }); if (s.near.has('h')) return t; }
  }
  return null;
}

test('감정표현 인사: 사람이 다가올 때 알아채는 시각은 0.2초 묶음이 최대 0.1초 늦다 (걷기 · 뛰기, 서버 차례 엇갈림 모두)', () => {
  let worst = 0;
  for (const speed of [1.4, 4.5]) {
    for (let phase = 0; phase < 200; phase += 10) {
      const old = firstNear(100, phase % 100, speed), batched = firstNear(200, phase, speed);
      assert.ok(old !== null && batched !== null);
      const late = batched - old;
      assert.ok(late >= 0 && late <= 100, `speed ${speed} phase ${phase}: ${old} → ${batched}`);
      worst = Math.max(worst, late);
    }
  }
  assert.equal(worst, 100, '최악 0.1초 늦음 (0.2초 묶음의 실제 상한)');
});

test('걷기 이웃: 움직이는 시민을 0.2초 묶음으로 받아도 "멈춘 몸"으로 잘못 보지 않는다 (확인 · 묶음 차례 엇갈림 모두)', () => {
  for (let phase = 0; phase < 200; phase += 20) {
    let others = [{ x: 3, z: 0, name: '시민B', agent: true }];
    const w = new Wanderer(GRID, CARD, { rng: () => 0.5 });
    w.x = 0; w.z = 0;
    w.bodies = () => others;
    let wrongStill = 0;
    for (let t = 0; t <= 10_000; t += 10) {
      if (t >= phase && (t - phase) % 200 === 0) others = [{ x: 3 + 0.9 * t / 1000, z: 0.5, name: '시민B', agent: true }]; // 0.9m/s 로 걷는 시민 (0.2초마다 도착)
      if (t % 100 === 0) {
        w.clock = t / 1000;
        w.neighbours(0.1);
        if (t > 2000 && w.nearBodies.length && w.stillAgent(w.nearBodies[0])) wrongStill++;
      }
      if (3 + 0.9 * t / 1000 > 8) break; // 6m 밖이면 이웃이 아님
    }
    assert.equal(wrongStill, 0, `phase ${phase}`);
  }
});

test('걷기 이웃: 0.2초 묶음이면 이웃 자리가 최대 0.1초 더 오래된 값 — 걷는 속도면 0.14m · 뛰는 속도면 0.45m 차이', () => {
  // 이웃 목록은 0.2초마다 새로 만든다. 그 순간 가진 위치가 실제보다 늦은 시간 = 마지막 도착 뒤 지난 시간
  const worstAgeMs = (feedEveryMs) => {
    let worst = 0;
    for (let phase = 0; phase < feedEveryMs; phase += 10) {
      for (let t = 1000; t < 3000; t += 200) { // 이웃 확인 시각
        const lastArrival = Math.floor((t - phase) / feedEveryMs) * feedEveryMs + phase;
        worst = Math.max(worst, t - lastArrival);
      }
    }
    return worst;
  };
  const old = worstAgeMs(100), batched = worstAgeMs(200);
  assert.equal(old, 90);
  assert.equal(batched, 190);
  assert.ok(+(1.4 * (batched - old) / 1000).toFixed(2) <= 0.14);
  assert.ok(+(4.5 * (batched - old) / 1000).toFixed(2) <= 0.45);
});

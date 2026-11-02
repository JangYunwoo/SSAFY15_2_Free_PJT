import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RULES, rhythmStep, extraLayout, itemLayout, L, HW } from '../src/game/minigames/duckboatPedal.js';
import { createRace, stepRace, tap, useItem, cannonTarget, STEP } from '../src/game/minigames/duckboatRace.js';
import { itemCode } from '../src/game/minigames/duckboatCourse.js';

const R = RULES.rhythm;
const fresh = () => ({ foot: 0, last: -1, gap: 0, combo: 0 });
// 발 순서 · 간격으로 밟아 보고 부스트가 몇 번 터졌는지
function run(feet, gaps) {
  let s = fresh(), t = 0, boosts = 0;
  feet.forEach((f, k) => { t += gaps[k % gaps.length]; const r = rhythmStep(s, f, t); s = r.state; if (r.boost) boosts++; });
  return { s, boosts };
}
const alt = (n) => Array.from({ length: n }, (_, k) => 1 + (k % 2));

test('리듬: 왼발 · 오른발을 고른 박자로 번갈아 combo 번 → 부스트 한 번, 콤보는 0부터 다시', () => {
  const { s, boosts } = run(alt(R.combo), [0.25]);
  assert.equal(boosts, 1);
  assert.equal(s.combo, 0);
  assert.equal(run(alt(R.combo * 3), [0.25]).boosts, 3);
});

test('리듬: 한 키(foot 0) · 같은 발 연속 · 너무 느리거나 빠른 박자 · 흔들리는 박자는 부스트 없음', () => {
  assert.equal(run(Array(40).fill(0), [0.2]).boosts, 0);
  assert.equal(run(Array(40).fill(1), [0.2]).boosts, 0);
  assert.equal(run(alt(40), [R.maxGap + 0.1]).boosts, 0);
  assert.equal(run(alt(40), [R.minGap / 2]).boosts, 0);
  assert.equal(run(alt(40), [0.15, 0.4]).boosts, 0); // 짧게 · 길게 번갈아 = 박자가 안 맞음
  // 중간에 한 번 같은 발이면 콤보가 1부터
  const feet = [...alt(R.combo - 2), 1, 1];
  assert.equal(run(feet, [0.25]).s.combo, 1);
});

test('리듬: 박자가 조금(허용 범위 안) 흔들리는 건 봐줌', () => {
  assert.equal(run(alt(R.combo), [0.25, 0.25 * (1 + R.tolerance * 0.6)]).boosts, 1);
});

test('소용돌이 · 아이템 상자: 같은 시드면 같은 자리, 물길 안 · 코스 안, 기존 부표 배치 뒤에 붙음 · 줄마다 가짜 상자는 많아야 하나', () => {
  const a = extraLayout(77), b = extraLayout(77);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, extraLayout(78));
  assert.equal(a.length, RULES.whirl.count + RULES.box.rows * RULES.box.perRow);
  for (let s = 0; s < 30; s++) {
    const boxes = extraLayout(s).filter((it) => it.kind === 'box' || it.kind === 'fake');
    for (let k = 0; k < RULES.box.rows; k++) assert.ok(boxes.slice(k * RULES.box.perRow, (k + 1) * RULES.box.perRow).filter((it) => it.kind === 'fake').length <= 1);
  }
  for (const it of a) assert.ok(Math.abs(it.x) <= HW - 1 && it.z < 0 && it.z > -L, JSON.stringify(it));
  const all = itemLayout(77);
  assert.deepEqual(all.slice(-a.length), a);
});

function raceWith(items) {
  const r = createRace({ seed: 1, boats: 2, humans: 2 });
  r.items = items;
  r.boats[0].x = 0; r.boats[1].x = 4;
  return r;
}

test('소용돌이: 들어가면 가운데로 끌리고 느려짐 · 들어갈 때 이벤트 한 번', () => {
  const r = raceWith([{ kind: 'whirl', look: 'whirl', x: 0.8, z: -3, r: RULES.whirl.radius, rot: 0 }]);
  const free = raceWith([]);
  for (const race of [r, free]) { race.boats[0].v = 6; race.boats[1].v = 6; }
  let whirls = 0;
  for (let k = 0; k < 150; k++) {
    stepRace(r, STEP); stepRace(free, STEP);
    whirls += r.events.filter((e) => e.type === 'whirl' && e.i === 0).length; r.events.length = 0;
  }
  assert.equal(whirls, 1);
  assert.ok(r.boats[0].z > free.boats[0].z + 0.3, `소용돌이 ${r.boats[0].z} vs ${free.boats[0].z}`);
  assert.ok(r.boats[0].x > 0.05, '가운데(+x)로 끌림');
});

test('물대포: 앞 배를 맞히면 느려지고 옆으로 밀림 · 다 쓰면 다시 못 쏨', () => {
  const r = raceWith([]);
  r.boats[0].item = itemCode('cannon');
  const me = r.boats[0], foe = r.boats[1];
  foe.x = me.x + 0.5; foe.z = me.z - 5; foe.v = 6;
  assert.equal(cannonTarget(r, me), foe);
  assert.equal(useItem(r, 0), true);
  assert.ok(Math.abs(foe.v - 6 * RULES.cannon.speedMul) < 1e-9 && foe.bump > 0 && foe.x > me.x + 0.5);
  assert.deepEqual(r.events.at(-1), { type: 'splash', i: 0, target: 1 });
  assert.equal(useItem(r, 0), false);
});

test('물대포: 범위 밖 · 뒤에 있는 배는 못 맞힘 (헛방)', () => {
  const r = raceWith([]);
  const me = r.boats[0], foe = r.boats[1];
  me.item = itemCode('cannon'); foe.x = me.x; foe.z = me.z + 3; // 뒤
  assert.equal(cannonTarget(r, me), null);
  foe.z = me.z - RULES.cannon.range - 1; // 너무 멂
  assert.equal(useItem(r, 0), true);
  assert.equal(r.events.at(-1).target, -1);
  assert.equal(foe.v, 0);
});

test('봇도 물대포를 주워서 앞 배에 쏨 · 리듬 부스트는 사람 페달만', () => {
  const r = createRace({ seed: 5, boats: 6, humans: 1 });
  let botShots = 0, rhythm = 0;
  for (let k = 1; k <= 60 * 60; k++) {
    if (k % 12 === 0) tap(r, 0, 1 + ((k / 12) % 2));
    stepRace(r, STEP);
    for (const e of r.events) { if (e.type === 'splash' && e.i !== 0) botShots++; if (e.type === 'rhythm') { assert.equal(e.i, 0); rhythm++; } }
    r.events.length = 0;
  }
  assert.ok(rhythm >= 3, `리듬 부스트 ${rhythm}`);
  assert.ok(botShots >= 1, `봇 물대포 ${botShots}`);
});

test('기록: 처음 · 더 빠르면 신기록으로 저장, 느리면 그대로 · 척 수마다 따로 · 저장소가 없거나 깨져도 괜찮음', async () => {
  const { recordBest, loadBest, rankCall } = await import('../src/game/minigames/duckboatRecords.js');
  const mem = new Map(), storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  assert.deepEqual(recordBest(6, 40.5, storage), { best: 40.5, prev: null, isNew: true });
  assert.deepEqual(recordBest(6, 42, storage), { best: 40.5, prev: 40.5, isNew: false });
  assert.equal(recordBest(6, 39.25, storage).isNew, true);
  assert.equal(loadBest(6, storage), 39.25);
  assert.equal(loadBest(3, storage), null);
  const broken = { getItem: () => '{oops', setItem: () => { throw new Error('quota'); } };
  assert.equal(recordBest(6, 30, broken).isNew, true);
  assert.equal(recordBest(6, 30, null).best, 30);
  assert.equal(rankCall(3, 2, false), '추월! 2위');
  assert.equal(rankCall(3, 2, true), '역전! 2위');
  assert.equal(rankCall(2, 1, true), '대역전! 선두로!');
  assert.equal(rankCall(2, 3, false), null);
  assert.equal(rankCall(0, 3, false), null);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RULES, L, HW } from '../src/game/minigames/duckboatPedal.js';
import { centerX, curvature, courseLayout, currentAt, shipX, itemX, rollItem, itemCode, ITEM_NAMES } from '../src/game/minigames/duckboatCourse.js';
import { createRace, stepRace, tap, steer, useItem, pigeonTarget, STEP } from '../src/game/minigames/duckboatRace.js';

// 부표 · 상자 없는 빈 물길 (물살 · 유람선도 끔) — 효과 하나만 보려고
function bare({ boats = 2, humans = 2, seed = 1 } = {}) {
  const r = createRace({ seed, boats, humans });
  r.items = []; r.currents = []; r.ships = [];
  r.boats.forEach((b, k) => { b.x = -4 + k * 3; });
  return r;
}
const steps = (r, n, each) => { for (let k = 0; k < n; k++) { each?.(k); stepRace(r, STEP); } };
const types = (r) => r.events.map((e) => e.type);

test('굽은 물길: 출발 · 결승은 곧고 가운데에선 좌우로 크게 굽음', () => {
  assert.equal(centerX(0), 0); assert.equal(centerX(-L), 0); assert.equal(centerX(5), 0);
  let max = 0, flips = 0, prev = 0;
  for (let s = 1; s < L; s++) {
    const x = centerX(-s); max = Math.max(max, Math.abs(x));
    if (Math.sign(x) !== Math.sign(prev) && Math.abs(x) > 1) { flips++; prev = x; } else if (Math.abs(x) > 1) prev = x;
  }
  assert.ok(max > 6, `굽은 정도 ${max}`);
  assert.ok(flips >= 2, `좌우로 굽이 ${flips}`);
  assert.ok(Math.abs(centerX(-1) - centerX(0)) < 0.05 && Math.abs(centerX(-L + 1)) < 0.05, '출발 · 결승 근처는 곧게');
});

test('굽은 곳에서는 바깥으로 밀림 → 방향키로 안쪽을 잡으면 덜 밀림', () => {
  // 가장 많이 굽은 곳 앞에서 출발
  let at = 0, best = 0;
  for (let s = 20; s < L - 20; s++) if (Math.abs(curvature(-s)) > best) { best = Math.abs(curvature(-s)); at = -s; }
  const outward = -Math.sign(curvature(at));
  const run = (hold) => {
    const r = bare({ boats: 1, humans: 1 }); const b = r.boats[0];
    b.x = 0; b.z = at + 6;
    steps(r, 60, (k) => { if (k % 8 === 0) tap(r, 0); b.v = 8; if (hold) steer(r, 0, b.x * outward > 0.3 ? -outward : 0); });
    return b.x * outward;
  };
  const free = run(false), held = run(true);
  assert.ok(free > 1, `안 잡으면 바깥으로 ${free}`);
  assert.ok(held < free - 0.5, `잡으면 덜 밀림 ${held} vs ${free}`);
});

test('물살: 거슬러 오르는 구간은 뒤로 밀고(잔잔한 쪽이 덜), 순풍 구간은 앞으로 밀어 줌 · 같은 시드면 같은 쪽', () => {
  const { currents } = courseLayout(42);
  assert.deepEqual(courseLayout(42), { currents, ships: courseLayout(42).ships });
  const up = currents.find((c) => c.push > 0), down = currents.find((c) => c.push < 0);
  const mid = (c) => (c.z0 + c.z1) / 2;
  const calm = currentAt(currents, up.side * HW, mid(up)), strong = currentAt(currents, -up.side * HW, mid(up));
  assert.ok(calm > 0 && strong > calm * 2, `잔잔 ${calm} · 센 쪽 ${strong}`);
  assert.ok(currentAt(currents, 0, mid(down)) < 0);
  assert.equal(currentAt(currents, 0, 0), 0);
  // 같은 힘으로 저으면: 물살 없는 곳보다 느리게, 잔잔한 쪽이 센 쪽보다 빨리 빠져나감 (연어처럼!)
  const climb = (x, zone) => {
    const r = createRace({ seed: 42, boats: 1, humans: 1 }); r.items = []; r.ships = [];
    const b = r.boats[0]; b.z = zone ? up.z0 : -10; b.x = x; const z0 = b.z;
    steps(r, 120, () => { b.v = 6; });
    return z0 - b.z;
  };
  const flat = climb(0, false), calmGo = climb(up.side * (HW - 1), true), strongGo = climb(-up.side * (HW - 1), true);
  assert.ok(calmGo < flat && strongGo < calmGo, `평지 ${flat} · 잔잔 ${calmGo} · 센 쪽 ${strongGo}`);
  assert.ok(strongGo > 0, '센 쪽도 열심히 저으면 올라감');
  const r = createRace({ seed: 42, boats: 1, humans: 1 }); r.items = []; r.ships = [];
  r.boats[0].z = up.z0 + 0.05; r.boats[0].v = 6; stepRace(r, STEP);
  assert.deepEqual(r.events.find((e) => e.type === 'current'), { type: 'current', i: 0, up: true });
});

test('통나무는 좌우로 둥실둥실 (물길 안), 부표는 제자리', () => {
  const log = { kind: 'buoy', look: 'log', x: 0, z: -50, r: 0.8, rot: 0 }, buoy = { ...log, look: 'buoy' };
  const xs = [0, 1, 2, 3, 4, 5].map((t) => itemX(log, t));
  assert.ok(Math.max(...xs) - Math.min(...xs) > 1, xs.join());
  assert.equal(itemX(buoy, 3), 0);
  assert.ok(Math.abs(itemX({ ...log, x: HW }, 1)) <= HW - RULES.items.xMargin + 1e-9);
});

test('유람선: 물길을 가로질러 지나가고, 부딪히면 쿵 · 지나간 물결은 옆으로 밂', () => {
  const ship = { z: -100, phase: 0, dir: 1 };
  assert.ok(shipX(ship, 0) < -HW && shipX(ship, 6) > shipX(ship, 0));
  // 배 한가운데로
  const r = bare({ boats: 1, humans: 1 }); r.ships = [{ z: -30, phase: 0, dir: 1 }];
  const b = r.boats[0];
  const tHit = (0 + (HW + RULES.cruise.halfLength + RULES.cruise.wakeLength)) / RULES.cruise.speed; // shipX = 0 인 시각
  r.t = tHit - STEP; b.x = 0; b.z = -30; b.v = 6;
  stepRace(r, STEP);
  assert.ok(types(r).includes('ship') && b.v < 6 * RULES.cruise.speedMul + 0.1);
  // 물결: 배 뒤쪽(지나온 쪽)에 있으면 배가 가는 쪽으로 밀림
  const w = bare({ boats: 1, humans: 1 }); w.ships = [{ z: -30, phase: 0, dir: 1 }];
  const c = w.boats[0]; w.t = tHit - STEP; c.z = -30; c.x = -RULES.cruise.halfLength - 3; const x0 = c.x;
  stepRace(w, STEP);
  assert.ok(types(w).includes('wake') && c.x > x0);
});

test('아이템 상자: 지나가면 아이템 하나 (들고 있으면 안 바뀜) · 앞선 배는 비둘기 안 나옴, 뒤처진 배는 로켓이 잘 나옴', () => {
  const r = bare({ boats: 2, humans: 2 });
  r.items = [{ kind: 'box', look: 'box', x: -4, z: 1, r: RULES.box.radius, rot: 0 }];
  r.boats[0].v = 3;
  steps(r, 30);
  const b = r.boats[0];
  assert.ok(b.item > 0 || b.curse > 0, '아이템을 받거나 저주');
  if (b.item) { const held = b.item; assert.ok(r.events.some((e) => e.type === 'pickup' && e.item === held)); }
  const count = (ahead) => { const n = new Array(ITEM_NAMES.length + 1).fill(0); for (let k = 0; k < 1000; k++) n[rollItem(k / 1000, ahead, 6)]++; return n; };
  const front = count(0), back = count(5);
  assert.equal(front[itemCode('pigeon')], 0);
  assert.ok(back[itemCode('rocket')] > front[itemCode('rocket')] * 2);
  assert.equal(back[itemCode('curse')], 0, '꼴찌는 저주 안 받음');
});

test('가짜 상자: 꽥! 부딪힌 것처럼 느려짐', () => {
  const r = bare({ boats: 1, humans: 1 });
  r.items = [{ kind: 'fake', look: 'fake', x: -4, z: 1, r: RULES.box.radius, rot: 0 }];
  r.boats[0].v = 5;
  steps(r, 20);
  assert.ok(types(r).includes('fake') && r.boats[0].item === 0);
});

test('잠수: 부표 · 물대포 · 다른 배 · 물살을 다 피함', () => {
  const r = bare({ boats: 2, humans: 2 });
  const me = r.boats[0], foe = r.boats[1];
  me.item = itemCode('dive'); assert.equal(useItem(r, 0), true);
  assert.ok(me.dive > 0 && types(r).includes('dive'));
  r.items = [{ kind: 'buoy', look: 'buoy', x: me.x, z: me.z - 0.5, r: 0.8, rot: 0 }];
  steps(r, 10, () => { me.v = 6; });
  assert.ok(!types(r).includes('bump'), '부표 밑으로');
  foe.item = itemCode('cannon'); foe.x = me.x; foe.z = me.z + 4;
  useItem(r, 1);
  assert.deepEqual(r.events.at(-1), { type: 'splash', i: 1, target: -1 });
  // 잠수가 끝나면 다시 부딪힘
  steps(r, 200, () => { me.v = 0; });
  assert.ok(me.dive <= 0);
});

test('로켓 오리발: 한동안 부스트', () => {
  const r = bare({ boats: 1, humans: 1 }); const b = r.boats[0];
  b.item = itemCode('rocket'); useItem(r, 0);
  assert.ok(b.boost >= RULES.rocket.seconds - 1e-9 && types(r).includes('rocket'));
  steps(r, 60);
  assert.ok(b.v > 5, `로켓 속도 ${b.v}`);
});

test('바나나 껍질: 뒤에 떨굼 → 밟은 배는 미끄러져 느려지고 껍질은 사라짐 · 대왕 오리는 그냥 지나감', () => {
  const r = bare({ boats: 2, humans: 2 });
  const me = r.boats[0], foe = r.boats[1];
  me.item = itemCode('banana'); useItem(r, 0);
  assert.equal(r.drops.length, 1);
  assert.ok(r.drops[0].z > me.z, '뒤쪽(+z)에');
  foe.x = r.drops[0].x; foe.z = r.drops[0].z + 0.5; foe.v = 6; me.z = -50;
  stepRace(r, STEP);
  assert.ok(types(r).includes('slip') && foe.spin > 0 && foe.v < 6 * RULES.banana.speedMul + 0.2);
  assert.equal(r.drops.length, 0);
  // 미끄러지는 동안은 방향키가 안 먹힘
  const x0 = foe.x; steer(r, 1, 1); stepRace(r, STEP);
  assert.ok(Math.abs(foe.x - x0) < 0.05);
  const g = bare({ boats: 2, humans: 2 });
  g.drops.push({ x: g.boats[1].x, z: g.boats[1].z - 0.3, t: 0, by: 0 }); g.boats[1].giant = 2;
  stepRace(g, STEP);
  assert.equal(g.drops.length, 1);
  // 오래되면 가라앉음
  g.t = RULES.banana.life + 1; stepRace(g, STEP);
  assert.equal(g.drops.length, 0);
});

test('빵가루: 맨 앞 배에 비둘기 떼 (내가 1등이면 바로 뒤 배) → 한동안 느려짐', () => {
  const r = bare({ boats: 3, humans: 3 });
  const [a, b, c] = r.boats;
  a.z = -10; b.z = -30; c.z = -20;
  assert.equal(pigeonTarget(r, a), b);
  assert.equal(pigeonTarget(r, b), c, '내가 1등이면 바로 뒤');
  a.item = itemCode('pigeon'); useItem(r, 0);
  assert.ok(b.peck > 0 && r.events.at(-1).target === 1);
  const ref = bare({ boats: 3, humans: 3 });
  ref.boats[1].z = -30;
  for (const race of [r, ref]) steps(race, 60, () => { race.boats[1].v = Math.max(race.boats[1].v, 0); tap(race, 1); });
  assert.ok(r.boats[1].v < ref.boats[1].v, `비둘기 ${r.boats[1].v} vs ${ref.boats[1].v}`);
});

test('대왕 고무오리: 부표에 안 막히고, 옆 배를 튕겨 냄', () => {
  const r = bare({ boats: 2, humans: 2 });
  const me = r.boats[0], foe = r.boats[1];
  me.item = itemCode('giant'); useItem(r, 0);
  assert.ok(me.giant > 0);
  foe.x = me.x + 1.5; foe.z = me.z; foe.v = 6;
  r.items = [{ kind: 'buoy', look: 'buoy', x: me.x, z: me.z - 0.3, r: 0.8, rot: 0 }];
  stepRace(r, STEP);
  assert.ok(!r.events.some((e) => e.type === 'bump' && e.i === 0));
  assert.ok(r.events.some((e) => e.type === 'squash' && e.i === 0 && e.target === 1));
  assert.ok(foe.x - me.x >= 1.35 + RULES.giant.reach - 1e-6 || foe.x >= HW - RULES.course.boatMargin - 1e-9);
});

test('저주 (꽝): 몇 초 동안 방향이 반대로', () => {
  const r = bare({ boats: 1, humans: 1 }); const b = r.boats[0];
  b.curse = RULES.curse.seconds; b.x = 0;
  steer(r, 0, 1); steps(r, 10);
  assert.ok(b.x < 0, `오른쪽 눌렀는데 왼쪽으로 ${b.x}`);
  steps(r, 60 * RULES.curse.seconds);
  const x1 = b.x; steps(r, 10);
  assert.ok(b.x > x1, '저주가 풀리면 원래대로');
});

test('모두 완주: 천천히(1초 1.2번)라도 계속 밟으면 시간 안에 골인 (구조대) · 손 놓은 사람은 안 끌어 줌', () => {
  for (let s = 0; s < 12; s++) {
    const r = createRace({ seed: 900 + s, boats: 6, humans: 2 });
    let tows = 0;
    for (let k = 1; k <= 60 * RULES.duration; k++) {
      if (k % 50 === 0) tap(r, 0); // 0번: 느리게 계속
      if (k < 60 * 5 && k % 15 === 0) tap(r, 1); // 1번: 5초만 밟고 손 놓음
      stepRace(r, STEP);
      tows += r.events.filter((e) => e.type === 'tow' && e.i === 0).length; r.events.length = 0;
    }
    const slow = r.boats[0];
    assert.ok(slow.done && slow.finishT <= RULES.duration - RULES.tow.margin + 1, `seed ${900 + s}: 느린 사람 ${slow.done} ${slow.finishT}`);
    assert.ok(r.boats.slice(2).every((b) => b.done), `seed ${900 + s}: 봇 모두 골인`);
    assert.equal(r.boats[1].done, false, '손 놓은 사람은 구조대가 안 끌어 줌');
    assert.ok(tows <= 1);
  }
});

test('보통으로 밟는 사람(1초 3번 · 방향 안 잡음)은 구조대 없이 스스로 골인', () => {
  for (let s = 0; s < 10; s++) {
    const r = createRace({ seed: 300 + s, humans: 1 });
    for (let k = 1; k <= 60 * RULES.duration && !r.boats[0].done; k++) { if (k % 20 === 0) tap(r, 0); stepRace(r, STEP); }
    assert.ok(r.boats[0].done && !r.boats[0].tow && r.boats[0].finishT < RULES.duration * RULES.tow.from, `seed ${300 + s}: ${r.boats[0].finishT}`);
  }
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ArcadeItems, ARCADE, boxLayout, boxesPerRow, ITEM_ROWS, lapProfile, rowDistances } from '../src/racing/race/ArcadeItems.ts';

// 레이싱 리그 7단계: 실버 아케이드 아이템 규칙 (순수)
const ring = Array.from({ length: 200 }, (_, i) => ({ x: Math.cos((i / 200) * Math.PI * 2) * 100, y: 0, z: Math.sin((i / 200) * Math.PI * 2) * 100 }));

/** 경기장 모양: 직선 len m 두 개 + 반경 r m 반원 두 개 (2.5m 간격, 시계 반대). */
function stadium(len, r) {
  const pts = [];
  const line = (x0, z0, dx) => { for (let s = 0; s < len; s += 2.5) pts.push({ x: x0 + dx * s, z: z0 }); };
  const arc = (cx, a0) => { const n = Math.round((Math.PI * r) / 2.5); for (let k = 0; k < n; k++) { const a = a0 + (Math.PI * k) / n; pts.push({ x: cx + Math.cos(a) * r, z: Math.sin(a) * r }); } };
  line(0, -r, 1); arc(len, -Math.PI / 2); line(len, r, -1); arc(0, Math.PI / 2);
  return pts;
}

test('boxes: rows by lap time (at least 3), each row 3~5 boxes across the road', () => {
  for (const half of [5, 7, 9]) {
    const boxes = boxLayout(stadium(150, 20), half, ITEM_ROWS.pace.kart);
    const per = boxesPerRow(half);
    assert.ok(per >= 3 && per <= 5, `${half}: ${per}`);
    assert.equal(boxes.length % per, 0);
    const rows = boxes.length / per;
    assert.ok(rows >= ITEM_ROWS.minRows && rows <= ITEM_ROWS.maxRows, `rows ${rows}`);
    // 한 줄 양 끝 상자 사이 = 도로 폭 - 길가 여유 이하, 이웃 상자 사이 ≤ 줍는 지름 (어느 라인이든 하나는 주움)
    for (let r = 0; r < rows; r++) {
      const row = boxes.slice(r * per, (r + 1) * per);
      assert.ok(Math.hypot(row[0].x - row[per - 1].x, row[0].z - row[per - 1].z) <= half * 2 - ITEM_ROWS.edgeMargin * 2 + 1e-6);
      for (let k = 1; k < per; k++) assert.ok(Math.hypot(row[k].x - row[k - 1].x, row[k].z - row[k - 1].z) <= ARCADE.boxRadius * 2);
    }
  }
  assert.equal(boxesPerRow(5), 3); // 카트 맵 (도로 폭 10m)
  assert.equal(boxesPerRow(8), 5);
});

test('rows sit at the start of straights after corners, not mid-corner', () => {
  const pts = stadium(150, 20);
  const p = lapProfile(pts, ITEM_ROWS.pace.gt3);
  for (const d of rowDistances(pts, ITEM_ROWS.pace.gt3)) {
    const i = p.s.findIndex((s, j) => j === pts.length - 1 || p.s[j + 1] > d);
    assert.ok(p.radius[i] > ITEM_ROWS.cornerRadius, `row at ${d.toFixed(0)}m is in a corner (r ${p.radius[i].toFixed(0)})`);
    // 바로 뒤(exitMax + 몇 m 안)에 코너가 있었다 = 직선 초입
    const back = pts.findIndex((_, j) => j === i);
    let sawCorner = false;
    for (let k = 1; k * 2.5 <= ITEM_ROWS.exitMax + 6; k++) if (p.radius[(back - k + pts.length) % pts.length] < ITEM_ROWS.cornerRadius) sawCorner = true;
    assert.ok(sawCorner, `row at ${d.toFixed(0)}m is not right after a corner`);
    assert.ok(d >= ITEM_ROWS.startClear);
  }
});

test('row gaps follow the class pace: faster car → same rows, shorter lap', () => {
  const pts = stadium(300, 25);
  const kart = lapProfile(pts, ITEM_ROWS.pace.kart).lap, f1 = lapProfile(pts, ITEM_ROWS.pace.f1).lap;
  assert.ok(f1 < kart * 0.8, `${f1} vs ${kart}`);
  // 원 (코너 기준보다 큰 반경 = 코너 없음): 시간으로 고르게 나눈 자리로 채움
  const rows = rowDistances(ring, ITEM_ROWS.pace.kart);
  assert.ok(rows.length >= ITEM_ROWS.minRows && rows.length <= ITEM_ROWS.maxRows, String(rows.length));
});

test('boxes: picked up only once until it respawns', () => {
  const boxes = boxLayout(ring, 6);
  const items = new ArcadeItems(boxes, 2, 7);
  const b = boxes[4];
  const cars = [{ x: b.x, z: b.z, ai: false, place: 2 }, { x: 0, z: 0, ai: true, place: 1 }];
  const ev = items.update(0.016, cars);
  assert.equal(ev.filter((e) => e.t === 'pickup').length, 1);
  assert.ok(items.cars[0].item);
  assert.equal(items.update(0.016, cars).length, 0, 'box is gone and the slot is full');
  items.update(ARCADE.respawn, [{ x: 0, z: 0, ai: false, place: 2 }, cars[1]]);
  assert.equal(b.cooldown, 0);
});

test('same seed → same items', () => {
  const run = () => {
    const boxes = boxLayout(ring, 6), items = new ArcadeItems(boxes, 1, 42), got = [];
    for (const b of boxes) { items.cars[0].item = null; items.update(0.016, [{ x: b.x, z: b.z, ai: false, place: 1 }]); got.push(items.cars[0].item); }
    return got;
  };
  assert.deepEqual(run(), run());
});

test('missile chases the car ahead: spins it, or a shield blocks it once', () => {
  const items = new ArcadeItems([], 2, 1);
  const cars = [{ x: 0, z: 0, ai: false, place: 2 }, { x: 30, z: 0, ai: false, place: 1 }];
  items.cars[0].item = 'missile';
  assert.equal(items.use(0, cars).item, 'missile');
  let hit = null;
  for (let i = 0; i < 120 && !hit; i++) hit = items.update(1 / 60, cars).find((e) => e.t === 'hit');
  assert.equal(hit.car, 1);
  assert.ok(items.cars[1].spin > 0);
  items.cars[1].spin = 0; items.cars[1].shield = ARCADE.shieldTime; items.cars[0].item = 'missile'; items.use(0, cars);
  let blocked = null;
  for (let i = 0; i < 120 && !blocked; i++) blocked = items.update(1 / 60, cars).find((e) => e.t === 'blocked');
  assert.ok(blocked); assert.equal(items.cars[1].spin, 0); assert.equal(items.cars[1].shield, 0);
});

test('AI uses its item after a short wait, but the leader keeps a missile', () => {
  const items = new ArcadeItems([], 2, 1);
  items.cars[0].item = 'booster'; items.cars[0].aiWait = 0.5;
  items.cars[1].item = 'missile'; items.cars[1].aiWait = 0;
  const cars = [{ x: 0, z: 0, ai: true, place: 2 }, { x: 5, z: 0, ai: true, place: 1 }];
  for (let i = 0; i < 60; i++) items.update(1 / 60, cars);
  assert.equal(items.cars[0].item, null); assert.ok(items.cars[0].boost > 0);
  assert.equal(items.cars[1].item, 'missile');
});

test('spike punctures tyres; empty Shift repair clears persistent slip state', () => {
  const items = new ArcadeItems([], 2, 4);
  const cars = [{ x: 0, z: 0, ai: false, place: 2 }, { x: 20, z: 0, ai: false, place: 1 }];
  items.cars[0].item = 'spike';
  assert.equal(items.use(0, cars).item, 'spike');
  cars[1].x = 0;
  const puncture = items.update(0.016, cars).find((e) => e.t === 'puncture');
  assert.equal(puncture.car, 1);
  assert.equal(items.cars[1].punctured, true);
  assert.deepEqual(items.useOrRepair(1, cars), { t: 'repair', car: 1 });
  assert.equal(items.cars[1].punctured, false);
});

test('mortar drops exactly ten shells ahead and a blast spins its victim', () => {
  const items = new ArcadeItems([], 2, 8);
  const cars = [{ x: 0, z: 0, ai: false, place: 2 }, { x: 30, z: 0, ai: false, place: 1 }];
  items.cars[0].item = 'mortar';
  assert.equal(items.use(0, cars).item, 'mortar');
  assert.equal(items.mortars.length, ARCADE.mortarCount);
  const first = items.mortars[0];
  cars[1].x = first.x; cars[1].z = first.z;
  let hit = null;
  for (let i = 0; i < 120 && !hit; i++) hit = items.update(1 / 60, cars).find((e) => e.t === 'hit' && e.weapon === 'mortar');
  assert.equal(hit.car, 1);
  assert.ok(items.cars[1].spin > 0);
});

test('AI with a puncture and no item repairs itself after a short wait', () => {
  const items = new ArcadeItems([], 2, 3);
  const cars = [{ x: 0, z: 0, ai: false, place: 1 }, { x: 20, z: 0, ai: true, place: 2 }];
  items.spikes.push({ id: 0, owner: 0, x: 20, z: 0, life: 5 });
  assert.ok(items.update(1 / 60, cars).some((e) => e.t === 'puncture' && e.car === 1));
  assert.ok(items.cars[1].punctured);
  let repaired = null;
  for (let i = 0; i < Math.ceil((ARCADE.aiRepairDelay + 0.5) * 60) && !repaired; i++) repaired = items.update(1 / 60, [cars[0], { ...cars[1], x: 60 }]).find((e) => e.t === 'repair');
  assert.equal(repaired?.car, 1);
  assert.equal(items.cars[1].punctured, false);
  // 사람은 스스로 고치지 않음 (Shift)
  items.spikes.push({ id: 1, owner: 1, x: 0, z: 0, life: 5 });
  items.update(1 / 60, cars);
  for (let i = 0; i < 300; i++) items.update(1 / 60, [cars[0], { ...cars[1], x: 60 }]);
  assert.ok(items.cars[0].punctured);
});

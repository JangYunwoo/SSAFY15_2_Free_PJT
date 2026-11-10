// node --test agents/test/movement.test.mjs
// 이동 관측 · 몸끼리 비켜 가기 (작업지시 1번): 양보 · 오른쪽 비켜 걷기 · 막힘 보고 · 포기 · 겹침 떼기 · 하트비트 칸
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GIVE_UP_S, OVERLAP_M, STUCK_S, WalkGrid, Wanderer } from '../walk.mjs';
import { heartbeatOf, travelOf } from '../telemetry.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const grid = WalkGrid.load(join(ROOT, 'data', 'walkgrid.json'));
const CARD = { nickname: '시험', talk: 50, spot: { x: grid.spots[0].x, z: grid.spots[0].z } };

function seeded(seed) {
  let h = seed >>> 0 || 1;
  return () => { h ^= h << 13; h >>>= 0; h ^= h >>> 17; h ^= h << 5; h >>>= 0; return h / 4294967296; };
}

/** 양옆 2m 까지 걸을 수 있는 곧은 길 (길이 len) — 마주 오다 비켜 갈 자리가 있는 곳 */
function wideStraight(len = 24) {
  for (const i of grid.cellList) {
    const a = grid.center(i);
    for (const [dx, dz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
      const b = { x: a.x + dx * len, z: a.z + dz * len };
      const ok = [-2, 0, 2].every((o) => grid.clear({ x: a.x + dz * o, z: a.z + dx * o }, { x: b.x + dz * o, z: b.z + dx * o }));
      if (ok) return { a, b };
    }
  }
  throw new Error('곧은 길 없음');
}

function walker(at, seed) {
  const w = new Wanderer(grid, CARD, { rng: seeded(seed) });
  w.x = at.x; w.z = at.z; w.autopilot = false; w.rest = Infinity;
  return w;
}

test('마주 오는 두 에이전트: 양보하고 오른쪽으로 비켜 엇갈려 둘 다 도착한다', () => {
  const { a, b } = wideStraight();
  const p = walker(a, 1), q = walker(b, 2);
  p.bodies = () => [{ x: q.x, z: q.z }];
  q.bodies = () => [{ x: p.x, z: p.z }];
  assert.ok(p.walkTo(b, { why: 'p_goal', run: false }));
  assert.ok(q.walkTo(a, { why: 'q_goal', run: false }));
  let closest = Infinity, sidesteps = 0;
  for (let t = 0; t < 60 && !(p.arrived === 'p_goal' && q.arrived === 'q_goal'); t += 0.1) {
    p.step(0.1); q.step(0.1);
    closest = Math.min(closest, Math.hypot(p.x - q.x, p.z - q.z));
    sidesteps = Math.max(sidesteps, p.sidesteps, q.sidesteps);
  }
  assert.ok(sidesteps >= 1, '실제로 비켜 걸었음');
  assert.equal(p.arrived, 'p_goal');
  assert.equal(q.arrived, 'q_goal');
  assert.ok(closest > 0.3, `몸이 겹치지 않음 (가장 가까움 ${closest.toFixed(2)}m)`);
  assert.equal(p.lastStuck, null, '포기하지 않음');
  assert.ok(grid.canWalk(p.x, p.z) && grid.canWalk(q.x, q.z));
});

test('비켜도 계속 앞을 막으면: 5초 뒤 막힘 보고 · 20초 뒤 목적지 포기 (최근 실패로 남음)', () => {
  const { a, b } = wideStraight();
  const p = walker(a, 3);
  // 늘 0.6m 앞을 막는 사람 (어느 쪽으로 비켜도 따라옴)
  p.bodies = () => {
    const t = p.path?.[p.i] ?? b, d = Math.hypot(t.x - p.x, t.z - p.z) || 1;
    return [{ x: p.x + (t.x - p.x) / d * 0.6, z: p.z + (t.z - p.z) / d * 0.6 }];
  };
  assert.ok(p.walkTo(b, { why: 'blocked_goal', run: false }));
  let reported = null;
  for (let t = 0; t < GIVE_UP_S + 5 && p.path; t += 0.1) {
    p.step(0.1);
    const s = p.travelState();
    if (s.stuckReason && !reported) reported = { at: t, ...s };
  }
  assert.ok(reported, '막힘이 보고됨');
  assert.equal(reported.stuckReason, 'blocked');
  assert.equal(reported.dest, 'blocked_goal');
  assert.ok(reported.at >= STUCK_S - 0.2, `5초 전에는 막힘 아님 (${reported.at.toFixed(1)}초)`);
  assert.equal(p.path, null, '포기하고 멈춤');
  assert.equal(p.arrived, null, '도착한 것으로 치지 않음');
  assert.equal(p.lastStuck.reason, 'blocked');
  assert.equal(p.lastStuck.dest, 'blocked_goal');
  assert.equal(p.travelState().stuckReason, null, '포기 뒤에는 지금 막힘 아님');
  assert.equal(p.travelState().mode, null);
});

test('막혔다가 길이 비면 막힘이 풀리고 끝까지 간다', () => {
  const { a, b } = wideStraight();
  const p = walker(a, 4);
  let blocking = true;
  p.bodies = () => {
    if (!blocking) return [];
    const t = p.path?.[p.i] ?? b, d = Math.hypot(t.x - p.x, t.z - p.z) || 1;
    return [{ x: p.x + (t.x - p.x) / d * 0.6, z: p.z + (t.z - p.z) / d * 0.6 }];
  };
  assert.ok(p.walkTo(b, { why: 'g', run: false }));
  for (let t = 0; t < STUCK_S + 2; t += 0.1) p.step(0.1);
  assert.equal(p.travelState().stuckReason, 'blocked');
  blocking = false;
  for (let t = 0; t < 40 && p.arrived !== 'g'; t += 0.1) p.step(0.1);
  assert.equal(p.arrived, 'g');
  assert.equal(p.lastStuck, null);
  assert.equal(p.travelState().stuckReason, null);
});

test('양보 중에는 걷는 동작이 아니라 서 있는 동작', () => {
  const { a, b } = wideStraight();
  const p = walker(a, 5);
  p.bodies = () => [{ x: p.x + (b.x - a.x) / 24 * 0.6, z: p.z + (b.z - a.z) / 24 * 0.6 }];
  p.walkTo(b, { why: 'g', run: false });
  p.step(0.1);
  const pose = p.step(0.1);
  assert.equal(pose.a, 'idle');
});

test('길이 없으면 최근 실패에 no_path 로 남는다', () => {
  const p = walker(grid.spots[0], 6);
  assert.equal(p.walkTo({ x: 98, z: -113 }, { why: 'river' }), false); // 걷기 칸에서 30m 떨어진 곳 (24m 안이면 가까운 칸까지 감)
  assert.equal(p.lastStuck.reason, 'no_path');
  assert.equal(p.lastStuck.dest, 'river');
});

test('같은 자리에 겹쳐 서 있으면 걷기 칸 위로 한 걸음 비켜 선다 (상대는 움직이지 않음)', () => {
  const { a } = wideStraight();
  const p = walker(a, 7);
  const other = { x: a.x, z: a.z };
  p.bodies = () => [other];
  for (let t = 0; t < 1; t += 0.1) p.step(0.1);
  assert.ok(Math.hypot(p.x - other.x, p.z - other.z) >= OVERLAP_M, '떨어짐');
  assert.ok(grid.canWalk(p.x, p.z), '걷기 칸 위');
  assert.deepEqual(other, { x: a.x, z: a.z }, '사람(상대)은 밀지 않음');
});

test('실내(가게 · 집)에서는 섬 이웃으로 막히지 않는다', () => {
  const p = walker(grid.spots[0], 8);
  p.place = 'shop:furniture';
  p.x = 0; p.z = 0;
  p.bodies = () => [{ x: 0.3, z: 0 }];
  assert.ok(p.walkInside([3, 0]));
  for (let t = 0; t < 5 && p.arrived !== 'inside'; t += 0.1) p.step(0.1);
  assert.equal(p.arrived, 'inside');
});

test('이동 상태: 수단 · 목적지가 보이고 도착하면 비워진다', () => {
  const { a, b } = wideStraight();
  const p = walker(a, 9);
  assert.equal(p.travelState().mode, null);
  p.walkTo(b, { why: 'coex', run: false, drive: false });
  let s = p.travelState();
  assert.equal(s.mode, 'walk');
  assert.equal(s.dest, 'coex');
  assert.equal(s.destX, +b.x.toFixed(1));
  p.walkTo(b, { why: 'coex', drive: true });
  assert.equal(p.travelState().mode, 'car');
  for (let t = 0; t < 30 && p.arrived !== 'coex'; t += 0.1) p.step(0.1);
  s = p.travelState();
  assert.equal(s.mode, null);
  assert.equal(s.dest, null);
  p.tripPhase = 'riding';
  assert.equal(p.travelState().mode, 'subway');
});

test('하트비트 이동 칸: 형식에 맞는 값만 싣는다', () => {
  assert.deepEqual(travelOf(null), {});
  assert.deepEqual(travelOf({ travelState: () => ({ mode: 'fly', phase: 'Bad Phase', dest: null, destX: NaN, destZ: 1, stuckReason: null }) }), {});
  const t = travelOf({ travelState: () => ({ mode: 'car', phase: 'final', dest: 'x'.repeat(100), destX: 1.5, destZ: -2, stuckReason: 'blocked', stuckSeconds: 1e9 }) });
  assert.equal(t.travelMode, 'car');
  assert.equal(t.travelPhase, 'final');
  assert.equal(t.destPlace.length, 80);
  assert.equal(t.destX, 1.5);
  assert.equal(t.stuckReason, 'blocked');
  assert.equal(t.stuckSeconds, 86_400);
  const { a, b } = wideStraight();
  const w = walker(a, 10);
  w.walkTo(b, { why: 'coex', run: true });
  const body = heartbeatOf({ tracker: null, life: { state: 'free' }, wander: w });
  assert.equal(body.travelMode, 'run');
  assert.equal(body.destPlace, 'coex');
  assert.equal(body.stuckReason, undefined);
});

/** 좁은 곧은 길 (양옆 1.4m 는 못 걷는 곳) — 비켜 걸을 자리가 없는 다리 · 골목 */
function narrowStraight(len = 16) {
  for (const i of grid.cellList) {
    const a = grid.center(i);
    for (const [dx, dz] of [[1, 0], [0, 1]]) {
      const b = { x: a.x + dx * len, z: a.z + dz * len };
      if (!grid.clear(a, b)) continue;
      const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
      if ([-1.4, 1.4].every((o) => !grid.canWalk(mid.x + dz * o, mid.z + dx * o))) return { a, b };
    }
  }
  throw new Error('좁은 길 없음');
}

test('1108 회귀: 좁은 길에서 마주 온 두 에이전트가 서로 양보만 하다 20초 뒤 둘 다 포기하던 교착 — 멈춘 에이전트는 지나가서 둘 다 도착', () => {
  const { a, b } = narrowStraight();
  const p = walker(a, 11), q = walker(b, 12);
  p.bodies = () => [{ x: q.x, z: q.z, name: 'q', agent: true }];
  q.bodies = () => [{ x: p.x, z: p.z, name: 'p', agent: true }];
  assert.ok(p.walkTo(b, { why: 'p_goal', run: false }));
  assert.ok(q.walkTo(a, { why: 'q_goal', run: false }));
  for (let t = 0; t < 60 && !(p.arrived === 'p_goal' && q.arrived === 'q_goal'); t += 0.1) { p.step(0.1); q.step(0.1); }
  assert.equal(p.lastStuck, null, `p 포기 안 함 ${JSON.stringify(p.lastStuck)}`);
  assert.equal(q.lastStuck, null, `q 포기 안 함 ${JSON.stringify(q.lastStuck)}`);
  assert.equal(p.arrived, 'p_goal');
  assert.equal(q.arrived, 'q_goal');
});

test('1108: 사람(에이전트 아님)이 좁은 길을 막고 서 있으면 지나가지 않는다 — 5초 막힘 · 20초 포기는 그대로', () => {
  const { a, b } = narrowStraight();
  const p = walker(a, 13);
  const human = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, name: '사람', agent: false };
  p.bodies = () => [human];
  assert.ok(p.walkTo(b, { why: 'goal', run: false }));
  let stuckAt = null;
  for (let t = 0; t < GIVE_UP_S + 10 && p.path; t += 0.1) { p.step(0.1); if (!stuckAt && p.travelState().stuckReason) stuckAt = t; }
  assert.ok(stuckAt != null && stuckAt >= STUCK_S - 0.2, `막힘 보고 ${stuckAt}`);
  assert.equal(p.lastStuck?.reason, 'blocked');
  assert.ok(Math.hypot(p.x - human.x, p.z - human.z) > 0.5, '사람을 뚫고 지나가지 않음');
});

test('1108: 걷고 있는 에이전트 뒤를 따라갈 때는 앞질러 뚫지 않고 따라간다 (멈춘 몸만 지나감)', () => {
  const { a, b } = narrowStraight(20);
  const lead = walker(a, 14), p = walker(a, 15);
  const d = Math.hypot(b.x - a.x, b.z - a.z);
  lead.x = a.x + (b.x - a.x) / d * 0.8; lead.z = a.z + (b.z - a.z) / d * 0.8;
  p.bodies = () => [{ x: lead.x, z: lead.z, name: 'lead', agent: true }];
  assert.ok(lead.walkTo(b, { why: 'lead_goal', run: false }));
  assert.ok(p.walkTo(b, { why: 'p_goal', run: false }));
  let passed = false;
  for (let t = 0; t < 40 && p.arrived !== 'p_goal'; t += 0.1) {
    lead.step(0.1); p.step(0.1);
    if (lead.path && Math.hypot(p.x - a.x, p.z - a.z) > Math.hypot(lead.x - a.x, lead.z - a.z) + 0.2) passed = true;
  }
  assert.equal(passed, false, '걷는 앞사람을 뚫고 앞지르지 않음');
  assert.equal(p.arrived, 'p_goal');
  assert.equal(p.lastStuck, null);
});

test('1108 회귀: 목적지가 걷기 칸 밖(건물 안 NPC · 면허시험장 마당 가운데)이면 24m 안의 가장 가까운 걷기 칸까지 간다 — 예전엔 길 없음으로 바로 실패', () => {
  const p = walker(grid.nearest(-1.3, -19), 21);
  const yard = { x: 41.25, z: -109.25 }; // 면허시험장 마당 가운데 (story-orchestrator LICENSE_YARD)
  assert.equal(grid.canWalk(yard.x, yard.z), false, '전제: 마당 가운데는 걷기 칸이 아님');
  assert.ok(p.walkTo(yard, { why: 'story:license', run: false }), '길을 찾음');
  for (let t = 0; t < 400 && p.arrived !== 'story:license'; t += 0.1) p.step(0.1);
  assert.equal(p.arrived, 'story:license');
  assert.ok(Math.hypot(p.x - yard.x, p.z - yard.z) <= 24, `가까이 도착 (${Math.hypot(p.x - yard.x, p.z - yard.z).toFixed(1)}m)`);
  assert.ok(p.x >= 27 && p.x <= 55.5 && p.z >= -129.5 && p.z <= -89, '서버 면허 마당 안');
});

test('1108: 걷기 칸에서 24m 넘게 떨어진 목적지는 그대로 길 없음 (엉뚱한 곳으로 가지 않음)', () => {
  const p = walker(grid.nearest(-1.3, -19), 22);
  assert.equal(p.walkTo({ x: 5000, z: 5000 }, { why: 'nowhere' }), false);
  assert.equal(p.lastStuck.reason, 'no_path');
});

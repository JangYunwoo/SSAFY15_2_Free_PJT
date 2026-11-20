import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { fixedFishSpotFor, DEMO_FIXED_FISHERS } from '../demo-fixed-fisher.mjs';
import { releasedHold, RELEASED_HOLD_S, COMPANION_WAIT_S } from '../interaction.mjs';
import { fishingSkill } from '../skills/fishing.mjs';
import { WalkGrid, Wanderer } from '../walk.mjs';

const grid = WalkGrid.load(fileURLToPath(new URL('../data/walkgrid.json', import.meta.url)));

test('시연 고정 낚시: 나현만 한강 그 자리 (다른 주민 · 비슷한 이름은 없음)', () => {
  assert.deepEqual(fixedFishSpotFor({ nickname: '나현' }), { x: -15.5, z: 88.5, dx: 0, dz: -1, water: 'han' });
  assert.deepEqual(fixedFishSpotFor({ nickname: ' 나현 ' }), DEMO_FIXED_FISHERS.나현);
  assert.equal(fixedFishSpotFor({ nickname: '고나현' }), null);
  assert.equal(fixedFishSpotFor({ nickname: 'toString' }), null);
  assert.equal(fixedFishSpotFor(null), null);
  const copy = fixedFishSpotFor({ nickname: '나현' }); copy.x = 0;
  assert.equal(DEMO_FIXED_FISHERS.나현.x, -15.5, '돌려준 값을 바꿔도 표는 그대로');
});

test('시연 고정 낚시 자리는 걸을 수 있는 물가 칸 근처다', () => {
  const s = DEMO_FIXED_FISHERS.나현, near = grid.nearest(s.x, s.z);
  assert.ok(Math.hypot(near.x - s.x, near.z - s.z) <= 1.5, `가장 가까운 걷는 칸 ${near.x},${near.z}`);
});

test('고정 낚시 주민은 서버 자리 예약 없이 늘 같은 자리로 간다', async () => {
  let reserved = 0, traveled = null;
  const ctx = { fixedFishSpot: { ...DEMO_FIXED_FISHERS.나현 }, reserveSpot: async () => { reserved++; return { reserved: true, x: 0, z: 0 }; },
    travelAndWait: async (target) => { traveled = target; return false; }, releaseSpot() {}, state: 'free', wander: {} };
  await assert.rejects(() => fishingSkill.start(ctx), /이동 실패/);
  assert.equal(reserved, 0);
  assert.deepEqual({ x: traveled.x, z: traveled.z, dx: traveled.dx, dz: traveled.dz }, { x: -15.5, z: 88.5, dx: 0, dz: -1 });
});

test('동행 중 다시 더블클릭(RELEASED)만 그 자리에 멈춰 선다', () => {
  assert.equal(releasedHold({ status: 'CANCELLED', reason: 'RELEASED' }), RELEASED_HOLD_S);
  assert.equal(releasedHold({ status: 'CANCELLED', reason: 'STOPPED' }), 0);
  assert.equal(releasedHold({ status: 'FAILED', reason: 'RELEASED' }), 0);
  assert.equal(releasedHold(null), 0);
});

test('고정 낚시 주민은 동행 · 63빌딩 초대만 하고 다른 할 일은 버린 채 그 자리 낚시만 한다', async () => {
  const { Life, FIXED_FISHER_SNAP_M } = await import('../life.mjs');
  const logs = [], warps = [];
  const fake = (x, z) => ({ fixedFishSpot: { ...DEMO_FIXED_FISHERS.나현 }, log: (m) => logs.push(m),
    wander: { place: 'world', x, z, teleport(t, why) { warps.push(why); this.x = t.x; this.z = t.z; } } });
  const call = { kind: 'interaction', args: { planId: 'p' } }, stairs = { kind: 'minigame', args: { stairsRoom: 'r' } };
  const near = fake(-15.5, 88.5);
  assert.equal(Life.prototype.fixedFisherTask.call(near, call), call);
  assert.equal(Life.prototype.fixedFisherTask.call(near, stairs), stairs);
  assert.equal(Life.prototype.fixedFisherTask.call(near, { kind: 'story_obj', args: {} }).kind, 'fishing');
  assert.equal(Life.prototype.fixedFisherTask.call(near, null).kind, 'fishing');
  assert.deepEqual(warps, [], '자리 근처면 옮기지 않음');
  const far = fake(30, -40);
  assert.equal(Life.prototype.fixedFisherTask.call(far, { kind: 'explore', args: {} }).kind, 'fishing');
  assert.deepEqual(warps, ['demo-fixed-fisher']);
  assert.ok(Math.hypot(far.wander.x + 15.5, far.wander.z - 88.5) <= FIXED_FISHER_SNAP_M);
  assert.ok(logs.some((m) => m.includes("'explore' 할 일은 건너뜀")));
});

test('동행이 끝나고 멈춰 선 시간이 지나면 원래 낚시 자리로 돌아가 끊긴 낚시를 이어 한다', async () => {
  const { Life } = await import('../life.mjs');
  const warps = [];
  const me = { fixedFishSpot: { ...DEMO_FIXED_FISHERS.나현 }, log() {},
    wander: { place: 'world', x: -60, z: 20, teleport(t, why) { warps.push(why); this.x = t.x; this.z = t.z; } } };
  const paused = { kind: 'fishing', args: { resume: { castsLeft: 3 } } };
  assert.equal(Life.prototype.fixedFisherTask.call(me, paused), paused, '끊긴 낚시를 그대로');
  assert.deepEqual(warps, ['demo-fixed-fisher']);
  assert.deepEqual({ x: me.wander.x, z: me.wander.z }, { x: -15.5, z: 88.5 });
});

test('시연 고정 낚시 주민은 한 번 낚시를 마치면 쉬러 가지 않고 바로 다음 낚시를 준비한다', async () => {
  const { Life } = await import('../life.mjs');
  const nahyun = {
    fixedFishSpot: { ...DEMO_FIXED_FISHERS.나현 }, phase: 'fishing', state: 'fishing',
    wander: { anim: 'fishing', rest: 99 }, rand: () => { throw new Error('나현은 낚시 뒤 휴식 시간을 뽑지 않음'); },
    runSkill: async () => ({ ok: true, count: 1 }),
  };
  await Life.prototype.goFish.call(nahyun);
  assert.equal(nahyun.wander.rest, 0);
  assert.equal(nahyun.state, 'free');

  const ordinary = {
    fixedFishSpot: null, phase: 'fishing', state: 'fishing',
    wander: { anim: 'fishing', rest: 99 }, rand: () => 7,
    runSkill: async () => ({ ok: true, count: 1 }),
  };
  await Life.prototype.goFish.call(ordinary);
  assert.equal(ordinary.wander.rest, 7, '일반 주민은 기존 휴식 시간을 유지');
});

test('고정 낚시 주민: 끝인사 · 더블클릭이 아닌 끊김(미니게임 · 63빌딩 · 공간 바뀜)이면 낚시 자리로 가지 않고 다시 부를 때까지 기다린다', () => {
  assert.equal(releasedHold({ status: 'FAILED', reason: 'SPACE_CHANGED' }, true), COMPANION_WAIT_S);
  assert.equal(releasedHold({ status: 'CANCELLED', reason: 'SESSION_CHANGED' }, true), COMPANION_WAIT_S);
  assert.equal(releasedHold(undefined, true), COMPANION_WAIT_S, '실행기 쪽에서 끊은 경우');
  assert.equal(releasedHold({ status: 'CANCELLED', reason: 'FAREWELL' }, true), 0, '끝인사면 바로 낚시로');
  assert.equal(releasedHold({ status: 'CANCELLED', reason: 'RELEASED' }, true), RELEASED_HOLD_S);
  assert.equal(releasedHold({ status: 'FAILED', reason: 'SPACE_CHANGED' }), 0, '다른 주민은 예전처럼');
});

test('고정 낚시 주민: 63빌딩 이어달리기를 마치면 다시 부를 때까지 그 자리에서 기다린다', async () => {
  const { Life } = await import('../life.mjs');
  const me = { fixedFishSpot: { ...DEMO_FIXED_FISHERS.나현 }, wander: { rest: 0 }, stairs: { perform: async () => ({ ok: true }) } };
  assert.deepEqual(await Life.prototype.stairsGame.call(me, { args: { stairsRoom: 'r' } }), { ok: true });
  assert.equal(me.wander.rest, COMPANION_WAIT_S);
  const other = { fixedFishSpot: null, wander: { rest: 0 }, stairs: me.stairs };
  await Life.prototype.stairsGame.call(other, { args: { stairsRoom: 'r' } });
  assert.equal(other.wander.rest, 0);
});

test('나현은 63빌딩 이어달리기에서 2배 빠르게 오른다', async () => {
  const { StairsInput, STAIRS_INPUT } = await import('../core/stairs-layout.mjs');
  const normal = new StairsInput({ now: () => 0 }), fast = new StairsInput({ now: () => 0, speed: 2 });
  assert.equal(normal.next, STAIRS_INPUT.minReactionMs);
  assert.equal(fast.next, STAIRS_INPUT.minReactionMs / 2);
});

test('겹쳐도 됨(avoidBodies=false): 서 있는 주민은 비켜 서지 않고, 걷는 주민은 앞사람에 막히지 않는다', () => {
  const w = new Wanderer(grid, { spot: { x: -15.5, z: 88.5 } });
  w.avoidBodies = false;
  const here = { x: w.x, z: w.z };
  w.bodies = () => [{ x: w.x + 0.1, z: w.z, name: '사람' }]; w.bodyCheckIn = 0; w.neighbours?.(1);
  assert.equal(w.separate(), false);
  assert.deepEqual({ x: w.x, z: w.z }, here);
  w.path = [{ x: w.x, z: w.z }, { x: w.x + 5, z: w.z }]; w.i = 1;
  w.bodies = () => [{ x: w.x + 0.5, z: w.z, name: '사람' }]; w.bodyCheckIn = 0;
  assert.equal(w.blockStep(0.1), false);
  assert.equal(w.yielding, false);
  w.avoidBodies = true; w.bodyCheckIn = 0;
  assert.equal(w.blockStep(0.1), true, '켜면 예전처럼 막힘');
});

const { Life } = await import('../life.mjs');
// 2026-11-20 시연: 동행을 끝낸 나현은 순간이동하지 않고 천천히 걸어서 낚시 자리로 돌아간다
function walker(x, z, { route = true, steps = 3 } = {}) {
  const walks = [], warps = [];
  const wander = {
    place: 'world', x, z, path: null, destination: null, arrived: null,
    walkTo(t, opts) { walks.push(opts); if (!route) return false; this.path = [1, 2]; this.destination = opts.why; this.arrived = null; this.target = t; this.left = steps; return true; },
    walkNear() { return false; },
    teleport(t, why) { warps.push(why); this.x = t.x; this.z = t.z; },
    endTrip() {},
  };
  let clock = 0;
  const me = {
    fixedFishSpot: { ...DEMO_FIXED_FISHERS.나현 }, wander, agenda: { queue: [] }, log() {}, stopped: false,
    now: () => clock,
    sleep: async (ms) => { clock += ms; if (wander.left !== undefined && --wander.left <= 0 && wander.path) { wander.x = wander.target.x; wander.z = wander.target.z; wander.path = null; wander.arrived = wander.destination; } },
  };
  return { me, walks, warps };
}

test('a far Nahyun walks (not runs) back to her fishing spot instead of teleporting', async () => {
  const { me, walks, warps } = walker(-60, 20);
  assert.equal(await Life.prototype.walkBackToFixedSpot.call(me), true);
  assert.equal(walks.length, 1);
  assert.equal(walks[0].run, false);
  assert.equal(walks[0].drive, false);
  assert.deepEqual([me.wander.x, me.wander.z], [DEMO_FIXED_FISHERS.나현.x, DEMO_FIXED_FISHERS.나현.z]);
  assert.deepEqual(warps, []);
  // 도착했으니 낚시 할 일이 순간이동 없이 그대로 시작된다
  assert.equal(Life.prototype.fixedFisherTask.call(me, null).kind, 'fishing');
  assert.deepEqual(warps, []);
});

test('walking back stops at once when Nahyun is called again', async () => {
  const { me } = walker(-60, 20, { steps: 1000 });
  const walking = Life.prototype.walkBackToFixedSpot.call(me);
  me.agenda.queue.push({ kind: 'interaction', args: {} });
  assert.equal(await walking, false);
  assert.equal(me.wander.path, null, '걷던 길을 멈춤');
});

test('no walking route (or near the spot already): she does not walk and the old snap stays the fallback', async () => {
  const blocked = walker(-60, 20, { route: false });
  assert.equal(await Life.prototype.walkBackToFixedSpot.call(blocked.me), false);
  assert.equal(Life.prototype.fixedFisherTask.call(blocked.me, null).kind, 'fishing');
  assert.equal(blocked.warps.length, 1);
  const near = walker(DEMO_FIXED_FISHERS.나현.x + 1, DEMO_FIXED_FISHERS.나현.z);
  assert.equal(await Life.prototype.walkBackToFixedSpot.call(near.me), false);
  assert.equal(near.walks.length, 0);
});

test('2026-11-20: the fixed demo fisher (Nahyun) never starts a chat by herself', async () => {
  const { readFileSync } = await import('node:fs');
  const runner = readFileSync(new URL('../runner.mjs', import.meta.url), 'utf8');
  assert.match(runner, /send: \(msg\) => \{ if \(this\.fixedFishSpot && msg\?\.t === 'chat'\) return;/);
  assert.match(runner, /available: \(\) => !this\.fixedFishSpot && this\.online && !this\.stopped/);
  assert.match(runner, /say: \(text\) => \{\s*if \(this\.fixedFishSpot\) return;/);
});

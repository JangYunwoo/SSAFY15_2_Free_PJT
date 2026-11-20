import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WalkGrid, Wanderer } from '../walk.mjs';
import { Life } from '../life.mjs';
import { LicenseDriver } from '../license-driver.mjs';
import { runLicenseExam } from '../license-run.mjs';
import { createLicenseTest, stepLicenseTest } from '../license/exam.mjs';
import * as fishing from '../skills/fishing.mjs';
import { simulateExam } from './license-network-simulation.mjs';
import { SeoulMap, T } from '../../frontend/src/game/seoulMap.js';

const grid = WalkGrid.load(fileURLToPath(new URL('../data/walkgrid.json', import.meta.url)));
const card = { nickname: 'QA', spot: { x: 66.5, z: -112.5 } };

test('generated approach mask matches terrain and keeps road-connected bridges', () => {
  const map = new SeoulMap();
  let bridge = null;
  for (let i = 0; i < map.tile.length; i++) {
    // 전역 지도는 한강 다리 규칙을 유지한다. 작은 도로 다리는 해당 다리의
    // 연결성을 별도 회귀 테스트로 확인한다. 지도 가장자리의 고립된 작은 다리까지
    // 모두 주 이동 덩어리에 넣지는 않는다.
    const allowed = map.tile[i] !== T.WATER && (map.tile[i] !== T.BRIDGE || map.bkind[i] === 1);
    const p = grid.center(i);
    assert.equal(grid.clear(p, p, grid.approachBits), allowed, `tile ${i}`);
    if (map.tile[i] === T.BRIDGE && map.bkind[i] === 1 && map.tile[i + 1] === T.BRIDGE && map.bkind[i + 1] === 1) bridge = p;
  }
  assert.ok(bridge);
  const w = new Wanderer(grid, card); w.x = bridge.x; w.z = bridge.z;
  assert.equal(w.straightTo(bridge.x + 1, bridge.z, 'bridge'), true);
});

test('63 building stream bridge is available to companions', () => {
  // 63빌딩 동쪽 올림픽대로와 공원 사이를 잇는 작은 도로 다리.
  // 이 다리가 빠지면 동행 NPC가 플레이어의 반대편까지 우회하지 못한다.
  const bridgeCells = [[-28.5, 74.5], [-28.5, 75.5], [-29.5, 76.5], [-28.5, 76.5], [-29.5, 77.5], [-28.5, 77.5], [-29.5, 78.5]];
  for (const [x, z] of bridgeCells) assert.equal(grid.canWalk(x, z), true, `${x}, ${z}`);
  assert.ok(grid.route({ x: -28.5, z: 74.5 }, { x: -29.5, z: 78.5 }), 'bridge cells form one walkable route');
});

test('missing or incompatible approach files only allow known walking cells', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agent-approach-'));
  try {
    const data = { nx: 2, nz: 1, hx: 0, hz: 0, bits: Buffer.from([1]).toString('base64') };
    writeFileSync(join(dir, 'walkgrid.json'), JSON.stringify(data));
    for (const mismatch of [false, true]) {
      if (mismatch) writeFileSync(join(dir, 'approachgrid.json'), JSON.stringify({ ...data, nx: 3, bits: Buffer.from([7]).toString('base64') }));
      const g = WalkGrid.load(join(dir, 'walkgrid.json'));
      assert.equal(g.clear({ x: .5, z: .5 }, { x: .5, z: .5 }, g.approachBits), true);
      assert.equal(g.clear({ x: .5, z: .5 }, { x: 1.5, z: .5 }, g.approachBits), false);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('outdoor straight movement rejects water endpoints and water between dry banks', () => {
  const w = new Wanderer(grid, card);
  w.x = 66.5; w.z = -112.5;
  assert.equal(w.walkNear([68.5, -112.5], 24), false);
  const bits = Buffer.from([0b00011111]).toString('base64');
  const dry = Buffer.from([0b00011011]).toString('base64');
  const small = new WalkGrid({ nx: 5, nz: 1, hx: 0, hz: 0, bits, approachBits: dry });
  const walker = new Wanderer(small, { spot: { x: .5, z: .5 } });
  assert.equal(walker.straightTo(4.5, .5, 'bank'), false);
  assert.equal(walker.path, null);
  assert.equal(walker.walkNear([1.5, .5], 3), true, 'dry approach remains usable');
});

test('failed final approach is not reported as reaching the target', async () => {
  const wander = { grid, x: 0, z: 0, walkTo: () => true, walkNear: () => false };
  const life = new Life({ wander, card, api: async () => ({ ok: true }) });
  life.gridWalkAndWait = async () => true;
  assert.equal(await life.walkAndWait({ x: 10, z: 10 }, 'blocked'), false);
});

test('snapping an off-grid start cannot skip water to the nearest road', () => {
  const small = new WalkGrid({ nx: 5, nz: 1, hx: 0, hz: 0,
    bits: Buffer.from([0b00010000]).toString('base64'),
    approachBits: Buffer.from([0b00011011]).toString('base64') });
  const w = new Wanderer(small, { spot: { x: 4.5, z: .5 } });
  w.x = .5; w.z = .5;
  assert.equal(w.walkTo({ x: 4.5, z: .5 }), false);
  assert.equal(w.path, null);
});

for (const braking of [.15, .4, .7, 1]) test(`braking skill ${braking} cannot park outside the stop zone until timeout`, () => {
  const driver = new LicenseDriver({ skills: { braking } });
  const exam = createLicenseTest({ bay: 0, seed: 1, events: [] });
  for (let i = 0; i < 9100 && exam.status === 'running'; i++) {
    stepLicenseTest(exam, driver.step(exam, .02), .02);
    if (exam.retry) { Object.assign(driver.car, exam.retry.pose, { speed: 0 }); exam.retry = null; }
  }
  assert.equal(exam.status, 'passed', JSON.stringify({ mission: exam.mission, reason: exam.reason }));
});

test('low braking also completes with rounded network poses and delayed server polling', () => {
  for (const braking of [.15, .4]) {
    const { server } = simulateExam({ skills: { braking }, seed: 3, bay: 2 });
    assert.equal(server.status, 'passed', JSON.stringify({ braking, mission: server.mission, reason: server.reason }));
  }
});

test('successful catch sends its appearance only while held; cancel clears it', async () => {
  let now = 100_000;
  const fish = { speciesCode: 'carp', shape: 'carp', color: '#ffaa33', grade: 'B', lengthCm: 30, salePrice: 80 };
  const messages = [];
  const ctx = { wander: { x: 1, z: 2, anim: 'fish' }, phase: 'ready', fishingGeneration: 1,
    habits: { missChance: 0 }, rng: () => .5, lastCastAt: 0, fish: 0,
    now: () => now, sleep: async ms => { messages.push(fishing.fishingMessage(ctx)); now += ms; },
    api: async (method, path) => ({ ok: true, json: path.endsWith('/claim') ? fish : { castId: 'a', biteInMs: 1000 } }),
    log() {}, onEvent() {},
  };
  await fishing.fishingSkill.observe(ctx, { generation: 1, spot: { dx: 0, dz: 1 }, k: 0, caught: 0, earned: 0 });
  const caught = messages.find(m => m.phase === 'caught');
  assert.deepEqual(caught.fish, { speciesCode: 'carp', shape: 'carp', color: '#ffaa33', grade: 'B', lengthCm: 30 });
  assert.ok(messages.filter(m => m.phase !== 'caught').every(m => !m.fish));
  fishing.fishingSkill.cancel(ctx, { generation: 1 });
  assert.equal(ctx.catchLook, null);
  assert.deepEqual(fishing.fishingMessage(ctx), { t: 'fishing', phase: 'off' });
});

test('failed claims and missed bites cannot show the previous catch', async () => {
  for (const missChance of [0, 1]) {
    const messages = [];
    const ctx = { wander: { x: 1, z: 2, anim: 'fish' }, phase: 'ready', fishingGeneration: 1,
      catchLook: { speciesCode: 'old' }, habits: { missChance }, rng: () => .5,
      lastCastAt: 0, now: () => 100_000, onEvent() {}, log() {},
      sleep: async () => messages.push(fishing.fishingMessage(ctx)),
      api: async (method, path) => path.endsWith('/claim') ? { ok: false, status: 409 } : { ok: true, json: { castId: 'a' } },
    };
    await fishing.fishingSkill.observe(ctx, { generation: 1, spot: { dx: 0, dz: 1 }, k: 0 });
    assert.ok(messages.every(m => m.phase !== 'caught' && !m.fish));
    assert.equal(ctx.catchLook, null);
  }
});

test('stale cancellation or observation cannot clear a newer catch', async () => {
  const catchLook = { speciesCode: 'new' };
  const ctx = { wander: {}, phase: 'caught', catchLook, fishingGeneration: 2 };
  fishing.fishingSkill.cancel(ctx, { generation: 1 });
  await assert.rejects(fishing.fishingSkill.observe(ctx, { generation: 1, spot: {} }), { code: 'PRECONDITION_FAILED' });
  assert.equal(ctx.catchLook, catchLook);
  assert.equal(ctx.phase, 'caught');
});

test('failed exam badges expire without an earlier attempt clearing a newer result', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const statuses = [];
  const o = { now: () => 0, stopped: () => false, travel: async () => true,
    sleep: async () => {}, status: s => statuses.push(s),
    life: { wander: {}, walkAndWait: async () => true },
    api: async (method, path) => ({ ok: true, json: path.endsWith('/profile') ? { attempts: 1 }
      : method === 'POST' ? { attemptId: 'a', exam: {} }
      : { committed: true, exam: { status: 'failed', reason: 'off_course', score: 0 } } }),
  };
  await runLicenseExam(o);
  assert.equal(statuses.at(-1), 'license_failed');
  t.mock.timers.tick(30_000);
  await runLicenseExam(o);
  t.mock.timers.tick(30_000);
  assert.equal(statuses.at(-1), 'license_failed');
  t.mock.timers.tick(30_000);
  assert.equal(statuses.at(-1), '');
});

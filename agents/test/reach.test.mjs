// 1108 검증: 걷기 지도 밖 목적지(퀘스트 체크포인트 · 면허시험장 마당)까지 실제로 닿기
// node --test agents/test/reach.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WalkGrid, Wanderer } from '../walk.mjs';
import { Life } from '../life.mjs';
import { StoryOrchestrator } from '../story-orchestrator.mjs';
import { createLicenseTest, stepLicenseTest } from '../license/exam.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const grid = WalkGrid.load(join(ROOT, 'data', 'walkgrid.json'));
const card = { nickname: '닿기', talk: 50, spot: { x: -1.3, z: -19 } };
const YARD = { x0: 27, x1: 55.5, z0: -129.5, z1: -89 }; // DrivingLicenseService.LICENSE_YARD_*

function world(api = async () => ({ ok: true, status: 200, json: {} })) {
  let t = 0;
  const wander = new Wanderer(grid, card, { rng: () => 0.5 });
  wander.autopilot = false; wander.rest = Infinity;
  const poses = [];
  const sleep = async (ms) => { for (let left = ms; left > 0; left -= 100) { t += Math.min(100, left); poses.push(wander.step(Math.min(100, left) / 1000)); } await Promise.resolve(); };
  const life = new Life({ wander, card, api, sleep, now: () => t, rng: () => 0.5 });
  return { life, wander, poses, clock: { now: () => t, sleep } };
}

// 서버 quest_checkpoints 중 걷기 칸에서 판정 거리(반경 + 4m)보다 먼 곳들 (로컬 DB 실측)
const FAR_CHECKPOINTS = [
  { code: 'GWANGHWAMUN', x: 1, z: -2.5, radius: 3 },
  { code: 'NAMSAN', x: -2, z: 24, radius: 3 },
  { code: 'DDP', x: 30.05, z: -4.05, radius: 3 },
  { code: 'MYEONGDONG', x: 8.5, z: -10.5, radius: 3 },
  { code: 'ITAEWON', x: 22.5, z: 27.3, radius: 3 },
  { code: 'LOTTE', x: 118, z: 85.2, radius: 3 },
];

for (const cp of FAR_CHECKPOINTS) {
  test(`1108 회귀: 체크포인트 ${cp.code} 는 걷기 칸 밖이라 예전엔 판정 거리 밖에 섰다 → 마지막 몇 걸음을 곧장 가서 반경 안에 선다`, async () => {
    const { life, wander, poses } = world();
    const ok = await life.travelAndWait({ x: cp.x, z: cp.z }, `quest:${cp.code}`);
    assert.equal(ok, true);
    const d = Math.hypot(wander.x - cp.x, wander.z - cp.z);
    assert.ok(d <= cp.radius, `${cp.code} 반경 ${cp.radius}m 안 (${d.toFixed(1)}m)`);
    for (const pose of poses) assert.ok(grid.clear(pose, pose, grid.approachBits), `${cp.code}: no water at ${pose.x},${pose.z}`);
  });
}

test('1108: 걷기 칸에서 아주 먼 곳(24m 넘게)은 곧장 가지 않고 실패', async () => {
  const { life } = world();
  assert.equal(await life.walkAndWait({ x: 5000, z: 5000 }, 'nowhere'), false);
});

test('license travels to the start, drives the actual course and finishes seated before cleanup', async () => {
  const exam = createLicenseTest({ bay: 1, seed: 1 });
  const holder = {}; let read = 0, previous = null, atPass = null;
  const api = async (method, path) => {
    if (path.endsWith('/profile')) return { ok: true, json: { licensed: false } };
    if (method === 'POST' && path === '/api/v1/agent/driving/tests') return { ok: true, json: {
      attemptId: 'a1', exam: structuredClone(exam), profile: { steering: 1, braking: 1, parking: 1, reaction: 1, speedControl: 1 },
    } };
    if (path === '/api/v1/agent/driving/tests/a1' && method === 'GET') {
      for (const pose of holder.poses.slice(read)) if (pose.car?.d) {
        if (previous) stepLicenseTest(exam, { x: pose.x, z: pose.z, heading: pose.car.h, driving: true,
          speed: Math.hypot(pose.x - previous.x, pose.z - previous.z) / .1 / .75 }, .1);
        previous = pose;
      }
      read = holder.poses.length;
      if (exam.status === 'passed') atPass = holder.poses.at(-1);
      return { ok: true, json: { exam: structuredClone(exam), committed: exam.status !== 'running' } };
    }
    return { ok: true, json: {} };
  };
  const { life, wander, poses, clock } = world(api); holder.poses = poses;
  const story = new StoryOrchestrator({ api, life, card: {}, now: clock.now, sleep: clock.sleep });
  const result = await story.license({}, () => {});
  assert.equal(result.count, 1, JSON.stringify(result));
  assert.equal(exam.mission, 6);
  assert.equal(atPass.car.d, true);
  assert.ok(poses.filter((p) => p.car?.d).length > 500);
  assert.equal(wander.driving, false);
});

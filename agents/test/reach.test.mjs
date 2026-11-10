// 1108 검증: 걷기 지도 밖 목적지(퀘스트 체크포인트 · 면허시험장 마당)까지 실제로 닿기
// node --test agents/test/reach.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WalkGrid, Wanderer } from '../walk.mjs';
import { Life } from '../life.mjs';
import { StoryOrchestrator } from '../story-orchestrator.mjs';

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
    const { life, wander } = world();
    const ok = await life.travelAndWait({ x: cp.x, z: cp.z }, `quest:${cp.code}`);
    assert.equal(ok, true);
    const d = Math.hypot(wander.x - cp.x, wander.z - cp.z);
    assert.ok(d <= cp.radius, `${cp.code} 반경 ${cp.radius}m 안 (${d.toFixed(1)}m)`);
  });
}

test('1108: 걷기 칸에서 아주 먼 곳(24m 넘게)은 곧장 가지 않고 실패', async () => {
  const { life } = world();
  assert.equal(await life.walkAndWait({ x: 5000, z: 5000 }, 'nowhere'), false);
});

test('1108 회귀: 운전면허 — 마당 안을 실제로 달리고, 합격 신고 순간 서버가 볼 자리는 마당 안 · 운전 중 (예전엔 모서리에서 내려 not_driving)', async () => {
  let atPass = null, poseAtPass = null;
  const holder = {};
  const api = async (method, path) => {
    if (path === '/api/v1/me/main-story/license/test') return { ok: true, status: 200, json: { attemptId: 'a1' } };
    if (path === '/api/v1/me/main-story/license') {
      const w = holder.w;
      atPass = { x: w.x, z: w.z, driving: w.driving };
      poseAtPass = holder.poses[holder.poses.length - 1];
      return { ok: true, status: 200, json: {} };
    }
    return { ok: true, status: 200, json: {} };
  };
  const { life, wander, poses, clock } = world(api);
  holder.w = wander; holder.poses = poses;
  const story = new StoryOrchestrator({ api, life, card: {}, now: clock.now, sleep: clock.sleep });
  const r = await story.perform({ args: { objective: { act: 'ACT1', code: 'GET_DRIVING_LICENSE', title: '면허', kind: 'DRIVING_LICENSE' }, act: 'ACT1' } });
  assert.equal(r.summary, '운전면허 합격', JSON.stringify(r));
  assert.ok(atPass.x >= YARD.x0 && atPass.x <= YARD.x1 && atPass.z >= YARD.z0 && atPass.z <= YARD.z1, `마당 안 ${JSON.stringify(atPass)}`);
  assert.equal(atPass.driving, true, '운전석');
  assert.equal(poseAtPass?.car?.d, true, '섬에 보낸 마지막 자세가 운전 중 (서버 carDriving)');
  const inYard = poses.filter((p) => p.car?.d && p.x >= YARD.x0 && p.x <= YARD.x1 && p.z >= YARD.z0 && p.z <= YARD.z1);
  const span = Math.hypot(Math.max(...inYard.map((p) => p.x)) - Math.min(...inYard.map((p) => p.x)), Math.max(...inYard.map((p) => p.z)) - Math.min(...inYard.map((p) => p.z)));
  assert.ok(span > 15, `마당 안을 실제로 달림 (${span.toFixed(1)}m)`);
  assert.equal(wander.driving, false, '끝나면 내림');
});

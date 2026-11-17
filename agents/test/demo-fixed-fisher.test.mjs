import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { fixedFishSpotFor, DEMO_FIXED_FISHERS } from '../demo-fixed-fisher.mjs';
import { releasedHold, RELEASED_HOLD_S } from '../interaction.mjs';
import { fishingSkill } from '../skills/fishing.mjs';
import { WalkGrid } from '../walk.mjs';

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

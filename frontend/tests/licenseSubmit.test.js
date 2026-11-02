import test from 'node:test';
import assert from 'node:assert/strict';
import { submitLicensePass, POSITION_RETRY } from '../src/game/licenseTestRun.js';

const unknown = () => Object.assign(new Error('섬 연결을 확인하고 있어요'), { details: { retry: POSITION_RETRY } });
const away = () => Object.assign(new Error('운전면허시험장 코스 안에서 시험을 마쳐야 해요.'), { details: {} });
const noSleep = async () => {};

test('서버가 위치를 모르면 섬에 다시 붙고 같은 판으로 다시 신고해 합격', async () => {
  let calls = 0, rejoins = 0;
  const ok = await submitLicensePass(async () => { if (++calls < 3) throw unknown(); }, { rejoin: () => rejoins++, sleep: noSleep });
  assert.equal(ok, true);
  assert.equal(calls, 3);
  assert.equal(rejoins, 1);
});

test('코스 밖 같은 진짜 불합격은 다시 보내지 않고 그대로 실패', async () => {
  let calls = 0;
  await assert.rejects(submitLicensePass(async () => { calls++; throw away(); }, { sleep: noSleep }), /코스 안에서/);
  assert.equal(calls, 1);
});

test('위치를 끝까지 못 받으면 정해진 횟수 뒤 실패 · 그 사이 판을 그만두면 조용히 멈춤', async () => {
  let calls = 0;
  await assert.rejects(submitLicensePass(async () => { calls++; throw unknown(); }, { retries: 2, sleep: noSleep }));
  assert.equal(calls, 3);
  let quit = false;
  const ok = await submitLicensePass(async () => { throw unknown(); }, { sleep: async () => { quit = true; }, stale: () => quit });
  assert.equal(ok, false);
});

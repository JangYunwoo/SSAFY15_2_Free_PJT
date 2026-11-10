// 2026-11-10 핫픽스: 낚시 오류 문구 · 끌어올리기 자동 재시도 · 같은 castId 같은 키
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { FISHING_CHECKING_TEXT, FISHING_LOST_TEXT, fishingErrorText, isRetryableFishingError, retryFishing } from '../src/game/fishingErrors.js';
import { claimKey } from '../src/api/fishingApi.js';
import { WorldSeaFishing } from '../src/game/worldSeaFishing.js';

const err = (code, status, message = '서버 원문 안내', details) => Object.assign(new Error(message), { code, status, details });
// 금지 문구는 조각으로 적는다 (저장소 전체 검색에서 이 테스트도 0건이 되게)
const BANNED = [['기록을', '확인할 수 없어요'], ['기록을', '찾을 수 없어요'], ['비정상적인', '낚시'], ['매크로가', '의심'], ['유효하지 않은', '기록'],
  ['검증에', '실패했습니다'], ['어획 기록을', '확인하지 못했어요'], ['생선 획득 기록을', '저장하지 못했어요']].map((parts) => parts.join(' '));

test('record and challenge errors show only the connection message, never the server text', () => {
  for (const code of ['FISH_CAST_INVALID', 'FISH_CAST_NOT_FOUND', 'FISH_CHALLENGE_INVALID', 'FISH_HOOK_INVALID'])
    assert.equal(fishingErrorText(err(code, 409, '이번 낚시를 확인하는 서버 원문')), FISHING_LOST_TEXT);
  // 서버 내부 오류 · 다른 코드의 원문도 그대로 보이지 않는다
  assert.equal(fishingErrorText(err('INTERNAL_ERROR', 500, 'NullPointerException at ...')), FISHING_LOST_TEXT);
  assert.equal(fishingErrorText(err('IDEMPOTENCY_KEY_REUSED', 409, '같은 키를 다른 요청에 사용할 수 없습니다.')), FISHING_LOST_TEXT);
  assert.equal(fishingErrorText(err('NETWORK', 0)), FISHING_LOST_TEXT);
  assert.equal(fishingErrorText(null), FISHING_LOST_TEXT);
  // 낚시 결과 안내(너무 일찍 등)는 그대로
  assert.equal(fishingErrorText(err('FISH_TOO_EARLY', 409, '너무 일찍 당겼어요!')), '너무 일찍 당겼어요!');
});

test('only a real cooldown says to rest and shows when fishing comes back', () => {
  const at = new Date(2026, 10, 10, 14, 5);
  assert.equal(fishingErrorText(err('FISH_PACE_COOLDOWN', 429, 'x', { retryAt: at.toISOString() })), '잠깐 쉬어 가요. 14:05부터 다시 낚시할 수 있어요.');
  assert.match(fishingErrorText(err('FISH_PACE_COOLDOWN', 429, 'x', {})), /쉬어 가요/);
  for (const code of ['FISH_CAST_INVALID', 'FISH_CHALLENGE_INVALID', 'FISH_HOOK_INVALID', 'NETWORK'])
    assert.doesNotMatch(fishingErrorText(err(code, 409)), /쉬어/);
});

test('connection problems and early claims retry; impossible mash and real game results do not', () => {
  assert.ok(isRetryableFishingError(err('NETWORK', 0)));
  assert.ok(isRetryableFishingError(err('INTERNAL_ERROR', 503)));
  assert.ok(isRetryableFishingError(err('FISH_CAST_INVALID', 409)));
  assert.ok(isRetryableFishingError(err('FISH_CAST_NOT_FOUND', 404)));
  assert.ok(!isRetryableFishingError(err('FISH_HOOK_INVALID', 400)));
  assert.ok(!isRetryableFishingError(err('FISH_CHALLENGE_INVALID', 409)));
  assert.ok(!isRetryableFishingError(err('FISH_SPOOKED', 409)));
  assert.ok(!isRetryableFishingError(err('FISH_PACE_COOLDOWN', 429)));
  assert.ok(!isRetryableFishingError(new Error('화면 안내')));
});

test('a delayed claim is resent the same way and succeeds; it gives up after the last try', async () => {
  const sleeps = [], retries = [];
  let calls = 0;
  const caught = await retryFishing(async () => { if (++calls < 3) throw err('NETWORK', 0); return { name: '참돔' }; },
    { sleep: async (ms) => sleeps.push(ms), onRetry: (n) => retries.push(n) });
  assert.deepEqual(caught, { name: '참돔' });
  assert.deepEqual(retries, [1, 2]);
  assert.deepEqual(sleeps, [700, 1500]);

  calls = 0;
  await assert.rejects(retryFishing(async () => { calls++; throw err('FISH_CAST_INVALID', 409); }, { sleep: async () => {} }),
    (e) => e.code === 'FISH_CAST_INVALID');
  assert.equal(calls, 4, 'first try + 3 retries');

  calls = 0;
  await assert.rejects(retryFishing(async () => { calls++; throw err('FISH_HOOK_INVALID', 400); }, { sleep: async () => {} }));
  assert.equal(calls, 1, 'no retry for an impossible mash');

  calls = 0;
  let valid = true;
  await assert.rejects(retryFishing(async () => { calls++; valid = false; throw err('NETWORK', 0); }, { sleep: async () => {}, stillValid: () => valid }));
  assert.equal(calls, 1, 'a new cast stops retries of the old one');
});

test('the claim key depends only on castId, so a resend (even after refresh) is the same request', () => {
  assert.equal(claimKey('3f1c'), claimKey('3f1c'));
  assert.notEqual(claimKey('a'), claimKey('b'));
  assert.match(claimKey('6a1b2c3d-0000-4000-8000-000000000000'), /^[A-Za-z0-9_.:-]{1,100}$/);
});

function landing(onCatch) {
  const fishing = Object.create(WorldSeaFishing.prototype);
  const messages = [];
  fishing.message = (text) => messages.push(text);
  fishing.mash = () => {}; fishing.showMark = () => {}; fishing.meter = () => {};
  fishing.castToken = 1; fishing.phase = 'bite'; fishing.caught = 0;
  fishing.fish = { castId: 'c1' };
  fishing.run = { presses: 4, lastPressMs: 900 };
  fishing.retrieve = () => { fishing.phase = 'retrieve'; };
  fishing.onCatch = onCatch;
  return { fishing, messages };
}

test('the field fishing screen shows "checking the fish" while resending, then the catch', async () => {
  const sent = [];
  let calls = 0;
  const { fishing, messages } = landing(async (fish, hook) => {
    sent.push({ castId: fish.castId, hook });
    if (++calls === 1) throw err('NETWORK', 0, '서버에 연결하지 못했어요');
    return { name: '참돔', lengthCm: 40 };
  });
  fishing.land();
  await new Promise((resolve) => setTimeout(resolve, 900));
  assert.ok(messages.includes(FISHING_CHECKING_TEXT));
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[0], sent[1], 'same castId and same mash result');
  assert.equal(fishing.pendingResult.caught, true);
});

test('a claim that cannot be recovered ends with the connection message, not the server text', async () => {
  const { fishing } = landing(async () => { throw err('FISH_HOOK_INVALID', 400, '서버 원문'); });
  fishing.land();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(fishing.pendingResult.caught, false);
  assert.equal(fishing.pendingResult.text, FISHING_LOST_TEXT);
});

test('no banned fishing phrase is left in the fishing screen code', () => {
  for (const file of ['../src/game/worldSeaFishing.js', '../src/game/fishingErrors.js', '../src/api/fishingApi.js']) {
    const text = readFileSync(new URL(file, import.meta.url), 'utf8');
    for (const banned of BANNED) assert.ok(!text.includes(banned), `${file} contains "${banned}"`);
  }
});

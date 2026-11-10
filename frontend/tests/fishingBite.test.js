import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HOOK_BY_GRADE, MAX_MASH_PER_SECOND, armBite, armLive, biteNow, createBite, hookChallenge, hookResult, nibbleNow, planNibbles, pressBite, tickBite } from '../src/game/fishingBite.js';
import { catchCardHtml, fishSvg } from '../src/fishdex/fishArt.js';

// Value: protects=1101 #9 field fishing bite/mash rules match the server table; fails_when=client and FishingRules.hook disagree or early/late presses land a fish; why_new=bobber + mash replaces reel minigame; seam=pure module; no_claim=3D bobber visuals
test('the client hook table is the same as the server FishingRules.hook table', () => {
  const java = readFileSync(new URL('../../backend/src/main/java/com/ssafy/seoulisland/fishing/FishingRules.java', import.meta.url), 'utf8');
  for (const [grade, { presses, windowMs }] of Object.entries(HOOK_BY_GRADE)) {
    const row = grade === 'C' ? `default -> new Hook(${presses}, ${windowMs})` : `case "${grade}" -> new Hook(${presses}, ${windowMs})`;
    assert.ok(java.includes(row), `${grade} row`);
  }
  assert.ok(java.includes(`MAX_MASH_PER_SECOND = ${MAX_MASH_PER_SECOND};`));
  assert.ok(HOOK_BY_GRADE['S+'].presses > HOOK_BY_GRADE.C.presses, 'rarer fish need more presses');
});

test('server hook wins over the grade table, which wins over difficulty', () => {
  assert.deepEqual(hookChallenge({ hook: { presses: 7, windowMs: 1900 }, grade: 'S' }), { presses: 7, windowMs: 1900 });
  assert.deepEqual(hookChallenge({ grade: 'A' }), HOOK_BY_GRADE.A);
  assert.deepEqual(hookChallenge({ difficulty: 1 }), { presses: 9, windowMs: 2400 });
});

test('fake nibbles come before the real bite and never overlap it', () => {
  const nibbles = planNibbles(0, 5, () => 0.99);
  assert.ok(nibbles.length >= 1 && nibbles.length <= 3);
  for (const t of nibbles) assert.ok(t >= 0.5 && t <= 4.3);
  assert.deepEqual(planNibbles(0, 1, () => 0.5), [], 'no room for a nibble');
  const run = armBite(createBite(), 3, { presses: 2, windowMs: 1000 }, () => 0);
  const events = [];
  for (let i = 0; i < 40; i++) { const ev = tickBite(run, 0.1); if (ev) events.push(ev); }
  assert.equal(events.at(-1), 'bite');
  assert.ok(events.slice(0, -1).every((ev) => ev === 'nibble') && events.length >= 2);
});

test('mashing faster than a person can is not counted, and a full mash lands the fish', () => {
  const run = armBite(createBite(), 0, { presses: 3, windowMs: 2000 });
  assert.equal(tickBite(run, 0.01), 'bite');
  assert.equal(pressBite(run), 'press');
  assert.equal(pressBite(run), null, 'same instant');
  tickBite(run, 0.07); assert.equal(pressBite(run), 'press');
  tickBite(run, 0.07); assert.equal(pressBite(run), 'hooked');
  assert.deepEqual(hookResult(run), { presses: 3, hookMs: Math.ceil(run.lastPressMs) });
  const early = armBite(createBite(), 2, { presses: 3, windowMs: 2000 });
  assert.equal(pressBite(early), 'early');
});

test('the catch card shows the fish art, grade, name, length and price in our card style', () => {
  const html = catchCardHtml({ name: '참돔<', grade: 'S', lengthCm: 40, salePrice: 1280, sizeClass: 'LARGE', color: '#d65a5a', shape: 'deep' }, 1);
  assert.match(html, /fish-catch-card rare/);
  assert.match(html, /S · 특급/);
  assert.match(html, /참돔&lt;/);
  assert.match(html, /40cm · 대형 · 1,280냥/);
  assert.match(html, /2마리째/);
  assert.match(fishSvg({ color: 'bad', shape: 'nope' }), /<svg class="fish-art side"/);
});

// 실시간 입질 (서버 FishingLiveBite): 화면은 입질 시각을 모르고, 서버 신호로만 가짜 · 진짜 입질이 온다
test('live bite waits for server signals: no planned bite, nibble on signal, bite on signal', () => {
  const run = armLive(createBite(), { presses: 2, windowMs: 1000 });
  assert.equal(run.live, true);
  assert.equal(run.biteAt, null);
  assert.deepEqual(run.nibbles, [], 'the client plans no nibbles of its own');
  for (let i = 0; i < 100; i++) assert.equal(tickBite(run, 0.1), null, 'never bites by itself');
  nibbleNow(run);
  assert.equal(run.lastNibbleAt, run.t, 'nibble animation starts now');
  biteNow(run);
  assert.equal(tickBite(run, 0.016), 'bite');
  assert.equal(pressBite(run), 'press');
  biteNow(run);
  assert.equal(run.phase, 'hook', 'a late bite signal does not reset the hook');
});

test('pressing before the live bite signal is an early pull', () => {
  const run = armLive(createBite(), { presses: 2, windowMs: 1000 });
  tickBite(run, 3);
  nibbleNow(run);
  assert.equal(pressBite(run), 'early', 'a fake nibble is not the bite');
  biteNow(run);
  assert.equal(tickBite(run, 0.1), null, 'the escaped fish does not bite later');
});

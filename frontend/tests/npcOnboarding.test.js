import test from 'node:test';
import assert from 'node:assert/strict';
import { NpcOnboarding, onboardingPresentation } from '../src/game/npcOnboarding.js';

test('only rangi receives onboarding presentation', async () => {
  const snapshot = { status: 'ACTIVE', currentStep: 'COMPLETE_RACE' };
  const store = new NpcOnboarding({ get: async () => snapshot });
  store.setOwner('player-a');
  await store.refresh();
  assert.equal(store.presentation('mongsil'), null);
  assert.match(store.presentation('rangi').speech, /별도 경기용 차량/);
});

test('refresh is single-flight and account changes clear state', async () => {
  let calls = 0;
  let release;
  const api = { get: () => { calls++; return new Promise((resolve) => { release = resolve; }); } };
  const store = new NpcOnboarding(api);
  store.setOwner('player-a');
  const a = store.refresh(), b = store.refresh();
  assert.equal(a, b);
  release({ status: 'NOT_STARTED', currentStep: 'MEET_KIMSSAFY' });
  await a;
  assert.equal(calls, 1);
  store.setOwner('player-b');
  assert.equal(store.snapshot, null);
});

test('skipped is hidden and completed offers replay', () => {
  assert.equal(onboardingPresentation({ status: 'SKIPPED', currentStep: 'MEET_KIMSSAFY' }), null);
  assert.equal(onboardingPresentation({ status: 'COMPLETED', currentStep: 'COMPLETED' }).buttons[0].action, 'onboarding_restart');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { continuousActivityFor, continuousActivityAllowed, clearAutomaticAway } from '../continuous-activity.mjs';
import { leaveReason, homeWaitMs } from '../duty.mjs';
import { Routine } from '../routine.mjs';

const config = JSON.parse(readFileSync(new URL('../config.json', import.meta.url), 'utf8'));
const on = { onDuty: true, forced: false };
const off = { onDuty: false, forced: false };

test('every resident is continuous now (2026-11-19: agents never rest)', () => {
  assert.equal(config.continuousActivityAll, true);
  assert.equal(continuousActivityFor({ loginId: 'other', nickname: '연우' }, config), true);
  assert.equal(continuousActivityFor({}, config), true);
});

test('with the all switch off, only the registered login IDs remain active, independently of name or Qwen', () => {
  const listed = { ...config, continuousActivityAll: false };
  assert.equal(listed.continuousActivityLogins.length, 3);
  for (const loginId of listed.continuousActivityLogins) {
    assert.equal(continuousActivityFor({ loginId, nickname: 'renamed' }, listed), true);
  }
  assert.equal(continuousActivityFor({ loginId: 'other', nickname: '신일' }, listed), false);
  assert.equal(continuousActivityFor({}, listed), false);
  assert.equal(continuousActivityFor({ loginId: 'other' }), false);
});

test('manual duty-off, pause and missing duty never grant continuous activity', () => {
  assert.equal(continuousActivityAllowed(true, on), true);
  assert.equal(continuousActivityAllowed(false, on), false);
  assert.equal(continuousActivityAllowed(true, off), false);
  assert.equal(continuousActivityAllowed(true, on, true), false);
  assert.equal(continuousActivityAllowed(true, null), false);
});

test('existing away state is cleared exactly once and no timers leave it sleeping', () => {
  const agent = { away: true, awayUntil: 9000, nextAwayAt: 500 };
  assert.equal(clearAutomaticAway(agent, 1000), true);
  assert.deepEqual(agent, { away: false, awayUntil: 0, nextAwayAt: 1000 });
  assert.equal(clearAutomaticAway(agent, 2000), false);
});

test('continuous citizens skip automatic home breaks but ordinary citizens still rest', () => {
  const now = 100000;
  const routine = new Routine({ now: () => now, rng: () => 0 });
  routine.nextHomeAt = now - 1;
  assert.equal(leaveReason({ duty: on, routine, continuous: true, now }), null);
  assert.equal(leaveReason({ duty: on, routine, now }), 'home');
  assert.equal(leaveReason({ duty: null, routine, continuous: true, now }), 'home');
});

test('continuous activity preserves safe manual duty-off after the current task', () => {
  assert.equal(leaveReason({ duty: off, continuous: true }), 'shift');
  assert.equal(leaveReason({ duty: off, continuous: true, busy: true }), null);
  assert.equal(leaveReason({ duty: off, continuous: true, walking: true }), null);
});

test('already resting citizens return only when on duty and continuous is enabled', () => {
  const now = 100000;
  const routine = new Routine({ now: () => now });
  routine.homeUntil = now + 5000;
  assert.equal(homeWaitMs(off, routine, now, true), 5000);
  assert.equal(homeWaitMs(on, routine, now, false), 5000);
  assert.equal(homeWaitMs(on, routine, now, true), 0);
  assert.equal(routine.atHome(now), false);
});

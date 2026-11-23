import assert from 'node:assert/strict';
import test from 'node:test';
import { GRID_SETTLE_STEPS, settleGrid } from '../src/racing/core/gridPreparation.ts';
import { COUNTDOWN, startLightNumber } from '../src/racing/race/startLights.ts';

test('the loading screen settles driven cars before rendering and leaves the race clock alone', () => {
  const calls = [];
  const vehicle = {
    fixedUpdate(input, dt) { calls.push(['drive', input.handbrake, dt]); },
    snapshot() { calls.push(['snapshot']); },
    render(alpha) { calls.push(['render', alpha]); },
  };
  const remote = {
    snapshot() { calls.push(['remote snapshot']); },
    render(alpha) { calls.push(['remote render', alpha]); },
  };
  const hold = { throttle: 0, brake: 0, steer: 0, handbrake: 1 };
  settleGrid([vehicle], [vehicle, remote], () => calls.push(['step']), hold, 1 / 60);
  assert.equal(calls.filter(([name]) => name === 'drive').length, GRID_SETTLE_STEPS);
  assert.equal(calls.filter(([name]) => name === 'step').length, GRID_SETTLE_STEPS);
  assert.equal(calls.filter(([name]) => name === 'remote snapshot').length, GRID_SETTLE_STEPS + 1);
  assert.equal(calls.some(([name]) => name === 'remote drive'), false);
  assert.deepEqual(calls.filter(([name]) => name.endsWith('render')), [['render', 1], ['remote render', 1]]);
  assert.deepEqual(calls.slice(0, 3), [['drive', 1, 1 / 60], ['step'], ['snapshot']]);
});

test('five-second countdown shows only the last three numbers', () => {
  assert.equal(COUNTDOWN, 5);
  assert.deepEqual([5, 4.1, 4, 3, 2, 1, 0.1].map(startLightNumber), ['', '', '3', '2', '1', '', '']);
});

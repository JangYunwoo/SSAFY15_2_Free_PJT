import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LicenseDriver } from '../license-driver.mjs';
import { createLicenseTest, stepLicenseTest } from '../../frontend/src/game/licenseTest.js';
import { simulateExam } from './license-network-simulation.mjs';

for (let bay = 0; bay < 3; bay++) test(`physical course, parking bay ${bay + 1}`, () => {
  const driver = new LicenseDriver();
  const s = createLicenseTest({ bay, events: [] });
  for (let i = 0; i < 9000 && s.status === 'running'; i++) {
    stepLicenseTest(s, driver.step(s, 0.02), 0.02);
    if (s.retry) { Object.assign(driver.car, s.retry.pose, { speed: 0 }); s.retry = null; }
  }
  assert.equal(s.status, 'passed', JSON.stringify({ reason: s.reason, mission: s.mission, car: driver.car, park: driver.park, waypoint: driver.waypoint, t: s.t, p: s.p }));
});
for (let seed = 1; seed <= 6; seed++) test(`accepted rounded poses and 500ms examiner delay, seed ${seed}`, () => {
  const { server } = simulateExam({ seed, bay: seed % 3 });
  assert.equal(server.status, 'passed', JSON.stringify({ reason: server.reason, mission: server.mission, t: server.t }));
});
test('novice mistakes are graded and improved control can pass the same exam', () => {
  assert.equal(simulateExam({ skill: .2 }).server.status, 'failed');
  assert.equal(simulateExam({ skill: 1 }).server.status, 'passed');
});

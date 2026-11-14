import { LicenseDriver } from '../license-driver.mjs';
import { createLicenseTest, stepLicenseTest, RETRY_POSES } from '../../frontend/src/game/licenseTest.js';

export function simulateExam({ bay = 0, seed = 1, skill = 1, skills = null, pollMs = 500 } = {}) {
  const server = createLicenseTest({ bay, seed });
  let visible = structuredClone(server), previous = null, appliedRetry = 0;
  const driver = new LicenseDriver({ skill, skills }), frames = [];
  for (let tick = 1; tick <= 1900 && server.status === 'running'; tick++) {
    for (let i = 0; i < 5; i++) driver.step(visible, 0.02);
    const c = { x: +driver.car.x.toFixed(2), z: +driver.car.z.toFixed(2), heading: +driver.car.heading.toFixed(3), driving: true };
    if (server.retry) {
      if (Math.hypot(c.x - server.retry.pose.x, c.z - server.retry.pose.z) < 0.35) { server.retry = null; previous = c; }
    } else if (previous) {
      const speed = Math.hypot(c.x - previous.x, c.z - previous.z) / .1 / .75;
      stepLicenseTest(server, { ...c, speed }, .1);
      frames.push([c.x, c.z, c.heading, speed, .1, server.mission, server.status, server.score, server.retries]);
      previous = c;
    } else previous = c;
    if (tick % Math.round(pollMs / 100) === 0) {
      visible = structuredClone(server);
      if (server.retry && server.retries > appliedRetry) {
        Object.assign(driver.car, server.retry.pose, { speed: 0 }); appliedRetry = server.retries;
      }
    }
  }
  return { server, frames };
}

import { readFileSync, writeFileSync } from 'node:fs';
import * as t from '../agents/license/exam.mjs';
import * as y from '../agents/license/course.mjs';
import { simulateExam } from '../agents/test/license-network-simulation.mjs';

const spec = { version: 'agent-license-v1', course: y.COURSE, courseLength: y.COURSE_LEN, roadWidth: y.ROAD_W,
  sWidth: y.S_W, sCurve: { start: y.COURSE[y.COURSE.findIndex(p => p[3] === 's') - 1][2], end: y.COURSE.findLast(p => p[3] === 's')[2] },
  fork: y.FORK, island: y.ISLAND, yard: y.YARD, cross: y.CROSS, parking: y.PARKING,
  start: t.START_POSE, startS: y.courseNearest(y.LINES.start.x, y.LINES.start.z).s, stopLines: t.STOP_LINES,
  landmarks: t.LANDMARKS, rules: t.RULES, passScore: t.PASS_SCORE, speedLimit: y.SPEED_LIMIT_KMH, eventSpots: t.EVENT_SPOTS };
const fixtures = [1, 2, 3].map((seed) => ({ name: `passed-${seed}`, expectedStatus: 'passed', seed, bay: seed % 3, events: t.planLicenseEvents(seed),
  frames: simulateExam({ seed, bay: seed % 3 }).frames.map((row) => row.map((x) => typeof x === 'number' ? +x.toFixed(8) : x)) }));
for (const kind of ['red-light', 'parking-missed', 'speeding', 'off-course']) {
  const seed = 1, bay = 1, state = t.createLicenseTest({ seed, bay }), frames = [];
  const source = kind === 'off-course' ? Array.from({ length: 40 }, () => [49.5, -98.1, Math.PI, 0, .1]) : simulateExam({ seed, bay }).frames;
  for (const row of source) {
    let [x, z, heading, speed, dt] = row;
    if (kind === 'red-light' && state.mission === 1 && t.courseProgress(x, z) > t.STOP_LINES.light.p - 1) {
      const point = t.coursePoint(t.STOP_LINES.light.p + .7); x = point.x; z = point.z;
    }
    if (kind === 'parking-missed' && state.mission === 2) { const point = t.coursePoint(t.LANDMARKS.parkEnd + 2.2); x = point.x; z = point.z; }
    if (kind === 'speeding' && state.mission === 4) speed = 4;
    t.stepLicenseTest(state, { x, z, heading, speed, driving: true }, dt);
    frames.push([x, z, heading, speed, dt, state.mission, state.status, state.score, state.retries]);
    if (state.status !== 'running' || state.retry) break;
  }
  if (state.status === 'passed' || state.status === 'running' && !state.retry) throw new Error(`Failure scenario did not trigger: ${kind}`);
  fixtures.push({ name: kind, expectedStatus: state.status, seed, bay, events: t.planLicenseEvents(seed), frames });
}
for (const [path, content] of [
  ['../shared/license-exam.json', JSON.stringify(spec, null, 2) + '\n'],
  ['../backend/src/test/resources/driving/player-parity.json', JSON.stringify(fixtures)],
]) {
  const url = new URL(path, import.meta.url);
  if (process.argv.includes('--check')) {
    if (readFileSync(url, 'utf8').replaceAll('\r\n', '\n') !== content) throw new Error(`Stale examiner contract: ${path}`);
  } else writeFileSync(url, content);
}
console.log(process.argv.includes('--check') ? 'Exam contracts current' : 'Exam contracts generated');

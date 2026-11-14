import { LicenseDriver } from './license-driver.mjs';
import { START_POSE, RETRY_POSES } from './license/exam.mjs';

export async function runLicenseExam(o, note = () => {}) {
  const badge = o.licenseBadgeGeneration = (o.licenseBadgeGeneration ?? 0) + 1;
  const profile = await o.api('GET', '/api/v1/agent/driving/profile').catch(() => null);
  if (!profile?.ok) return { ok: false, failure: 'NETWORK', summary: '면허 진행 조회 실패' };
  if (profile.json.licensed) return { skipped: true, summary: '이미 면허를 취득했어요' };
  if (Date.parse(profile.json.nextAttemptAt) > o.now()) return { skipped: true, summary: '다른 생활을 하며 다음 응시를 준비해요' };
  o.status(profile.json.attempts > 0 ? 'license_retry' : 'license_training');
  if (!(await o.travel(START_POSE, 'story:license'))) { o.status(''); return { ok: false, failure: 'TRAVEL_FAILED', summary: '면허시험장 이동 실패' }; }
  // Last steps are on foot; only pre-start placement may reset the vehicle pose.
  if (!(await o.life.walkAndWait(START_POSE, 'license:line', { drive: false, straightMax: 8 }))) { o.status(''); return { ok: false, failure: 'TRAVEL_FAILED', summary: '출발선 도착 실패' }; }
  const w = o.life.wander;
  if (o.life.isPassenger?.()) return { ok: false, failure: 'TRAVEL_FAILED', summary: '동승 중에는 응시할 수 없어요' };
  const start = await o.api('POST', '/api/v1/agent/driving/tests').catch(() => null);
  if (!start?.ok || !start.json?.attemptId) { o.status(''); return { ok: false, failure: 'SERVER_ERROR', summary: '면허 시험 시작 실패' }; }
  const id = start.json.attemptId, config = start.json.exam;
  const driver = new LicenseDriver({ skills: start.json.profile ?? profile.json });
  let local = config, appliedRetry = 0;
  let ended = false, passed = false, result = null;
  Object.assign(w, { x: START_POSE.x, z: START_POSE.z, yaw: START_POSE.heading, driving: true, examRental: true, path: null, anim: null });
  o.life.phase = 'off';
  w.externalDrive = (dt) => {
    if (dt > 0 && !ended) {
      // The runner's 100ms transport tick integrates physics in small substeps.
      for (let remaining = Math.min(dt, 0.15); remaining > 1e-6; remaining -= 0.02) {
        const step = Math.min(0.02, remaining);
        driver.step(local, step);
      }
    }
    const c = driver.car; w.x = c.x; w.z = c.z; w.yaw = c.heading; w.driving = true;
    return { x: +c.x.toFixed(2), y: w.grid?.heightAt(c.x, c.z) ?? 0, z: +c.z.toFixed(2), yaw: +c.heading.toFixed(3), a: 'sit',
      car: { x: +c.x.toFixed(2), z: +c.z.toFixed(2), h: +c.heading.toFixed(3), d: true } };
  };
  o.status('license_testing');
  const deadline = o.now() + 200_000;
  try {
    while (!o.stopped() && !o.life.stopped && o.now() < deadline) {
      await o.sleep(500);
      const response = await o.api('GET', `/api/v1/agent/driving/tests/${id}`).catch(() => null);
      if (!response?.ok || !response.json?.exam) continue;
      const server = response.json.exam;
      if (server.status === 'running') {
        if (server.retry && server.retries > appliedRetry) {
          Object.assign(driver.car, RETRY_POSES[server.mission === 0 ? 'stop' : 'light'], { speed: 0 });
          appliedRetry = server.retries;
        }
        local = server;
      } else if (!response.json.committed) {
        ended = true; // stop while the server commits the result
      } else if (response.json.committed) {
        ended = true; passed = server.status === 'passed'; result = server;
        note('license.result', passed ? 'ok' : server.status, { detail: { score: server.score, reason: server.reason } });
        return passed ? { summary: '운전면허 합격', count: 1 }
          : { ok: false, failure: server.status === 'failed' ? 'GAME_FAILED' : 'NETWORK', summary: `면허 시험 ${server.status === 'failed' ? '불합격' : '중단'} (${server.reason ?? ''})` };
      }
    }
    return { ok: false, failure: 'NETWORK', summary: '면허 시험 연결 중단' };
  } finally {
    ended = true;
    if (!result) await o.api('DELETE', `/api/v1/agent/driving/tests/${id}`).catch(() => null);
    w.externalDrive = null; w.driving = false; w.examRental = false; w.carOff = true;
    w.path = null; w.destination = null; w.anim = null; w.rest = 3;
    await o.life.syncPlace?.();
    o.status(passed ? 'license_done' : result?.status === 'failed' ? 'license_failed' : '');
    if (passed || result?.status === 'failed') setTimeout(() => { if (o.licenseBadgeGeneration === badge) o.status(''); }, 60_000).unref?.();
  }
}

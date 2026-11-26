// 접속 폭주 (Spike): N명이 짧은 시간에 한꺼번에 로그인하고 첫 화면에 필요한 것을 받는다.
// 실행: performance/run/k6.sh api-spike <s50|s100|s200> <label>
//
// 한 사람의 흐름 (화면이 켜질 때 부르는 것 — frontend/src/api/*.js):
//   로그인(bcrypt) → /me → /worlds → /quests → /me/main-story → /customization/items(~92KB)
//   → /vehicle-models(~147KB) → /npcs/plan(~276KB) → /properties → /me/wallet
// 로그인은 서버가 비밀번호를 bcrypt 로 확인하므로 CPU 를 쓴다. 평소 부하(api-load.js)는 로그인을 setup 에서 미리 끝내서 이 비용이 안 보인다.
//
// RAMP 초 안에 모두 시작한다 (기본 5초). 한 사람이 흐름을 ROUNDS 번 반복한다 (기본 3번, 사이에 2~4초 쉼).
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';
import exec from 'k6/execution';
import { BASE_URL, intEnv } from '../lib/config.js';
import { login, authed } from '../lib/auth.js';
import { summaryTrendStats, writeSummary } from '../lib/summary.js';

const SIZES = { s20: 20, s50: 50, s100: 100, s200: 200 };
const NAME = __ENV.TEST_PROFILE || 's50';
const USERS = intEnv('USERS', SIZES[NAME] || 50);
const RAMP = intEnv('RAMP', 5);
const ROUNDS = intEnv('ROUNDS', 3);

const FLOW = [
  ['me', '/api/v1/me'],
  ['worlds', '/api/v1/worlds'],
  ['quests', '/api/v1/quests'],
  ['me.mainStory', '/api/v1/me/main-story'],
  ['customization.items', '/api/v1/customization/items'],
  ['vehicleModels', '/api/v1/vehicle-models'],
  ['npcs.plan', '/api/v1/npcs/plan'],
  ['properties', '/api/v1/properties'],
  ['me.wallet', '/api/v1/me/wallet'],
];
const entryMs = new Trend('entry_flow_ms'); // 로그인부터 첫 화면 자료를 다 받을 때까지
const entryOk = new Rate('entry_ok');

const thresholds = {
  http_req_failed: [{ threshold: 'rate<0.01' }, { threshold: 'rate<0.25', abortOnFail: true, delayAbortEval: '20s' }],
  entry_ok: ['rate>0.99'],
  'http_req_duration{name:auth.login}': ['p(95)<1000'],
  'http_reqs{name:auth.login}': ['count>=0'],
};
for (const [n] of FLOW) {
  thresholds[`http_req_duration{name:${n}}`] = ['p(95)<500'];
  thresholds[`http_reqs{name:${n}}`] = ['count>=0'];
}

export const options = {
  scenarios: { spike: { executor: 'per-vu-iterations', vus: USERS, iterations: ROUNDS, maxDuration: '5m' } },
  thresholds,
  summaryTrendStats,
};

export default function () {
  if (exec.vu.iterationInScenario === 0) sleep(((exec.vu.idInTest - 1) / USERS) * RAMP);
  const started = Date.now();
  const { res, cookie } = login(exec.vu.idInTest, 'auth.login');
  let ok = check(res, { '로그인 200': (r) => r.status === 200 }) && !!cookie;
  if (ok) {
    for (const [name, path] of FLOW) {
      const r = http.get(BASE_URL + path, { headers: authed(cookie), tags: { name }, timeout: '30s' });
      ok = check(r, { '조회 200': (x) => x.status === 200 }) && ok;
    }
  }
  entryOk.add(ok);
  if (ok) entryMs.add(Date.now() - started);
  sleep(2 + Math.random() * 2);
}

export function handleSummary(data) {
  return writeSummary(data, {
    scenario: 'api-spike', profile: NAME, users: USERS, rampSeconds: RAMP, rounds: ROUNDS, baseUrl: BASE_URL,
    label: __ENV.TEST_LABEL || '', startedAt: __ENV.TEST_STARTED_AT || '',
  });
}

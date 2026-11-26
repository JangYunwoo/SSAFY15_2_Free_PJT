// HTTP API 부하 (세션 쿠키 인증). 실행: performance/run/k6.sh api-load <profile> <label>
//
// 가상 사용자 한 명 = 한 계정. 한 번의 반복(iteration)은 아래 중 하나를 하고 생각 시간(THINK_MIN~MAX 초)만큼 쉰다.
//   가벼운 조회 70% · 무거운 목록 조회 20% · 코인이 움직이는 쓰기 10%   (실측 사용 비율이 없어 세운 가설)
// 경로 · 요청 모양은 컨트롤러 코드와 로컬 서버 응답으로 확인한 것만 쓴다 (reports/architecture-analysis.md).
//
// RPS = 초당 HTTP 요청 수 (http_reqs).
// TPS = 초당 성공한 경제 거래 수 (biz_tx): 카페 주문 1건 또는 옷 구매 1건이 201/200 으로 끝나 코인 원장에 기록된 것.
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Rate } from 'k6/metrics';
import exec from 'k6/execution';
import { BASE_URL, numEnv } from '../lib/config.js';
import { loginAll, authed, jsonAuthed } from '../lib/auth.js';
import { profile } from '../lib/profiles.js';
import { summaryTrendStats, writeSummary } from '../lib/summary.js';

const P = profile();
const THINK_MIN = numEnv('THINK_MIN', 0.5);
const THINK_MAX = numEnv('THINK_MAX', 1.5);

// [이름, 경로, 가중치]
const LIGHT = [
  ['me', '/api/v1/me', 10],
  ['me.wallet', '/api/v1/me/wallet', 10],
  ['me.inventory', '/api/v1/me/inventory', 8],
  ['me.profile', '/api/v1/me/profile', 4],
  ['me.properties', '/api/v1/me/properties', 5],
  ['me.attendance', '/api/v1/me/attendance', 3],
  ['me.coinTransactions', '/api/v1/me/coin-transactions', 4],
  ['me.netWorth', '/api/v1/me/net-worth', 3],
  ['me.upkeep', '/api/v1/me/upkeep', 3],
  ['me.mail', '/api/v1/me/mail', 3],
  ['me.mainStory', '/api/v1/me/main-story', 5],
  ['worlds', '/api/v1/worlds', 3],
  ['loans', '/api/v1/loans', 2],
  ['lottery', '/api/v1/lottery', 2],
  ['market.listings', '/api/v1/market/listings', 3],
  ['propertyMarket.summary', '/api/v1/property-market/summary', 2],
];
// 응답이 큰 목록 (로컬 실측 크기)
const HEAVY = [
  ['quests', '/api/v1/quests', 6], // ~20KB
  ['properties', '/api/v1/properties', 5], // ~13KB
  ['customization.items', '/api/v1/customization/items', 4], // ~92KB
  ['vehicleModels', '/api/v1/vehicle-models', 3], // ~147KB
  ['npcs.plan', '/api/v1/npcs/plan', 2], // ~276KB
];
const WRITES = ['cafe.order', 'shop.purchase'];
const NAMES = [...LIGHT, ...HEAVY].map((e) => e[0]).concat(WRITES);

const bizOk = new Rate('biz_ok');
const bizTx = new Counter('biz_tx');
const rateLimited = new Counter('rate_limited_429');

// 엔드포인트별 지표가 요약에 따로 나오도록 이름마다 기준을 건다 (평균에 느린 곳이 가려지지 않게)
const thresholds = {
  // 중단 조건: 실패율이 10% 를 넘으면 30초 뒤 멈춘다 (서버를 계속 때리지 않게)
  http_req_failed: [{ threshold: 'rate<0.01' }, { threshold: 'rate<0.10', abortOnFail: true, delayAbortEval: '30s' }],
  http_req_duration: ['p(95)<500'],
  biz_ok: ['rate>0.99'],
};
for (const n of NAMES) {
  thresholds[`http_req_duration{name:${n}}`] = ['p(95)<500'];
  thresholds[`http_reqs{name:${n}}`] = ['count>=0'];
}

export const options = {
  scenarios: { api: { executor: 'ramping-vus', startVUs: 0, stages: P.stages, gracefulRampDown: '10s' } },
  thresholds,
  summaryTrendStats,
  setupTimeout: '5m',
};

function pick(list) {
  let total = 0;
  for (const e of list) total += e[2];
  let r = Math.random() * total;
  for (const e of list) {
    r -= e[2];
    if (r <= 0) return e;
  }
  return list[list.length - 1];
}

export function setup() {
  return { cookies: loginAll(P.maxVus) };
}

function read(cookie, [name, path]) {
  const res = http.get(BASE_URL + path, { headers: authed(cookie), tags: { name }, timeout: '30s' });
  if (res.status === 429) rateLimited.add(1);
  bizOk.add(check(res, { '조회 200': (r) => r.status === 200 }));
}

function write(cookie) {
  // 멱등 키는 요청마다 새로 (같은 키 재전송은 economy-concurrency.js 에서 따로 본다)
  const key = `k6-${exec.vu.idInTest}-${exec.vu.iterationInScenario}-${Date.now()}`;
  const cafe = Math.random() < 0.8;
  const res = cafe
    ? http.post(`${BASE_URL}/api/v1/cafe-orders`, JSON.stringify({ menu: 'americano' }),
      { headers: jsonAuthed(cookie, { 'Idempotency-Key': key }), tags: { name: 'cafe.order' }, timeout: '30s' })
    : http.post(`${BASE_URL}/api/v1/me/customization/purchases`, JSON.stringify({ itemId: 'hoodie_yellow', count: 1 }),
      { headers: jsonAuthed(cookie, { 'Idempotency-Key': key }), tags: { name: 'shop.purchase' }, timeout: '30s' });
  if (res.status === 429) rateLimited.add(1);
  const ok = check(res, { '거래 성공(200/201)': (r) => r.status === 200 || r.status === 201 });
  bizOk.add(ok);
  if (ok) bizTx.add(1);
}

export default function (data) {
  const cookie = data.cookies[(exec.vu.idInTest - 1) % data.cookies.length];
  const r = Math.random();
  if (r < 0.7) read(cookie, pick(LIGHT));
  else if (r < 0.9) read(cookie, pick(HEAVY));
  else write(cookie);
  if (THINK_MAX > 0) sleep(THINK_MIN + Math.random() * (THINK_MAX - THINK_MIN));
}

export function handleSummary(data) {
  return writeSummary(data, {
    scenario: 'api-load',
    profile: P.name,
    maxVus: P.maxVus,
    stages: P.stages,
    thinkSeconds: [THINK_MIN, THINK_MAX],
    mix: { light: 0.7, heavy: 0.2, write: 0.1 },
    baseUrl: BASE_URL,
    env: __ENV.TEST_ENV || 'local',
    label: __ENV.TEST_LABEL || '',
    startedAt: __ENV.TEST_STARTED_AT || '',
  });
}

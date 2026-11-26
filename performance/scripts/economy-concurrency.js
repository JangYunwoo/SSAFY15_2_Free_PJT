// 경제 동시성 · 정합성 (처리량이 아니라 "맞는가"를 본다). 실행: performance/run/economy.sh <label>
//
// A. 같은 매물을 여러 명이 동시에 산다        POST /api/v1/property-parcels/{parcelId}/purchase (Idempotency-Key)
//      기대: 성공 201 은 정확히 1명, 나머지는 정해진 거절(409 등), 5xx 없음
// B. 한 사람이 같은 멱등 키로 동시에 여러 번 (더블 클릭)   POST /api/v1/cafe-orders
//      기대: 모두 같은 operationId 를 돌려받고, 코인은 한 번만(45) 빠짐
// C. 한 사람이 서로 다른 키로 동시에 여러 번      POST /api/v1/cafe-orders
//      기대: 성공한 건수 × 45 만큼 정확히 빠짐 (Lost Update 없음), 잔액이 음수가 되지 않음
// D. 잔액이 모자란 사람이 동시에 여러 번 산다     (run/economy.sh 가 미리 잔액을 100 으로 맞춘 계정)
//      기대: 100 / 45 = 2건만 성공, 나머지 422, 잔액 음수 없음
//
// HTTP 응답만 보지 않는다 — 끝난 뒤 run/economy.sh 가 DB(소유자 · 원장 합계 · 음수 잔액)를 직접 확인한다.
import http from 'k6/http';
import { check } from 'k6';
import { Counter } from 'k6/metrics';
import { BASE_URL, intEnv } from '../lib/config.js';
import { loginAll, authed, jsonAuthed } from '../lib/auth.js';
import { summaryTrendStats, writeSummary } from '../lib/summary.js';

const BUYERS = intEnv('BUYERS', 30); // A: 같은 매물에 달려드는 사람 수 (계정 1..BUYERS)
const BURST = intEnv('BURST', 20); // B · C · D: 한 사람이 동시에 보내는 요청 수
const RUN = __ENV.TEST_LABEL || `run-${Date.now()}`;
const PRICE = 45; // 아메리카노 (mvp/CafeService.java)

const result = new Counter('eco_result');
const violations = new Counter('eco_violations');

export const options = {
  scenarios: { once: { executor: 'shared-iterations', vus: 1, iterations: 1, maxDuration: '3m' } },
  thresholds: { eco_violations: ['count==0'], checks: ['rate==1'] },
  summaryTrendStats,
  setupTimeout: '5m',
};

export function setup() {
  // 계정: 1..BUYERS = 매물 구매자, BUYERS+1 = B, BUYERS+2 = C, BUYERS+3 = D(잔액 100)
  return { cookies: loginAll(BUYERS + 3) };
}

const wallet = (cookie) => http.get(`${BASE_URL}/api/v1/me/wallet`, { headers: authed(cookie), tags: { name: 'me.wallet' } }).json('coinBalance');
const tally = (responses) => {
  const by = {};
  for (const r of responses) by[r.status] = (by[r.status] || 0) + 1;
  return by;
};
const cafe = (cookie, key) => ({
  method: 'POST', url: `${BASE_URL}/api/v1/cafe-orders`, body: JSON.stringify({ menu: 'americano' }),
  params: { headers: jsonAuthed(cookie, { 'Idempotency-Key': key }), tags: { name: 'cafe.order' }, timeout: '30s' },
});
function expect(name, ok, detail) {
  if (!check(null, { [name]: () => ok })) {
    violations.add(1, { rule: name });
    console.error(`위반: ${name} — ${detail}`);
  }
}

export default function ({ cookies }) {
  // ---------- A. 같은 매물 동시 구매 ----------
  const list = http.get(`${BASE_URL}/api/v1/properties`, { headers: authed(cookies[0]), tags: { name: 'properties' } }).json('items');
  const parcel = list.find((p) => p.status === 'AVAILABLE');
  if (!parcel) throw new Error('살 수 있는 매물이 없다. 측정 DB 를 새로 만들어라 (start-server.sh)');
  const before = cookies.slice(0, BUYERS).map(wallet);
  const buys = http.batch(cookies.slice(0, BUYERS).map((cookie, i) => ({
    method: 'POST', url: `${BASE_URL}/api/v1/property-parcels/${parcel.parcelId}/purchase`, body: null,
    params: { headers: authed(cookie, { 'Idempotency-Key': `${RUN}-buy-${i}` }), tags: { name: 'property.purchase' }, timeout: '30s' },
  })));
  const a = tally(buys);
  for (const [s, n] of Object.entries(a)) result.add(n, { test: 'A', status: s });
  const after = cookies.slice(0, BUYERS).map(wallet);
  const charged = after.map((v, i) => before[i] - v);
  const winners = buys.filter((r) => r.status === 201).length;
  const codes = {};
  for (const r of buys) if (r.status !== 201) { const c = `${r.status} ${r.json('code')}`; codes[c] = (codes[c] || 0) + 1; }
  console.log(`A 매물 ${parcel.parcelCode}(${parcel.price}) · ${BUYERS}명 동시 → ${JSON.stringify(a)} 거절 사유 ${JSON.stringify(codes)}`);
  expect('A 성공은 정확히 1명', winners === 1, `성공 ${winners}`);
  expect('A 5xx 없음', !buys.some((r) => r.status >= 500 || r.status === 0), JSON.stringify(a));
  expect('A 돈은 산 사람 1명에게서만 매물값만큼', charged.filter((c) => c !== 0).length === 1 && charged.reduce((x, y) => x + y, 0) === parcel.price, JSON.stringify(charged.filter((c) => c !== 0)));

  // ---------- B. 같은 멱등 키 동시 재전송 ----------
  const cb = cookies[BUYERS];
  const b0 = wallet(cb);
  const same = http.batch(Array.from({ length: BURST }, () => cafe(cb, `${RUN}-same`)));
  const b1 = wallet(cb);
  const ops = new Set(same.filter((r) => r.status === 201).map((r) => r.json('operationId')));
  const tb = tally(same);
  for (const [s, n] of Object.entries(tb)) result.add(n, { test: 'B', status: s });
  console.log(`B 같은 키 ${BURST}번 동시 → ${JSON.stringify(tb)} · operationId ${ops.size}종 · 차감 ${b0 - b1}`);
  expect('B 코인은 한 번만 빠짐', b0 - b1 === PRICE, `차감 ${b0 - b1}`);
  expect('B operationId 는 하나', ops.size === 1, `${ops.size}종`);
  expect('B 5xx 없음', !same.some((r) => r.status >= 500 || r.status === 0), JSON.stringify(tb));

  // ---------- C. 서로 다른 키 동시 ----------
  const cc = cookies[BUYERS + 1];
  const c0 = wallet(cc);
  const diff = http.batch(Array.from({ length: BURST }, (_, i) => cafe(cc, `${RUN}-diff-${i}`)));
  const c1 = wallet(cc);
  const okC = diff.filter((r) => r.status === 201).length;
  const tc = tally(diff);
  for (const [s, n] of Object.entries(tc)) result.add(n, { test: 'C', status: s });
  console.log(`C 다른 키 ${BURST}번 동시 → ${JSON.stringify(tc)} · 차감 ${c0 - c1} (기대 ${okC * PRICE})`);
  expect('C 성공 건수만큼 정확히 빠짐', c0 - c1 === okC * PRICE, `차감 ${c0 - c1} · 성공 ${okC}`);
  expect('C 5xx 없음', !diff.some((r) => r.status >= 500 || r.status === 0), JSON.stringify(tc));

  // ---------- D. 잔액 부족 동시 ----------
  const cd = cookies[BUYERS + 2];
  const d0 = wallet(cd);
  const poor = http.batch(Array.from({ length: BURST }, (_, i) => cafe(cd, `${RUN}-poor-${i}`)));
  const d1 = wallet(cd);
  const okD = poor.filter((r) => r.status === 201).length;
  const td = tally(poor);
  for (const [s, n] of Object.entries(td)) result.add(n, { test: 'D', status: s });
  console.log(`D 잔액 ${d0} 으로 ${BURST}번 동시 → ${JSON.stringify(td)} · 남은 잔액 ${d1}`);
  expect('D 살 수 있는 만큼만 성공', okD === Math.floor(d0 / PRICE), `성공 ${okD} · 기대 ${Math.floor(d0 / PRICE)}`);
  expect('D 잔액이 음수가 아님', d1 >= 0 && d1 === d0 - okD * PRICE, `잔액 ${d1}`);
  expect('D 5xx 없음', !poor.some((r) => r.status >= 500 || r.status === 0), JSON.stringify(td));
}

export function handleSummary(data) {
  return writeSummary(data, {
    scenario: 'economy-concurrency', profile: 'once', buyers: BUYERS, burst: BURST, baseUrl: BASE_URL,
    label: __ENV.TEST_LABEL || '', startedAt: __ENV.TEST_STARTED_AT || '',
  });
}

// Smoke: 1명 · 30초. 서버가 떠 있고 로그인 · 대표 조회 · 쓰기 1건 · 섬 WebSocket 입장이 되는지 본다.
// 여기서 실패하면 부하 단계로 가지 않는다. 실행: performance/run/k6.sh smoke smoke <label>
import http from 'k6/http';
import { check, sleep } from 'k6';
import { WebSocket } from 'k6/websockets';
import { Rate } from 'k6/metrics';
import { BASE_URL, WS_URL, WS_ORIGIN } from '../lib/config.js';
import { login, authed, jsonAuthed } from '../lib/auth.js';
import { summaryTrendStats, writeSummary } from '../lib/summary.js';

const wsWelcome = new Rate('ws_welcome');
export const options = {
  vus: 1,
  duration: '30s',
  summaryTrendStats,
  thresholds: { checks: ['rate==1'], http_req_failed: ['rate==0'], ws_welcome: ['rate==1'] },
};

export function setup() {
  const health = http.get(`${BASE_URL}/actuator/health`, { tags: { name: 'health' } });
  if (health.status !== 200) throw new Error(`서버가 준비되지 않았다 (${health.status})`);
  const { cookie } = login(1, 'auth.login');
  if (!cookie) throw new Error('테스트 계정 로그인 실패. run/seed.sh 를 먼저 돌려라');
  return { cookie };
}

const READS = [['me', '/api/v1/me'], ['worlds', '/api/v1/worlds'], ['quests', '/api/v1/quests'], ['properties', '/api/v1/properties'], ['me.wallet', '/api/v1/me/wallet']];

export default function ({ cookie }) {
  for (const [name, path] of READS) {
    const res = http.get(BASE_URL + path, { headers: authed(cookie), tags: { name } });
    check(res, { [`${name} 200`]: (r) => r.status === 200 });
  }
  const order = http.post(`${BASE_URL}/api/v1/cafe-orders`, JSON.stringify({ menu: 'americano' }),
    { headers: jsonAuthed(cookie, { 'Idempotency-Key': `smoke-${__ITER}-${Date.now()}` }), tags: { name: 'cafe.order' } });
  check(order, { '카페 주문 201': (r) => r.status === 201, '잔액이 내려옴': (r) => typeof r.json('coinBalance') === 'number' });

  if (__ITER === 0) {
    const ws = new WebSocket(`${WS_URL}/ws/island`, null, { headers: { Cookie: cookie, Origin: WS_ORIGIN } });
    let welcomed = false;
    ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', v: 4, name: 'smoke', look: {}, x: 0, y: 0, z: 0, yaw: 0, a: 'idle', pl: 'world' }));
    ws.onmessage = (e) => {
      if (typeof e.data !== 'string') return;
      const m = JSON.parse(e.data);
      if (m.t === 'welcome') {
        welcomed = true;
        ws.send(JSON.stringify({ t: 'bye' }));
        ws.close();
      }
    };
    ws.onclose = () => wsWelcome.add(welcomed);
    ws.onerror = () => {};
    setTimeout(() => {
      try { ws.close(); } catch (_) { /* 이미 닫힘 */ }
    }, 5000);
  }
  sleep(1);
}

export function handleSummary(data) {
  return writeSummary(data, {
    scenario: 'smoke', profile: 'smoke', maxVus: 1, baseUrl: BASE_URL,
    label: __ENV.TEST_LABEL || '', startedAt: __ENV.TEST_STARTED_AT || '',
  });
}

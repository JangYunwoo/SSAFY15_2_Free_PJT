import test from 'node:test';
import assert from 'node:assert/strict';
import { adminApi } from '../admin/adminApi.js';
import { clampDays, evidenceText, pct, ratioLevel, verdictLabel, ECONOMY_TABS } from '../admin/economyMetrics.js';

// 관리자 경제 지표 (13번 8장): 화면 버튼이 부르는 API 주소 · 도움 함수

function recorder(reply = {}) {
  const calls = [];
  const fake = (method, path, body) => { calls.push({ method, path, body }); return Promise.resolve(reply); };
  return { calls, api: adminApi(fake, () => 'key-1') };
}

test('경제 지표 API 주소: 쿼리는 넣은 것만, 확인함 · 다시 계산은 사유를 본문에', async () => {
  const { calls, api } = recorder();
  await api.economyFlows(14);
  await api.economyFlows(7, 'FISH_SALE');
  await api.economyDistribution();
  await api.economyPurchaseTimes();
  await api.economyAnomalies({ days: 7, status: 'open', limit: 200 });
  await api.ackEconomyAnomaly('a/b', '테스트 계정');
  await api.economyLedgerCheck(100);
  await api.rebuildEconomySnapshot(null, '다시 계산');
  await api.rebuildEconomySnapshot('2026-10-30', '다시 계산');
  assert.deepEqual(calls.map((c) => `${c.method} ${c.path}`), [
    'GET /admin/economy/flows?days=14',
    'GET /admin/economy/flows?days=7&source=FISH_SALE',
    'GET /admin/economy/distribution',
    'GET /admin/economy/purchase-times',
    'GET /admin/economy/anomalies?days=7&status=open&limit=200',
    'POST /admin/economy/anomalies/a%2Fb/ack',
    'GET /admin/economy/ledger-check?limit=100',
    'POST /admin/economy/snapshots/rebuild',
    'POST /admin/economy/snapshots/rebuild',
  ]);
  assert.deepEqual(calls[5].body, { reason: '테스트 계정' });
  assert.deepEqual(calls[7].body, { reason: '다시 계산' });
  assert.deepEqual(calls[8].body, { day: '2026-10-30', reason: '다시 계산' });
});

test('도움 함수: 기간 자르기 · 비율 경고 · 판정 글 · 근거 요약', () => {
  assert.equal(clampDays(0), 1);
  assert.equal(clampDays(500), 90);
  assert.equal(clampDays('x', 14), 14);
  assert.equal(ratioLevel(null), '');
  assert.equal(ratioLevel(1.0), 'ops-ok');
  assert.equal(ratioLevel(1.3), 'ops-warn');
  assert.equal(ratioLevel(4.67), 'ops-critical');
  assert.deepEqual(verdictLabel('FAST'), ['빠름', 'ops-warn']);
  assert.equal(pct(0.1234), '12.3%');
  assert.match(evidenceText('CAP_FAST_GAME', { cap: 3000, minutes: 29, windowMinutes: 30 }), /29분/);
  assert.match(evidenceText('LEDGER_MISMATCH', { gap: 500 }), /500냥/);
  assert.equal(ECONOMY_TABS.length, 5);
});

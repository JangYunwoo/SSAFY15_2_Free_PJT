import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { retentionSummary, verdict, compare, pct, addDays, RETENTION_GOAL } from '../admin/retention.js';
import { TABS } from '../admin/adminNav.js';

// 다시 온 사람 (리텐션): 하루 지표의 D1 · D7 을 가입 수로 가중 평균, 개선 전 · 후 비교

test('가중 평균: 가입이 많은 날이 더 크게 반영되고, 아직 못 센 날(null)은 빼고 센다', () => {
  const s = retentionSummary([
    { day: '2026-10-01', newSignups: 10, d1Retention: 0.5, d7Retention: 0.2 },
    { day: '2026-10-02', newSignups: 30, d1Retention: 0.3, d7Retention: null },
    { day: '2026-10-03', newSignups: 0, d1Retention: null, d7Retention: null },
  ]);
  assert.equal(s.signups, 40);
  assert.equal(Math.round(s.d1 * 1000) / 1000, 0.35); // (5 + 9) / 40
  assert.equal(s.d7, 0.2);
  assert.equal(s.d1Days, 2);
  assert.equal(s.d7Days, 1);
  assert.deepEqual(retentionSummary([]), { signups: 0, d1: null, d7: null, d1Days: 0, d7Days: 0 });
});

test('판정: 목표 이상 좋아요 · 60% 이상 조금 낮아요 · 그 아래 낮아요 · 못 셈', () => {
  assert.equal(verdict(0.45, RETENTION_GOAL.d1).tone, 'good');
  assert.equal(verdict(0.3, RETENTION_GOAL.d1).tone, 'warn');
  assert.equal(verdict(0.1, RETENTION_GOAL.d1).tone, 'bad');
  assert.equal(verdict(null, RETENTION_GOAL.d1).tone, 'muted');
});

test('전후 비교: 차이를 %p 로, 한쪽이 없으면 null', () => {
  assert.deepEqual(compare({ d1: 0.3, d7: null }, { d1: 0.42, d7: 0.2 }), { d1: 12, d7: null });
  assert.equal(pct(0.1234), '12.3%');
  assert.equal(pct(null), '-');
  assert.equal(addDays('2026-10-31', 1), '2026-11-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
});

test('메뉴 분석 묶음에 다시 온 사람 탭이 있고 하루 지표 API 를 쓴다', () => {
  assert.ok(TABS.some(([id, label]) => id === 'retention' && label === '다시 온 사람'));
  const view = readFileSync(new URL('../admin/Retention.jsx', import.meta.url), 'utf8');
  assert.match(view, /api\.daily\(/);
});

test('구글 애널리틱스 숫자도 다시 온 사람 탭에서 바로 본다 (연결 전이면 안내)', () => {
  const view = readFileSync(new URL('../admin/Retention.jsx', import.meta.url), 'utf8');
  assert.match(view, /<Ga4Summary \/>/);
  const ga = readFileSync(new URL('../admin/Ga4Summary.jsx', import.meta.url), 'utf8');
  assert.match(ga, /\/admin\/ga4\/summary\?days=/);
  assert.match(ga, /!data\.enabled && <p className="muted">\{data\.message\}<\/p>/);
});

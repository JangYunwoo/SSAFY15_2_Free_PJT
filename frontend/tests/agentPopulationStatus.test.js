import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { failureLabel, fillResultText, populationStatusText } from '../admin/agentPopulationStatus.js';

// 에이전트 수 채우기 상태: 목표 · 카드 · 접속 · 최근 성공/실패 · 마지막 실패 이유를 보인다

test('상태 줄: 목표 · 카드 · 접속, 최근 24시간 만듦/실패, 마지막 실패 이유', () => {
  const t = populationStatusText({
    target: 50, cards: 47, online: 12,
    recent: { windowHours: 24, created: 7, failed: 3, retried: 2 },
    lastRun: { at: '2026-11-07T06:00:00Z' },
    lastFailure: { at: '2026-11-07T05:50:00Z', code: 'DB_ERROR', reason: 'DB 저장 · 조회 오류 (CannotGetJdbcConnectionException)' },
  });
  assert.equal(t.summary, '목표 50명 · 카드 47장 · 지금 접속 12명');
  assert.match(t.recent, /만듦 7 · 실패 3 · 닉네임 다시 뽑기 2/);
  assert.match(t.lastFailure, /DB 오류: DB 저장 · 조회 오류/);
  assert.equal(t.failedRecently, true);
});

test('기록이 없거나 불러오기 실패도 그대로 보인다', () => {
  const empty = populationStatusText({ target: 50, cards: 0, online: 0, recent: { windowHours: 24, created: 0, failed: 0 }, lastRun: null, lastFailure: null });
  assert.match(empty.recent, /아직 실행 기록 없음/);
  assert.equal(empty.lastFailure, null);
  assert.equal(empty.failedRecently, false);
  assert.match(populationStatusText({ error: '권한 없음' }).summary, /권한 없음/);
  assert.match(populationStatusText(null).summary, /못 불러왔어요/);
});

test('[지금 채우기] 결과: 만든 수와 실패를 종류별로, 실패가 있으면 숨기지 않는다', () => {
  assert.equal(fillResultText({ created: 0, failed: 0 }), '더 만들 필요가 없어요.');
  assert.equal(fillResultText({ created: 2, failed: 0, nicknames: ['졸린고등어', '한강낚시꾼'] }), '새 에이전트 2명: 졸린고등어, 한강낚시꾼');
  const both = fillResultText({ created: 1, failed: 2, nicknames: ['말랑수달'], failures: { DB_ERROR: 1, NICKNAME_RETRY_EXHAUSTED: 1 }, lastFailure: { code: 'DB_ERROR', reason: 'DB 저장 · 조회 오류' } });
  assert.match(both, /새 에이전트 1명/);
  assert.match(both, /실패 2명 \(DB 오류 1 · 닉네임 겹침 \(다시 시도 다 씀\) 1\) — DB 저장 · 조회 오류/);
  assert.equal(failureLabel('UNKNOWN_X'), 'UNKNOWN_X');
});

test('화면: 출퇴근 막대가 상태 API 를 읽고 상태 줄을 그린다', () => {
  const src = readFileSync(new URL('../admin/Agents.jsx', import.meta.url), 'utf8');
  assert.match(src, /\/admin\/agents\/population-status/);
  assert.match(src, /<PopulationStatus status=\{status\} \/>/);
  assert.match(src, /fillResultText\(r\)/);
});

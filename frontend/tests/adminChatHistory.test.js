import test from 'node:test';
import assert from 'node:assert/strict';
import { adminApi } from '../admin/adminApi.js';
import { chatHistoryRange, koreanToday } from '../admin/chatHistoryDates.js';

test('관리자 채팅 날짜의 양 끝을 한국 시간 하루 전체로 조회한다', () => {
  assert.deepEqual(chatHistoryRange('2026-10-30', '2026-10-30'), {
    range: { startDate: '2026-10-30', endDate: '2026-10-30', from: '2026-10-29T15:00:00.000Z', to: '2026-10-30T15:00:00.000Z' },
  });
  for (const [start, end, from, to] of [
    ['2026-10-31', '2026-11-01', '2026-10-30T15:00:00.000Z', '2026-11-01T15:00:00.000Z'],
    ['2026-12-31', '2027-01-01', '2026-12-30T15:00:00.000Z', '2027-01-01T15:00:00.000Z'],
    ['2024-02-29', '2024-02-29', '2024-02-28T15:00:00.000Z', '2024-02-29T15:00:00.000Z'],
    ['2024-02-28', '2024-03-01', '2024-02-27T15:00:00.000Z', '2024-03-01T15:00:00.000Z'],
  ]) {
    const { range } = chatHistoryRange(start, end);
    assert.equal(range.from, from);
    assert.equal(range.to, to);
  }
  assert.ok(chatHistoryRange('2020-01-01', '2026-12-31').range, '장기 조회도 임의로 제한하지 않는다');
});

test('잘못된 날짜와 역순 날짜는 조회 범위를 만들지 않는다', () => {
  for (const value of ['', undefined, null, '2026-02-29', '2026-04-31', '2026-13-01', '2026-00-01', '2026-01-00', '0000-01-01', '2026-1-01', '2026-01-01T00:00:00Z']) {
    assert.ok(chatHistoryRange(value, '2026-10-30').error, String(value));
    assert.ok(chatHistoryRange('2026-01-01', value).error, String(value));
  }
  assert.ok(chatHistoryRange('2026-10-31', '2026-10-30').error);
});

test('오늘의 기본 날짜는 브라우저 시간대와 관계없이 한국 날짜다', () => {
  assert.equal(koreanToday(new Date('2026-12-31T14:59:59.999Z')), '2026-12-31');
  assert.equal(koreanToday(new Date('2026-12-31T15:00:00.000Z')), '2027-01-01');
  assert.equal(koreanToday(new Date('2024-02-28T15:00:00.000Z')), '2024-02-29');
});

test('채팅 내역 API는 날짜를 인코딩하고 큰 페이지 커서를 문자열 그대로 보낸다', async () => {
  const calls = [];
  const response = { items: [], nextCursor: null };
  const api = adminApi(async (...args) => { calls.push(args); return response; });
  const range = chatHistoryRange('2026-10-30', '2026-10-30').range;
  assert.equal(await api.chatHistory({ from: range.from, to: range.to, before: null, size: 50 }), response);
  await api.chatHistory({ from: range.from, to: range.to, before: '9223372036854775806', size: 50 });
  for (const [index, args] of calls.entries()) {
    assert.equal(args[0], 'GET');
    assert.equal(args.length, 2);
    const url = new URL(args[1], 'https://example.test/api/v1/');
    assert.equal(url.pathname, '/admin/chat-history');
    assert.equal(url.searchParams.get('from'), '2026-10-29T15:00:00.000Z');
    assert.equal(url.searchParams.get('to'), '2026-10-30T15:00:00.000Z');
    assert.equal(url.searchParams.get('size'), '50');
    assert.equal(url.searchParams.get('before'), index === 0 ? null : '9223372036854775806');
  }
});

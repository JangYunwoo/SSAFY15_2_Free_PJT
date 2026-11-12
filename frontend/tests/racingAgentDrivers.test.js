import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchAgentDrivers, safeName, MAX_AGENT_DRIVERS } from '../src/racing/agentDrivers.ts';

// 레이싱 "AI로 채우기" = 쉬는 에이전트: 요청 상한 · 이름 정리 · 실패하면 빈 목록 (예전 AI 이름)
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

test('에이전트 이름: 꺾쇠 · 따옴표를 빼고 12글자까지', () => {
  assert.equal(safeName('<b>솜이</b>'), 'b솜이/b');
  assert.equal(safeName(`a"b'c&d`), 'abcd');
  assert.equal(safeName('가'.repeat(20)).length, 12);
  assert.equal(safeName(null), '');
});

test('에이전트 받기: 0명이면 서버를 안 부르고, 상한 21 · 이름 없는 줄은 뺀다', async () => {
  const saved = globalThis.fetch;
  const urls = [];
  globalThis.fetch = async (url) => {
    urls.push(String(url));
    return json({ drivers: [{ id: 'a1', name: '솜이', look: { type: 'human' } }, { id: 'a2', name: '' }, { id: 'a3', name: '<모카>' }] });
  };
  try {
    assert.deepEqual(await fetchAgentDrivers(0), []);
    assert.equal(urls.length, 0);
    const got = await fetchAgentDrivers(99);
    assert.match(urls[0], new RegExp(`/racing/agent-drivers\\?count=${MAX_AGENT_DRIVERS}$`));
    assert.deepEqual(got.map((d) => [d.id, d.name]), [['a1', '솜이'], ['a3', '모카']]);
    assert.deepEqual(got[0].look, { type: 'human' });
    assert.equal(got[1].look, null);
  } finally {
    globalThis.fetch = saved;
  }
});

test('에이전트 받기: 서버 오류 · 손님이면 빈 목록', async () => {
  const saved = globalThis.fetch;
  globalThis.fetch = async () => json({ code: 'UNAUTHORIZED' }, 500);
  try {
    assert.deepEqual(await fetchAgentDrivers(5), []);
  } finally {
    globalThis.fetch = saved;
  }
});

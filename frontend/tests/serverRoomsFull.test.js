import test from 'node:test';
import assert from 'node:assert/strict';
import { call, invalidateSession, FRIENDLY } from '../src/api/v1.js';
import { capacityLines } from '../admin/adminApi.js';

// 1번 추가할 일 1: 서버(arena · racing) 합계 방 한도 — 넘으면 "지금 방이 꽉 찼어요", 관리자 화면에 사용량 / 한도

test('SERVER_ROOMS_FULL 은 "지금 방이 꽉 찼어요" 안내로', async () => {
  invalidateSession();
  globalThis.fetch = async () => new Response(JSON.stringify({ code: 'SERVER_ROOMS_FULL', message: 'x' }), { status: 503 });
  await assert.rejects(call('GET', '/soccer/rooms'), (e) => e.code === 'SERVER_ROOMS_FULL' && e.status === 503 && e.message === FRIENDLY.SERVER_ROOMS_FULL);
  assert.match(FRIENDLY.SERVER_ROOMS_FULL, /지금 방이 꽉 찼어요/);
  globalThis.fetch = async () => new Response(JSON.stringify({ code: 'SOCCER_BUSY', message: '축구 게임방이 많아요' }), { status: 503 });
  await assert.rejects(call('GET', '/soccer/rooms'), (e) => e.message === '축구 게임방이 많아요');
});

test('관리자 노드 표: 서버별 사용량 / 한도 줄', () => {
  const lines = capacityLines({
    arena: { used: 514, budget: 2190, unit: 'KB/s', games: { battle: 406, soccer: 108 } },
    racing: { used: 540, budget: 540, unit: 'KB/s', games: { kart: 540 } },
  });
  assert.deepEqual(lines.map((l) => l.text), [
    'arena 514/2190 KB/s (23%) — 배틀로얄 406 · 축구 108',
    'racing 540/540 KB/s (100%) — 카트 540',
  ]);
  assert.deepEqual(lines.map((l) => l.full), [false, true]);
  assert.equal(capacityLines({ arena: { used: 10, budget: 0, games: {} } })[0].text, 'arena 10/∞ (한도 끔)');
  assert.deepEqual(capacityLines(undefined), []);
});

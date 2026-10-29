import test from 'node:test';
import assert from 'node:assert/strict';
import { logoutFromWorld } from '../src/game/logoutFromWorld.js';

test('세계에서 로그아웃하면 저장 후 세션을 종료하고 로그인 화면을 연다', async () => {
  const calls = [];
  await logoutFromWorld({
    save: async () => calls.push('save'), logout: async () => calls.push('logout'),
    endSession: () => calls.push('endSession'), openLogin: () => calls.push('login'),
  });
  assert.deepEqual(calls, ['save', 'logout', 'endSession', 'login']);
});

test('로그아웃 요청이 실패하면 세션을 종료하거나 화면을 이동하지 않는다', async () => {
  const calls = [];
  await assert.rejects(logoutFromWorld({
    save: async () => calls.push('save'), logout: async () => { throw new Error('network'); },
    endSession: () => calls.push('endSession'), openLogin: () => calls.push('login'),
  }), /network/);
  assert.deepEqual(calls, ['save']);
});

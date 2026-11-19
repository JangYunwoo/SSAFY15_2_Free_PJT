import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { KEEPALIVE_MS, startKeepAlive } from '../src/game/sessionKeepAlive.js';

function fakeTimers() {
  let fn = null;
  return { setInterval: (f) => { fn = f; return 1; }, clearInterval: () => { fn = null; }, tick: () => fn?.(), get on() { return !!fn; } };
}
function fakeDoc() {
  const ls = new Set();
  return { visibilityState: 'visible', addEventListener: (_, f) => ls.add(f), removeEventListener: (_, f) => ls.delete(f), fire() { for (const f of ls) f(); }, get size() { return ls.size; } };
}
const flush = () => new Promise((r) => setImmediate(r));

test('로그인 유지: 로그인한 동안 KEEPALIVE_MS 마다 한 번씩 부른다', async () => {
  let t = 0, calls = 0, active = true;
  const timers = fakeTimers();
  const stop = startKeepAlive({ active: () => active, ping: async () => { calls++; }, now: () => t, timers, doc: fakeDoc() });
  timers.tick(); await flush();
  assert.equal(calls, 0, '아직 시간이 안 됨');
  t = KEEPALIVE_MS; timers.tick(); await flush();
  assert.equal(calls, 1);
  t += KEEPALIVE_MS / 2; timers.tick(); await flush();
  assert.equal(calls, 1);
  t += KEEPALIVE_MS; active = false; timers.tick(); await flush();
  assert.equal(calls, 1, '로그아웃 · 타이틀 화면이면 부르지 않음');
  active = true; timers.tick(); await flush();
  assert.equal(calls, 2);
  stop();
  assert.equal(timers.on, false);
});

test('로그인 유지: 숨었던 탭이 돌아오면 바로 한 번, 실패해도 멈추지 않는다', async () => {
  let t = 0, calls = 0;
  const timers = fakeTimers(), doc = fakeDoc();
  const stop = startKeepAlive({ active: () => true, ping: async () => { calls++; throw new Error('offline'); }, now: () => t, timers, doc });
  t = KEEPALIVE_MS * 0.6; doc.fire(); await flush();
  assert.equal(calls, 1);
  doc.fire(); await flush();
  assert.equal(calls, 1, '방금 불렀으면 다시 안 부름');
  t += KEEPALIVE_MS; timers.tick(); await flush();
  assert.equal(calls, 2, '실패한 뒤에도 다음 차례에 다시');
  stop();
  assert.equal(doc.size, 0);
});

test('엔진이 로그인 유지를 켜고 끈다', () => {
  const src = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  assert.match(src, /startKeepAlive\(\{ active: \(\) => save\.member && save\.authenticated/);
  assert.match(src, /stopKeepAlive\(\);/);
  const api = readFileSync(new URL('../src/api/authApi.js', import.meta.url), 'utf8');
  assert.match(api, /keepAlive: \(\) => call\('POST', '\/auth\/keepalive'\)/);
});

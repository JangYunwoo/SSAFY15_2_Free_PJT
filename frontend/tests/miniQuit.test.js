// 미니게임 '✕ 나가기' · Esc (miniQuit.js · engine.js quitMini)
//  판이 끝난 뒤 결과 창이 뜨기 전(점수 제출 · 랭킹 대기)에도 나가기가 먹혀야 한다 — 63빌딩 계단에서 막혔던 버그
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { miniQuitAction } from '../src/game/miniQuit.js';

test('playing, countdown, intro or practice-done → abandon the round without reward', () => {
  for (const state of ['play', 'countdown', 'intro', 'practiceDone', undefined]) {
    assert.equal(miniQuitAction({ mode: 'mini', state }), 'abandon', state);
  }
});

test('round already finished (result pending or shown) → just leave, the quit button never goes dead', () => {
  assert.equal(miniQuitAction({ mode: 'mini', state: 'done' }), 'leave');
});

test('outside a minigame or already on the way out → nothing', () => {
  assert.equal(miniQuitAction({ mode: 'world', state: 'play' }), null);
  assert.equal(miniQuitAction({ mode: 'world', state: 'done' }), null);
  assert.equal(miniQuitAction({ mode: 'mini', state: 'play', leaving: true }), null);
  assert.equal(miniQuitAction({ mode: 'mini', state: 'done', leaving: true }), null);
});

test('engine quitMini follows miniQuitAction and only says "no reward" when abandoning', () => {
  const src = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  const body = src.slice(src.indexOf('function quitMini()'), src.indexOf('// ---------- 카메라'));
  assert.match(body, /miniQuitAction\(\{ mode, state: mini\?\.state, leaving: leavingMini \}\)/);
  assert.doesNotMatch(body, /mini\.state === 'done'\) return/, 'a finished round must not block quitting');
  assert.match(body, /action === 'abandon'\) \{ mini\.quit\(\); toast\(/);
  assert.match(src, /mode = m; leavingMini = false;/, 'every mode change clears the leaving flag');
});

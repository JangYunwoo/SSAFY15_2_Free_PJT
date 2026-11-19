// @covers frontend/src/game/battleEntryRoute.js
// @covers frontend/src/game/engine.js
// @covers frontend/src/game/minigames/battleRoyale.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BATTLE_PLAY_PATH, enterDedicatedBattle } from '../src/game/battleEntryRoute.js';

const source = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('battle entry saves the island position before navigating to the isolated page', () => {
  const calls = [];
  enterDedicatedBattle({
    remember: () => calls.push('remember'),
    flush: () => calls.push('flush'),
    navigate: (path) => calls.push(path),
  });
  assert.equal(BATTLE_PLAY_PATH, '/battle-play.html');
  assert.deepEqual(calls, ['remember', 'flush', '/battle-play.html']);
});

test('normal island battle entry uses the isolated page while companion play stays inline', () => {
  const engine = source('../src/game/engine.js');
  // 동행 주민이 없으면 예전처럼 전용 페이지 · 시연 동행이 있으면 섬 안 같이 배틀 (battleWithCompanion 이 false 면 전용 페이지)
  assert.match(engine, /if \(it\.game === 'battleroyale'\) \{ if \(!battleWithCompanion\(\)\) openBattlePage\(\); return; \}/);
  assert.match(engine, /function battleWithCompanion\(\) \{\s*const c = companion\.current\(\);\s*if \(!c \|\| mode !== 'world'\) return false;/);
  assert.match(engine, /if \(game === 'battle'\)[\s\S]*?mini = getGame\('battleroyale'\)/);
});

test('leaving the standalone loading screen returns to the island', () => {
  const battle = source('../src/game/minigames/battleRoyale.js');
  assert.match(battle, /onExit:\(\)=>leaveBattleToWorld\(this\)/);
});

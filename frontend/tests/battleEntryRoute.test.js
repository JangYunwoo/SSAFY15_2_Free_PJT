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
  assert.match(engine, /if \(it\.game === 'battleroyale'\) \{ openBattlePage\(\); return; \}/);
  assert.match(engine, /if \(game === 'battle'\)[\s\S]*?mini = getGame\('battleroyale'\)/);
});

test('leaving the standalone loading screen returns to the island', () => {
  const battle = source('../src/game/minigames/battleRoyale.js');
  assert.match(battle, /if\(quit\)quit\.click\(\);else location\.href='\/'/);
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CASINO_TUTORIAL_STEPS, casinoTutorialKey, hasSeenCasinoTutorial, markCasinoTutorialSeen } from '../src/game/casinoTutorial.js';
import { i18n } from '../src/i18n.js';
i18n.set('ko');

test('slot and roulette have their own dialogue lines', () => {
  assert.deepEqual(CASINO_TUTORIAL_STEPS.map((step) => step.id), ['slot', 'roulette', 'roulette-floor']);
  assert.match(CASINO_TUTORIAL_STEPS[0].lines.join(' '), /E.*칩 10개/);
  assert.match(CASINO_TUTORIAL_STEPS[0].lines.join(' '), /1,000칩.*100배.*990칩/);
  assert.match(CASINO_TUTORIAL_STEPS[0].lines.join(' '), /결과 확인.*중복 차감하지/);
  assert.match(CASINO_TUTORIAL_STEPS[1].lines.join(' '), /8명/);
  assert.match(CASINO_TUTORIAL_STEPS[1].lines.join(' '), /베팅.*1분/);
});

test('the shared floor guide explains nine seats, automatic rounds and chip settlement', () => {
  const guide = CASINO_TUTORIAL_STEPS.find((step) => step.id === 'roulette-floor').lines.join(' ');
  assert.match(guide, /9개 의자.*E/);
  assert.match(guide, /15초마다.*자동/);
  assert.match(guide, /베팅하지 않고 구경/);
  assert.match(guide, /자리에서 일어나도.*칩이 지급/);
  assert.match(guide, /×1은 베팅한 칩만/);
  assert.doesNotMatch(guide, /방장|준비완료|경고|1분/);
  const hud = readFileSync(new URL('../src/components/WorldHud.jsx', import.meta.url), 'utf8');
  assert.match(hud, /casino\.floor \? 'roulette-floor'/);
});

test('first-run completion is remembered separately for each member and guest', () => {
  const values = new Map();
  const storage = { getItem: (key) => values.get(key), setItem: (key, value) => values.set(key, value) };
  const alice = { member: true, id: 101 };
  const bob = { member: true, id: 102 };
  assert.notEqual(casinoTutorialKey(alice, 'slot'), casinoTutorialKey(bob, 'slot'));
  assert.notEqual(casinoTutorialKey(alice, 'slot'), casinoTutorialKey({ member: false }, 'slot'));
  assert.notEqual(casinoTutorialKey(alice, 'slot'), casinoTutorialKey(alice, 'roulette'));
  assert.equal(hasSeenCasinoTutorial(alice, 'slot', storage), false);
  markCasinoTutorialSeen(alice, 'slot', storage);
  assert.equal(hasSeenCasinoTutorial(alice, 'slot', storage), true);
  assert.equal(hasSeenCasinoTutorial(alice, 'roulette', storage), false);
  assert.equal(hasSeenCasinoTutorial(bob, 'slot', storage), false);
  assert.equal(hasSeenCasinoTutorial({ member: false }, 'slot', storage), false);
});

test('tutorial stays usable when browser storage is unavailable', () => {
  const blockedStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  assert.equal(hasSeenCasinoTutorial(null, 'slot', blockedStorage), false);
  assert.doesNotThrow(() => markCasinoTutorialSeen(null, 'slot', blockedStorage));
});

test('casino windows offer replay at their top-left and suspend movement while tutorial is open', () => {
  const hud = readFileSync(new URL('../src/components/WorldHud.jsx', import.meta.url), 'utf8');
  const slot = readFileSync(new URL('../src/components/SlotMachinePanel.jsx', import.meta.url), 'utf8');
  const roulette = readFileSync(new URL('../src/components/RoulettePanel.jsx', import.meta.url), 'utf8');
  const tutorial = readFileSync(new URL('../src/components/CasinoTutorial.jsx', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../src/styles/style.css', import.meta.url), 'utf8');
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  assert.doesNotMatch(hud, /카지노 튜토리얼 다시 보기/);
  assert.match(hud, /hasSeenCasinoTutorial\(player, casinoGame\)/);
  assert.match(hud, /!casino \|\| casino\.loading/);
  assert.match(hud, /<CasinoPanel engine={engine} onTutorial={openTutorial}/);
  assert.match(hud, /<CasinoTutorial initialGame={tutorial\.game} onClose={closeTutorial}/);
  assert.match(slot, /className="slot-overlay"/);
  assert.match(slot, /onTutorial\('slot'\)/);
  assert.match(roulette, /onTutorial\?\.\('roulette'\)/);
  assert.match(tutorial, /CASINO_TUTORIAL_STEPS\.find\(\(item\) => item\.id === initialGame\)/);
  assert.doesNotMatch(tutorial, /casino-tutorial-tabs/);
  assert.match(tutorial, /if \(!done\) \{ setShown\(line\.length\); return; \}/);
  assert.match(tutorial, /setLineIndex\(lineIndex \+ 1\)/);
  assert.match(tutorial, /className="casino-tutorial-speaker"/);
  assert.match(css, /\.casino-tutorial-launch \{ position: absolute; left: 7px; top: -44px;/);
  assert.match(engine, /setTutorialDialogOpen\(open\)/);
  assert.match(engine, /if \(ui\.get\(\)\.tutorialDialogOpen\)/);
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { prefs } from '../src/game/prefs.js';
import { sfx, SOUND_OFF } from '../src/game/sfx.js';

test('roulette start, pointer pegs, and stopped result have distinct sounds and obey mute', () => {
  const originalWindow = globalThis.window;
  const originalPrefs = prefs.all();
  const played = [];
  const audio = {
    currentTime: 1,
    state: 'running',
    destination: {},
    createOscillator() {
      return {
        frequency: { setValueAtTime(value) { played.push(value); }, exponentialRampToValueAtTime() {} },
        connect(gain) { return gain; },
        start() {},
        stop() {},
      };
    },
    createGain() {
      return {
        gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
        connect() { return audio.destination; },
      };
    },
  };
  try {
    globalThis.window = { AudioContext: class { constructor() { return audio; } } };
    prefs.set(SOUND_OFF, false);
    sfx.rouletteStart();
    assert.equal(played.length, 2);
    sfx.roulettePeg(0.25);
    sfx.roulettePeg(1);
    assert.equal(played.length, 6);
    assert.ok(played[4] > played[2], 'a faster peg strike is brighter');
    sfx.rouletteStop(0);
    assert.equal(played.length, 8, 'a miss has a low finish');
    sfx.rouletteStop(20);
    assert.equal(played.length, 11, 'a winning segment has a short chime');

    prefs.set(SOUND_OFF, true);
    sfx.rouletteStart();
    sfx.roulettePeg(1);
    sfx.rouletteStop(20);
    assert.equal(played.length, 11, 'muted roulette emits nothing');
  } finally {
    prefs.replace(originalPrefs);
    globalThis.window = originalWindow;
  }
});

test('roulette clicks follow actual peg crossings and stops before revealing the result', () => {
  const source = readFileSync(new URL('../src/components/RoulettePanel.jsx', import.meta.url), 'utf8');
  const animation = source.slice(source.indexOf('const from = angle.current;'), source.indexOf('frame = requestAnimationFrame(move);\n    return'));
  assert.match(animation, /sfx\.rouletteStart\(\)/);
  assert.match(animation, /if \(pegs > 0\) sfx\.roulettePeg\(/);
  assert.match(animation, /sfx\.rouletteStop\(ROULETTE_MULTIPLIERS\[segment\] \?\? 0\);\s*onSettled\(spinKey\)/);
  const initialResult = source.slice(source.indexOf('if (!animate) {'), source.indexOf('const from = angle.current;'));
  assert.doesNotMatch(initialResult, /sfx\.roulette/, 'opening an already completed round does not replay its sound');
});

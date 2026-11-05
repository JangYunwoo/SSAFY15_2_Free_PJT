import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { prefs } from '../src/game/prefs.js';
import { sfx, SOUND_OFF } from '../src/game/sfx.js';

test('slot spin ticks while reels turn, stops each reel, and respects mute', () => {
  const originalWindow = globalThis.window;
  const originalSetInterval = globalThis.setInterval;
  const originalClearInterval = globalThis.clearInterval;
  const originalPrefs = prefs.all();
  const played = [];
  const intervals = [];
  const cleared = [];
  const audio = {
    currentTime: 1,
    state: 'running',
    destination: {},
    createOscillator() {
      return {
        frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
        connect(gain) { return gain; },
        start() { played.push(this.type); },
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
    globalThis.setInterval = (callback, ms) => { intervals.push({ callback, ms }); return intervals.length; };
    globalThis.clearInterval = (id) => cleared.push(id);
    prefs.set(SOUND_OFF, false);

    const spin = sfx.slotSpin();
    assert.equal(intervals[0].ms, 110);
    assert.ok(played.length >= 2, 'pulling the lever starts audible sound');
    const beforeTick = played.length;
    intervals[0].callback();
    assert.ok(played.length > beforeTick, 'reel movement has mechanical ticks');
    for (let index = 0; index < 3; index++) {
      const beforeStop = played.length;
      spin.stopReel(index);
      assert.equal(played.length, beforeStop + 2, `reel ${index + 1} has a stop accent`);
    }
    spin.stop();
    assert.deepEqual(cleared, [1], 'the interval is cleared once after the last reel');

    prefs.set(SOUND_OFF, true);
    const beforeMutedSpin = played.length;
    sfx.slotSpin().stopReel(0);
    assert.equal(intervals.length, 1, 'mute does not start another timer');
    assert.equal(played.length, beforeMutedSpin, 'mute does not play a tone');
  } finally {
    prefs.replace(originalPrefs);
    globalThis.window = originalWindow;
    globalThis.setInterval = originalSetInterval;
    globalThis.clearInterval = originalClearInterval;
  }
});

test('slot sound follows the spin lifecycle and is cleaned up on failure', () => {
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  const spin = engine.slice(engine.indexOf('async spinCasino()'), engine.indexOf('async loadHomes()'));
  assert.match(spin, /casinoSlotSound = sfx\.slotSpin\(\)/);
  assert.match(spin, /settleCasinoReel\(index\) \{ casinoSlotSound\?\.stopReel\(index\)/);
  assert.match(engine, /function closeSlotSession\(\)[\s\S]*?casinoSlotSound\?\.stop\(\)/);
  assert.match(engine, /dispose\(\) \{\s*closeSlotSession\(\)/);
  assert.match(engine, /onSessionExpired\(\(reason\) => \{\s*if \(!save\.member\) return;\s*closeSlotSession\(\)/);
  assert.match(engine, /addEventListener\('pagehide', \(\) => \{ closeSlotSession\(\)/);
});

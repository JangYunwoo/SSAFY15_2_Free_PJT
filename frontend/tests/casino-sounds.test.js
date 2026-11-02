import test from 'node:test';
import assert from 'node:assert/strict';
import { prefs } from '../src/game/prefs.js';
import { SOUND_OFF } from '../src/game/sfx.js';
import { playCasinoSound } from '../src/game/casinoSounds.js';

test('casino sounds play the requested file and stop on cancellation', () => {
  const played = [];
  globalThis.Audio = class {
    constructor(src) { this.src = src; this.currentTime = 3; played.push(this); }
    play() { this.started = true; return Promise.resolve(); }
    pause() { this.paused = true; }
  };
  prefs.set(SOUND_OFF, false);
  for (const kind of ['dice', 'roulette', 'card']) {
    const stop = playCasinoSound(kind);
    const audio = played.at(-1);
    assert.equal(audio.src, `/assets/casino-sounds/${kind}.wav`);
    assert.equal(audio.started, true);
    stop();
    assert.equal(audio.paused, true);
    assert.equal(audio.currentTime, 0);
  }
  delete globalThis.Audio;
});

test('muted, unknown, or unavailable audio does not break the game', async () => {
  let calls = 0;
  globalThis.Audio = class { constructor() { calls++; throw new Error('unavailable'); } };
  prefs.set(SOUND_OFF, true);
  playCasinoSound('dice')();
  prefs.set(SOUND_OFF, false);
  playCasinoSound('dice', false)();
  playCasinoSound('unknown')();
  assert.equal(calls, 0);
  playCasinoSound('card')();
  assert.equal(calls, 1);
  let stopped = 0;
  globalThis.Audio = class { play() { return Promise.reject(new Error('blocked')); } pause() { stopped++; } };
  playCasinoSound('card');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(stopped, 1);
  globalThis.Audio = class { play() { throw new Error('blocked'); } pause() { stopped++; } };
  playCasinoSound('card');
  assert.equal(stopped, 2);
  prefs.set(SOUND_OFF, true);
  assert.equal(stopped, 2);
  prefs.set(SOUND_OFF, false);
  delete globalThis.Audio;
});

test('muting while a sound is playing stops it once', () => {
  let pauses = 0;
  globalThis.Audio = class { play() {} pause() { pauses++; } };
  prefs.set(SOUND_OFF, false);
  const stop = playCasinoSound('roulette');
  prefs.set(SOUND_OFF, true);
  assert.equal(pauses, 1);
  stop();
  prefs.set(SOUND_OFF, false);
  assert.equal(pauses, 1);
  delete globalThis.Audio;
});

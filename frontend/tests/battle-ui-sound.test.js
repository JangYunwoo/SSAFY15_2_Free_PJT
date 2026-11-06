import test from 'node:test';
import assert from 'node:assert/strict';
import { listenBattleUiSound } from '../src/game/minigames/battleUiSound.js';

test('battle buttons play the requested sound and stop on cleanup', () => {
  const played = [];
  const previousAudio = globalThis.Audio;
  globalThis.Audio = class { constructor(url) { this.url = url; } play() { played.push(this.url); return Promise.resolve(); } };
  const root = new EventTarget();
  const click = button => {
    const event = new Event('click');
    Object.defineProperty(event, 'target', { value: { closest: () => button } });
    root.dispatchEvent(event);
  };
  try {
    const stop = listenBattleUiSound(root);
    for (const request of ['open-browser', 'open-create', 'create']) click({ dataset: { request } });
    click({ dataset: {} });
    click({ dataset: {}, disabled: true });
    click(null);
    assert.deepEqual(played, [
      '/battle-assets/audio/ui-streak.wav', '/battle-assets/audio/ui-streak.wav',
      '/battle-assets/audio/ui-bead.wav', '/battle-assets/audio/ui-bead.wav',
    ]);
    stop();
    click({ dataset: {} });
    assert.equal(played.length, 4);
  } finally { globalThis.Audio = previousAudio; }
});

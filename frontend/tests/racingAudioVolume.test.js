import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const { outputFiles } = await build({
  stdin: {
    contents: `
      export { AudioSystem, setGameVolume } from './src/racing/audio/AudioSystem.ts';
      export { getBgm } from './src/game/bgm.js';
    `,
    resolveDir: fileURLToPath(new URL('..', import.meta.url)),
  },
  bundle: true, format: 'esm', platform: 'node', write: false,
});
const { AudioSystem, setGameVolume, getBgm } = await import(
  `data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`
);

test('racing output follows the saved island volume and live slider updates', (t) => {
  const store = new Map([['seoulisland.bgm', JSON.stringify({ on: true, volume: 0.5 })]]);
  const storage = { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) };
  for (const [key, value] of Object.entries({ localStorage: storage, window: new EventTarget(), document: new EventTarget() })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else delete globalThis[key];
    });
  }
  const bgm = getBgm({ env: { storage, hidden: () => false, onGesture() {} } });
  const audio = new AudioSystem();
  const gain = [];
  audio.master = { gain: { setTargetAtTime: (value) => gain.push(value) } };
  audio.ctx = { currentTime: 0, close: async () => {} };

  setGameVolume(0.8);
  bgm.setVolume(0.25);
  bgm.setVolume(0);
  audio.toggleMute();
  bgm.setVolume(1);
  audio.toggleMute();
  audio.dispose();
  bgm.setVolume(0.5);
  assert.deepEqual(gain, [0.4, 0.2, 0, 0, 0, 0.8]);
});

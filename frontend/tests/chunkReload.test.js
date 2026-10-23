import assert from 'node:assert/strict';
import { test } from 'node:test';
import { installChunkReload, RELOAD_GAP, RELOAD_KEY } from '../src/chunkReload.js';

// window 흉내: addEventListener · location.reload · sessionStorage
function fakeWindow({ blockedStorage = false } = {}) {
  const handlers = [], store = new Map();
  const win = {
    reloads: 0,
    location: { reload: () => { win.reloads++; } },
    addEventListener: (type, fn) => handlers.push({ type, fn }),
    removeEventListener: (type, fn) => { const i = handlers.findIndex((h) => h.type === type && h.fn === fn); if (i >= 0) handlers.splice(i, 1); },
    sessionStorage: blockedStorage
      ? { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } }
      : { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
    fire(type) { const ev = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } }; for (const h of handlers.filter((x) => x.type === type)) h.fn(ev); return ev; },
    handlers, store,
  };
  return win;
}

test('a missing chunk after a redeploy reloads the page once to get the new build', () => {
  const win = fakeWindow(); let t = 1_000_000;
  installChunkReload(win, { now: () => t });
  const ev = win.fire('vite:preloadError');
  assert.equal(win.reloads, 1);
  assert.equal(ev.defaultPrevented, true, 'the error is not thrown while reloading');
  assert.equal(win.store.get(RELOAD_KEY), String(t));
});

test('failing again right after the reload does not loop: the original error is shown', () => {
  const win = fakeWindow(); let t = 1_000_000;
  installChunkReload(win, { now: () => t });
  win.fire('vite:preloadError');
  t += 5_000;
  const ev = win.fire('vite:preloadError');
  assert.equal(win.reloads, 1);
  assert.equal(ev.defaultPrevented, false);
  t += RELOAD_GAP;
  win.fire('vite:preloadError');
  assert.equal(win.reloads, 2, 'a later redeploy can reload again');
});

test('blocked storage cannot remember the reload, so it never reloads (no endless loop); uninstall removes the listener', () => {
  const win = fakeWindow({ blockedStorage: true });
  const off = installChunkReload(win, { now: () => 1 });
  const ev = win.fire('vite:preloadError');
  assert.equal(win.reloads, 0); assert.equal(ev.defaultPrevented, false);
  off();
  assert.equal(win.handlers.length, 0);
});

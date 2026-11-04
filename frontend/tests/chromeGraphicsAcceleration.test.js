import assert from 'node:assert/strict';
import test from 'node:test';
import { needsChromeGraphicsGuide } from '../src/lib/chromeGraphicsAcceleration.js';

const chrome = { userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/145.0.0.0 Safari/537.36' };

test('shows the guide when desktop Chrome cannot create a strict WebGL2 context', () => {
  const canvas = { getContext(type, options) {
    assert.equal(type, 'webgl2');
    assert.deepEqual(options, { failIfMajorPerformanceCaveat: true });
    return null;
  } };
  assert.equal(needsChromeGraphicsGuide(chrome, () => canvas), true);
});

test('skips the guide and releases the probe context when WebGL2 works', () => {
  let released = false;
  const gl = { getExtension(name) {
    assert.equal(name, 'WEBGL_lose_context');
    return { loseContext() { released = true; } };
  } };
  assert.equal(needsChromeGraphicsGuide(chrome, () => ({ getContext: () => gl })), false);
  assert.equal(released, true);
  assert.equal(needsChromeGraphicsGuide(chrome, () => ({ getContext: () => ({ getExtension: () => null }) })), false);
});

test('does not probe mobile Chrome, other browsers or non-Chrome Chromium brands', () => {
  for (const browser of [
    { userAgent: 'Mozilla/5.0 Firefox/145.0' },
    { userAgent: `${chrome.userAgent} Edg/145.0.0.0` },
    { userAgent: `${chrome.userAgent} Mobile` },
    { ...chrome, userAgentData: { brands: [{ brand: 'Chromium' }] } },
  ]) {
    assert.equal(needsChromeGraphicsGuide(browser, () => assert.fail('unexpected probe')), false);
  }
});

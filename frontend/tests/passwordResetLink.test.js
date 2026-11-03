import test from 'node:test';
import assert from 'node:assert/strict';
import { capturePasswordResetToken } from '../src/lib/passwordResetLink.js';

function browser(href) {
  return {
    location: new URL(href),
    history: { state: { page: 1 }, calls: [], replaceState(...args) { this.calls.push(args); } },
  };
}

test('ordinary links retain their query, hash and history state', () => {
  const win = browser('https://island.test/?campaign=mail#help');
  assert.equal(capturePasswordResetToken(win), null);
  assert.deepEqual(win.history.calls, []);
});

test('fragment token takes precedence and all reset parameters are removed', () => {
  const win = browser('https://island.test/?campaign=mail&resetToken=old&resetToken=duplicate#resetToken=new&section=help');
  assert.equal(capturePasswordResetToken(win), 'new');
  assert.deepEqual(win.history.calls, [[win.history.state, '', '/?campaign=mail#section=help']]);
});

test('empty token parameters are also removed', () => {
  const win = browser('https://island.test/?resetToken=#resetToken=');
  assert.equal(capturePasswordResetToken(win), '');
  assert.deepEqual(win.history.calls, [[win.history.state, '', '/']]);
});

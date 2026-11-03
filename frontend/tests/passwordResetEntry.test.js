import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

// @covers frontend/src/main.jsx
// @covers frontend/src/lib/ga.js
// @covers frontend/src/lib/passwordResetLink.js
test('the executable entry removes reset tokens before GA and passes the token to the app', async () => {
  const bundle = await build({
    entryPoints: [fileURLToPath(new URL('../src/main.jsx', import.meta.url))], bundle: true, write: false,
    format: 'iife', jsx: 'automatic', loader: { '.css': 'empty' },
    define: { 'import.meta': '{"env":{"VITE_GA_MEASUREMENT_ID":"G-RESET-TEST"}}' },
    plugins: [{ name: 'capture-render', setup(b) {
      b.onResolve({ filter: /^react-dom\/client$/ }, () => ({ path: 'root', namespace: 'capture' }));
      b.onResolve({ filter: /\/App\.jsx$/ }, () => ({ path: 'app', namespace: 'capture' }));
      b.onResolve({ filter: /\/racing\/dev\.ts$/ }, () => ({ path: 'racing', namespace: 'capture' }));
      b.onLoad({ filter: /./, namespace: 'capture' }, ({ path }) => ({ contents: path === 'root'
        ? 'export function createRoot() { return { render(app) { window.rendered = app; window.renderUrl = window.location.href; } }; }'
        : path === 'app' ? 'export default function App() {}' : 'export function startDevRacing() {}' }));
    } }],
  });
  for (const suffix of ['?campaign=mail&resetToken=legacy-secret#help', '?campaign=mail#resetToken=fragment-secret']) {
    const win = {
      location: new URL('https://island.test/' + suffix), addEventListener() {},
      sessionStorage: { getItem() { return null; }, setItem() { assert.fail('entry must not persist reset token'); } },
    };
    win.history = { state: null, replaceState(state, _, url) { win.location = new URL(url, win.location); } };
    const document = { getElementById() { return {}; }, createElement() { return {}; },
      head: { appendChild() { win.gaUrl = win.location.href; } } };
    runInNewContext(bundle.outputFiles[0].text, { window: win, document, URL, URLSearchParams, console, setTimeout, clearTimeout });
    assert.equal(win.gaUrl, win.location.href);
    assert.equal(win.renderUrl, win.location.href);
    assert.doesNotMatch(win.gaUrl, /resetToken|secret/);
    assert.match(win.gaUrl, /campaign=mail/);
    assert.equal(win.rendered.props.resetToken, suffix.includes('legacy') ? 'legacy-secret' : 'fragment-secret');
  }
});

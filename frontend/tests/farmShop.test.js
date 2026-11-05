import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createRequire } from 'node:module';
import { build } from 'esbuild';

// @covers frontend/src/components/FarmShop.jsx
test('farm shop keeps seed purchases available while fertilizer sales are paused', async () => {
  const bundle = await build({ entryPoints: ['src/components/FarmShop.jsx'], bundle: true, platform: 'node', format: 'cjs', packages: 'external', jsx: 'automatic', define: { 'import.meta.env': '{}' }, write: false });
  const compiled = { exports: {} };
  new Function('require', 'module', 'exports', bundle.outputFiles[0].text)(createRequire(import.meta.url), compiled, compiled.exports);
  const { Seeds } = compiled.exports;
  const html = renderToStaticMarkup(React.createElement(Seeds, { data: { inventory: {}, timeScale: 1 }, busy: false }));
  assert.match(html, /비료 판매가 일시 중단되었어요/);
  const buttons = html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) || [];
  assert.ok(buttons.some((button) => button.includes('딸기 씨앗')));
  assert.ok(buttons.every((button) => !button.includes('비료')));
});

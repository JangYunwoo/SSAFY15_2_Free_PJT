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
  // 묶은 코드 안의 i18n 은 따로 만들어지므로 저장된 언어로 한국어를 고정 (CI 는 navigator.language 가 en-US)
  const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { value: { getItem: (key) => (key === 'language' ? 'ko' : null), setItem() {} }, configurable: true, writable: true });
  try { new Function('require', 'module', 'exports', bundle.outputFiles[0].text)(createRequire(import.meta.url), compiled, compiled.exports); }
  finally { if (storage) Object.defineProperty(globalThis, 'localStorage', storage); else delete globalThis.localStorage; }
  const { Seeds } = compiled.exports;
  const html = renderToStaticMarkup(React.createElement(Seeds, { data: { inventory: {}, timeScale: 1 }, busy: false }));
  assert.match(html, /비료 판매가 일시 중단되었어요/);
  const buttons = html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) || [];
  assert.ok(buttons.some((button) => button.includes('딸기 씨앗')));
  assert.ok(buttons.every((button) => !button.includes('비료')));
});

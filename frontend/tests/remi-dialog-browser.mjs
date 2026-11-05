import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = fileURLToPath(new URL('..', import.meta.url));
const bundle = await build({ bundle: true, write: false, jsx: 'automatic', format: 'iife',
  define: { 'import.meta': JSON.stringify({ url: 'http://127.0.0.1/test.js', env: {} }), 'process.env.NODE_ENV': '"test"' },
  stdin: { loader: 'jsx', resolveDir: root, contents: `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { RemiDialog } from './src/components/StoryRemiConversation.jsx';
import { storyApi } from './src/api/storyApi.js';
import { mainStory } from './src/game/mainStory.js';
import { storyProfile } from './src/game/storyReunion.js';
import { i18n } from './src/i18n.js';
i18n.set('ko'); // 브라우저 언어와 상관없이 한국어 버튼 이름으로 누른다 (서버에는 한국어 값이 그대로 간다)
mainStory.setOwner('p1'); storyProfile.owner = 'p1'; storyProfile.profile = {};
let attempts = 0;
storyApi.remiConversation = async (body) => {
  window.answers = body;
  if (++attempts === 1) throw new Error('다시 시도해 주세요');
  return { profile: body, mainStory: { currentStep: 'DISCOVER_FIRST_PLACE' } };
};
createRoot(document.getElementById('root')).render(<RemiDialog owner="p1" onClose={() => { window.closedDialog = true; }} />);
` } });
const browser = await chromium.launch({ headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
try {
  const page = await browser.newPage();
  await page.setContent('<div id="root"></div>');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.getByRole('button', { name: '노래하기' }).click();
  await page.getByRole('button', { name: '낮잠 자기' }).click();
  await page.getByRole('button', { name: '대화 마치기' }).click();
  await page.getByRole('alert').waitFor();
  assert.deepEqual(await page.evaluate(() => window.answers), { hobby: '노래하기', rest: '낮잠 자기' });
  await page.getByRole('button', { name: '대화 마치기' }).click();
  await page.waitForFunction(() => window.closedDialog === true);
} finally { await browser.close(); }

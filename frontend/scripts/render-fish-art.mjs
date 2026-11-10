#!/usr/bin/env node
// 수산생물 도감 그림 만들기 — 게임 3D 모델을 그대로 찍어 2D 그림과 3D 생김새를 맞춘다.
//
//   node scripts/render-fish-art.mjs                 # 그림이 없는 옆모습 + 모든 앞모습
//   node scripts/render-fish-art.mjs --view front    # 앞모습만 (frontend/public/fish/front/<code>.webp)
//   node scripts/render-fish-art.mjs --view side --codes SNOW_CRAB,FIREFLY_SQUID --force
//
// 옆모습은 손으로 칠한 그림(저장소에 이미 커밋된 그림)은 절대 건드리지 않는다. --force 는 이 도구가 만든 그림만 다시 찍는다.
// 브라우저: playwright-core 와 Chromium 이 필요하다 (개발 도구라 package.json 에 넣지 않음).
//   PLAYWRIGHT_CORE=<playwright-core 폴더> 로 위치를 줄 수 있다.
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from 'vite';

const FRONTEND = join(dirname(fileURLToPath(import.meta.url)), '..');
const CATALOG = join(FRONTEND, '../backend/src/main/resources/fishing/fish-catalog.v2.json');
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const views = (arg('view', 'side,front')).split(',');
const only = arg('codes', '') ? new Set(arg('codes').split(',')) : null;
const force = process.argv.includes('--force');

async function playwright() {
  const where = process.env.PLAYWRIGHT_CORE;
  return where ? import(pathToFileURL(join(where, 'index.mjs')).href) : import('playwright-core');
}

const outPath = (code, view) => join(FRONTEND, 'public/fish', view === 'front' ? 'front' : '', `${code}.webp`);
const species = JSON.parse(readFileSync(CATALOG, 'utf8')).species.filter((s) => !only || only.has(s.code));
mkdirSync(join(FRONTEND, 'public/fish/front'), { recursive: true });
// 이 도구가 찍은 옆모습 목록 — 여기 없는 옆모습(손으로 칠한 그림)은 --force 여도 다시 찍지 않는다
const MANIFEST = join(FRONTEND, 'public/fish/rendered-side.json');
const rendered = new Set(existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, 'utf8')) : []);
const keepSide = (code) => existsSync(outPath(code, 'side')) && (!force || !rendered.has(code));

const vite = await createServer({ root: FRONTEND, logLevel: 'error', server: { port: 0, host: '127.0.0.1' } });
await vite.listen();
const { chromium } = await playwright();
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('page error:', e.message));
  await page.goto(`${vite.resolvedUrls.local[0]}scripts/fish-art/render.html`);
  await page.waitForFunction(() => window.fishArtReady === true, null, { timeout: 120000 });
  let made = 0;
  for (const s of species) {
    for (const view of views) {
      const file = outPath(s.code, view);
      if (view === 'side' && keepSide(s.code)) continue;
      if (view === 'side') rendered.add(s.code);
      const url = await page.evaluate(([sp, v]) => window.renderFish(sp, v), [s, view]);
      writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'));
      made++;
    }
  }
  writeFileSync(MANIFEST, `${JSON.stringify([...rendered].sort(), null, 1)}
`);
  console.log(`그림 ${made}장 만듦`);
} finally {
  await browser.close();
  await vite.close();
}

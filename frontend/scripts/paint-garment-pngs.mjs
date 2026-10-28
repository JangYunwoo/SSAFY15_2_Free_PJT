// 편집샵 그림 PNG 만들기: scripts/garment-png/painters.js 의 그림을 브라우저에서 그려 public/textures/<file>.png 로 저장
//  --preview <폴더> 를 주면 그림을 입힌 미리보기 (앞 · 뒤 · 옆) 도 <폴더>/<look>.png 로 저장
//  실행: node scripts/paint-garment-pngs.mjs [--preview ../docs/boutique/previews]  (Playwright 가 없으면 PLAYWRIGHT_MODULE 로 경로 지정)
import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const previewDir = process.argv.includes('--preview') ? path.resolve(process.cwd(), process.argv[process.argv.indexOf('--preview') + 1]) : null;

const server = await createServer({ root, logLevel: 'error', server: { port: 5191, strictPort: false } });
await server.listen();
const base = server.resolvedUrls.local[0];
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader'] });
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('page error:', e.message));
  await page.goto(`${base}scripts/garment-png/paint.html`);
  await page.waitForFunction(() => window.paintReady, null, { timeout: 60000 });
  const pngs = await page.evaluate(() => window.renderAll());
  for (const [file, url] of Object.entries(pngs)) {
    const out = path.join(root, 'public/textures', `${file}.png`);
    await writeFile(out, Buffer.from(url.split(',')[1], 'base64'));
    console.log('wrote', path.relative(root, out));
  }
  if (previewDir) {
    await mkdir(previewDir, { recursive: true });
    const { LOOKS } = await import(path.join(root, 'scripts/garment-png/looks.js'));
    for (const name of Object.keys(LOOKS)) {
      await page.setViewportSize({ width: 900, height: 460 });
      await page.goto(`${base}scripts/garment-png/preview.html?look=${name}`);
      await page.waitForFunction(() => window.previewReady, null, { timeout: 60000 });
      const out = path.join(previewDir, `${name}.png`);
      await page.locator('canvas').screenshot({ path: out });
      console.log('preview', out);
    }
  }
} finally {
  await browser.close();
  await server.close();
}

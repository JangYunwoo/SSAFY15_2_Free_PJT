// 논현 가구 그림 PNG 만들기: scripts/furniture-png/*.js 의 그림을 브라우저에서 그려 public/textures/furniture/<png>.png 로 저장
//  --only id,id   : 그 가구만 (shared/items.json id)
//  --models <폴더> : 3D 모형 사진도 <폴더>/<id>.png 로 (옆에 실내 주민 키 1.7 · 앉는 가구는 앉은 주민)
//  --no-png        : 그림 PNG 는 건너뜀 (모형 사진만)
//  --room <폴더>   : 가구를 내 집(3단계)에 놓은 미리보기 room-front.png · room-top.png · 원본 비교 시트 compare.png (--photo <원본 사진>)
//  --set 2~6      : --room 에 2차 40종 (+ 사진에 같이 있던 1차 6종) · 3차 29종 · 4차 23종 (+ 1차 라탄 바구니) · 5차 33종 (+ 알람시계 · 벽등 · 별 가랜드) · 6차 23종 (+ 이미 파는 6종) · 없으면 1차 25종
//  모형 사진 · 미리보기 · 비교 시트는 게임이 쓰지 않음 → 저장소 밖 폴더에 두고 커밋하지 않음 (참고 사진도)
//  실행: node scripts/paint-furniture-pngs.mjs [--only cream_sofa] [--models <저장소 밖 폴더>]  (Playwright 가 없으면 PLAYWRIGHT_MODULE · 브라우저는 CHROMIUM_PATH 로 경로 지정)
import { writeFile, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const pw = process.env.PLAYWRIGHT_MODULE;
const { chromium } = await import(pw ? (path.isAbsolute(pw) ? pathToFileURL(pw).href : pw) : 'playwright');
const arg = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : null);
const only = arg('--only')?.split(',');
const modelDir = arg('--models') ? path.resolve(process.cwd(), arg('--models')) : null;
const roomDir = arg('--room') ? path.resolve(process.cwd(), arg('--room')) : null;
const photo = arg('--photo');
const set = Number(arg('--set') || 1);

const server = await createServer({ root, logLevel: 'error', server: { port: 5193, strictPort: false, hmr: false } }); // hmr 끔: 그리는 중 다른 파일이 바뀌어도 페이지가 새로 고쳐지지 않게
await server.listen();
const base = server.resolvedUrls.local[0];
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader'], ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}) });
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('page error:', e.message));
  page.on('console', (m) => { if (m.type() === 'error') console.error('console:', m.text()); });
  if (!process.argv.includes('--no-png')) {
    await page.goto(`${base}scripts/furniture-png/paint.html`);
    await page.waitForFunction(() => window.paintReady, null, { timeout: 60000 });
    const pngs = await page.evaluate((o) => window.renderAll(o), only);
    await mkdir(path.join(root, 'public/textures/furniture'), { recursive: true });
    for (const [file, url] of Object.entries(pngs)) {
      const out = path.join(root, 'public/textures/furniture', `${file}.png`);
      await writeFile(out, Buffer.from(url.split(',')[1], 'base64'));
      console.log('wrote', path.relative(root, out));
    }
  }
  if (modelDir) {
    await mkdir(modelDir, { recursive: true });
    await page.goto(`${base}scripts/furniture-png/model.html`);
    await page.waitForFunction(() => window.modelReady, null, { timeout: 60000 });
    const { default: CATALOG } = await import(pathToFileURL(path.join(root, '../shared/items.json')).href, { with: { type: 'json' } });
    for (const it of CATALOG.items.filter((i) => i.png && (!only || only.includes(i.id)))) {
      const url = await page.evaluate((id) => window.shoot(id), it.id);
      const out = path.join(modelDir, `${it.id}.png`);
      await writeFile(out, Buffer.from(url.split(',')[1], 'base64'));
      console.log('model', out);
    }
  }
  if (roomDir) {
    await mkdir(roomDir, { recursive: true });
    await page.goto(`${base}scripts/furniture-png/room.html`);
    await page.waitForFunction(() => window.roomReady, null, { timeout: 60000 });
    const check = await page.evaluate((k) => window.checkLayout(k), set);
    if (check.errs.length || check.missing.length) console.error('배치 확인:', JSON.stringify(check));
    for (const view of ['front', 'top']) {
      const url = await page.evaluate(([v, k]) => window.shootRoom(1600, 1000, v, k), [view, set]);
      await writeFile(path.join(roomDir, `room-${view}.png`), Buffer.from(url.split(',')[1], 'base64'));
      console.log('room', view);
    }
    if (photo) {
      const src = `data:image/png;base64,${(await readFile(photo)).toString('base64')}`;
      const url = await page.evaluate(([p, k]) => window.sheet(p, k), [src, set]);
      await writeFile(path.join(roomDir, 'compare.png'), Buffer.from(url.split(',')[1], 'base64'));
      console.log('compare sheet');
    }
  }
} finally {
  await browser.close();
  await server.close();
}

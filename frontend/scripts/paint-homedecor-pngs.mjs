// 논현 홈데코 무늬 그림 PNG 만들기: scripts/homedecor-png/painters.js 의 그림을 브라우저에서 그려 public/textures/homedecor/<png>.png 로 저장
//  --only png,png  : 그 그림만 (shared/home-decor.json patterns 의 png)
//  --no-png        : 그림 PNG 는 건너뜀 (방 미리보기만)
//  --room <폴더>   : 무늬 바닥 · 벽지 · 문 · 계단을 모두 바른 2층집(4단계) 미리보기 room-front.png · room-door.png
//                    · 원본 비교 시트 compare.png (--photo <원본 사진>) — 저장소 밖 폴더에 (미리보기는 올리지 않음)
//  --decor k:id,.. : 미리보기에 바를 무늬 (예: wallpaperPattern:sage_floral,floorPattern:natural_wood · 없으면 처음 무늬 네 가지)
//  --furn id:x:z:rot;.. : 미리보기에 놓을 가구 (창문 · 러그 같은 그림 판 가구 확인)
//  실행: node scripts/paint-homedecor-pngs.mjs [--only wall-pink-tile] [--room <임시 폴더> --photo <사진>]  (Playwright 가 없으면 PLAYWRIGHT_MODULE 로 경로 지정)
import { writeFile, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const pw = process.env.PLAYWRIGHT_MODULE;
const { chromium } = await import(pw ? (path.isAbsolute(pw) ? pathToFileURL(pw).href : pw) : 'playwright');
const arg = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : null);
const only = arg('--only')?.split(',');
const roomDir = arg('--room') ? path.resolve(process.cwd(), arg('--room')) : null;
const photo = arg('--photo');
const decor = arg('--decor');
const furn = arg('--furn');

const server = await createServer({ root, logLevel: 'error', server: { port: 5194, strictPort: false, hmr: false } });
await server.listen();
const base = server.resolvedUrls.local[0];
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader'], ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}) });
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('page error:', e.message));
  page.on('console', (m) => { if (m.type() === 'error') console.error('console:', m.text()); });
  if (!process.argv.includes('--no-png')) {
    await page.goto(`${base}scripts/homedecor-png/paint.html`);
    await page.waitForFunction(() => window.paintReady, null, { timeout: 60000 });
    const pngs = await page.evaluate((o) => window.renderAll(o), only);
    await mkdir(path.join(root, 'public/textures/homedecor'), { recursive: true });
    for (const [file, url] of Object.entries(pngs)) {
      const out = path.join(root, 'public/textures/homedecor', `${file}.png`);
      await writeFile(out, Buffer.from(url.split(',')[1], 'base64'));
      console.log('wrote', path.relative(root, out));
    }
  }
  if (roomDir) {
    await mkdir(roomDir, { recursive: true });
    const q = new URLSearchParams({ ...(decor && { decor }), ...(furn && { furn }) }).toString();
    await page.goto(`${base}scripts/homedecor-png/room.html${q ? `?${q}` : ''}`);
    await page.waitForFunction(() => window.roomReady, null, { timeout: 60000 });
    const shots = {};
    for (const view of ['front', 'door']) {
      shots[view] = await page.evaluate((v) => window.shootRoom(1600, 1000, v), view);
      await writeFile(path.join(roomDir, `room-${view}.png`), Buffer.from(shots[view].split(',')[1], 'base64'));
      console.log('room', view);
    }
    if (photo) {
      const type = photo.toLowerCase().endsWith('.webp') ? 'webp' : photo.toLowerCase().endsWith('.png') ? 'png' : 'jpeg';
      const src = `data:image/${type};base64,${(await readFile(photo)).toString('base64')}`;
      const url = await page.evaluate(([p, f, d]) => window.sheet(p, f, d), [src, shots.front, shots.door]);
      await writeFile(path.join(roomDir, 'compare.png'), Buffer.from(url.split(',')[1], 'base64'));
      console.log('compare sheet');
    }
  }
} finally {
  await browser.close();
  await server.close();
}

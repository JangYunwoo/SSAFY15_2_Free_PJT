// ============================================================
//  배치형 단독주택: 사람 화면이 막는 장애물(건물 · 가로등 · 벤치 · 고가 기둥 같은 충돌체 + 문 · 입구 같은 상호작용 자리)을
//  서버 · 에이전트도 쓰게 → ../shared/home-obstacles.json (scripts/export-home-buildable.mjs 가 칸 지도에 섞음)
//
//  충돌체는 3D 장면을 지어야 생겨서 노드만으로는 못 구한다 → 개발 서버 화면을 브라우저로 띄워 window.__game.world 에서 뽑는다.
//  움직이는 것(NPC · 다른 집)은 빼려고 두 번(15초 간격) 찍어 둘 다 같은 자리에 있는 것만 남긴다. 장식(decor: 나무 · 덤불)은 사람도 무시.
//  실행:  npx vite --port 5391 --strictPort  (다른 창)  →  node scripts/bake-home-obstacles.mjs [http://localhost:5391/]
//         그 뒤  node scripts/export-home-buildable.mjs   ·   node ../agents/tools/bake-homespots.mjs
//  playwright 가 없으면 PLAYWRIGHT_MODULE=<playwright 폴더 경로> 로 알려 준다.
//  지도 · 소품이 바뀌면 다시 굽는다 (tests/homeSites.test.js 는 칸 지도 = 지도 + 이 파일인지 검사).
// ============================================================
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { SeoulMap } from '../src/game/seoulMap.js';
import { buildableMask, homeBlockers } from '../src/game/homeSites.js';

const url = process.argv[2] || 'http://localhost:5391/';
const mod = process.env.PLAYWRIGHT_MODULE ? (await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE + '/index.js').href)).default : await import('playwright');
const { chromium } = mod.chromium ? mod : mod.default;

const browser = await chromium.launch({ args: ['--use-gl=angle', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.goto(url, { waitUntil: 'domcontentloaded' });
for (let i = 0; i < 120 && !(await page.evaluate(() => !!window.__game?.world)); i++) await page.waitForTimeout(2000);
if (!(await page.evaluate(() => !!window.__game?.world))) throw new Error('게임 화면(window.__game.world)이 뜨지 않았어요 — 개발 서버(vite)인지 확인');
const snap = () => page.evaluate(() => {
  const g = window.__game, w = g.world, skip = new Set();
  for (const n of g.npcs?.values?.() || []) if (n?.npc?.collider) skip.add(n.npc.collider);
  for (const e of g.placedHomes?.items?.values?.() || []) { skip.add(e.collider); skip.add(e.interaction); skip.add(e.post); }
  const r3 = (v) => Math.round(v * 1000) / 1000;
  return {
    colliders: w.colliders.filter((c) => !c.decor && !skip.has(c)).map((c) => (c.type === 'c' ? ['c', r3(c.x), r3(c.z), r3(c.r)] : ['r', r3(c.x0), r3(c.z0), r3(c.x1), r3(c.z1)])),
    points: w.interactables.filter((it) => !it.hidden && !skip.has(it) && Number.isFinite(it.x) && Number.isFinite(it.z)).map((it) => ['p', r3(it.x), r3(it.z)]),
  };
});
await page.waitForTimeout(5000);
const a = await snap();
await page.waitForTimeout(15000);
const b = await snap();
await browser.close();

const still = (xs, ys) => { const seen = new Set(ys.map((v) => v.join())); return [...new Set(xs.map((v) => v.join()))].filter((k) => seen.has(k)).map((k) => k.split(',').map((v, i) => (i ? +v : v))); };
// 칸 지도(장애물 빼기 전)의 지을 수 있는 칸에 닿는 것만 (파일 크기 · 나머지는 이미 못 짓는 땅)
const map = new SeoulMap(), base = homeBlockers(map, { colliders: [], points: [] }), open = buildableMask(map, base);
const { NX, HX, HZ } = await import('../src/game/mapConst.js');
const touchesOpen = (x0, z0, x1, z1) => { for (let tz = Math.floor(z0 + HZ); tz <= Math.floor(z1 + HZ); tz++) for (let tx = Math.floor(x0 + HX); tx <= Math.floor(x1 + HX); tx++) if (open[tz * NX + tx]) return true; return false; };
const box = (o) => (o[0] === 'c' ? [o[1] - o[3], o[2] - o[3], o[1] + o[3], o[2] + o[3]] : o[0] === 'r' ? o.slice(1) : [o[1] - 1, o[2] - 1, o[1] + 1, o[2] + 1]);
const keep = (o) => touchesOpen(...box(o));
const colliders = still(a.colliders, b.colliders).filter(keep).sort(), points = still(a.points, b.points).filter(keep).sort();
const out = new URL('../../shared/home-obstacles.json', import.meta.url);
fs.writeFileSync(out, JSON.stringify({ note: 'frontend/scripts/bake-home-obstacles.mjs 로 만듦. 손으로 고치지 않는다', colliders, points }) + '\n');
console.log('wrote', out.pathname, `충돌체 ${colliders.length} · 상호작용 자리 ${points.length}`);

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
const { DECOR, PARTS, STAIRS_MIN_LEVEL, TILE_M, decorImage, decorOf, decorPatch, patternKey, patternOf, patternsOf, windowArt } = await import('../src/game/homeDecor.js');

const png = (name) => new URL(`../public/textures/${name.includes('/') ? '' : 'homedecor/'}${name}.png`, import.meta.url); // homeDecor.decorImage 와 같은 곳
// PNG 머리에서 가로 · 세로 (IHDR)
const size = (name) => { const b = readFileSync(png(name)); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };

test('home-decor patterns: one item per part, sold alone, with a painted png of the agreed size', () => {
  const sizes = { wallpaper: [512, 512], floor: [512, 512], door: [512, 768], stairs: [512, 256], window: [1024, 1024] };
  for (const part of PARTS) {
    const list = patternsOf(part);
    assert.ok(list.length >= 1, part);
    for (const p of list) {
      assert.match(p.id, /^[a-z0-9_]{1,40}$/); // 서버 · DB 와 같은 모양
      assert.ok(Number.isInteger(p.price) && p.price > 0, p.id);
      assert.ok(existsSync(png(p.png)), p.png);
      assert.deepEqual(size(p.png), sizes[part], p.png);
    }
  }
  assert.deepEqual(PARTS.map((part) => patternsOf(part)[0].name), ['핑크 타일 벽지', '라벤더 헤링본 바닥', '화이트 패널 문', '원목 조명 계단', '세이지 깅엄 커튼 원목 창문']);
  assert.equal(DECOR.wallpaper.patterns[0].baseboard, '#d98a90');
  assert.equal(STAIRS_MIN_LEVEL, 4); // 2층집 (home-sites.json levels: 4단계부터 floors 2)
  assert.ok(!('sets' in DECOR) && !('bundles' in DECOR)); // 세트 묶음 판매 없음
});

test('floral wallpapers carry a wood wainscot strip (sage a third, cream a quarter of the wall), plank floors are laid straight', () => {
  const wall = patternOf('wallpaper', 'sage_floral'), floor = patternOf('floor', 'natural_wood');
  assert.equal(wall.name, '세이지 플로럴 벽지');
  assert.equal(floor.name, '내추럴 원목 바닥');
  const [w, h] = size(wall.wainscot.png);
  assert.deepEqual([w, h], [512, 480]);
  assert.ok(Math.abs(wall.wainscot.height - h / w * TILE_M) < 1e-9); // 그림 비율 그대로 (가로 512px = TILE_M)
  assert.ok(Math.abs(wall.wainscot.height - 3.4 / 3) < 0.05); // 벽(3.4 m) 아래 3분의 1
  assert.equal(floor.angle, undefined); // 판이 방 좌우로
  assert.equal(patternOf('floor', 'lavender_herringbone').angle, 45);
  // 크림 플로럴 벽지: 진한 원목 벽판이 벽 아래 4분의 1 · 웜 원목 바닥도 똑바로
  const cream = patternOf('wallpaper', 'cream_floral'), warm = patternOf('floor', 'warm_wood');
  assert.equal(cream.name, '크림 플로럴 벽지');
  assert.equal(warm.name, '웜 원목 바닥');
  const [cw, ch] = size(cream.wainscot.png);
  assert.deepEqual([cw, ch], [512, 363]);
  assert.ok(Math.abs(cream.wainscot.height - ch / cw * TILE_M) < 1e-9);
  assert.ok(Math.abs(cream.wainscot.height - 3.4 / 4) < 0.01); // 벽(3.4 m) 아래 4분의 1
  assert.equal(warm.angle, undefined);
  // 세이지 몰딩 패널 벽지: 흰 가로 몰딩 띠 + 민트 회색 벽판이 벽 아래 3분의 1 · 위 몰딩 액자는 띠 ~ 천장 사이 딱 2줄 · 화이트워시 바닥은 판이 앞뒤로
  const molding = patternOf('wallpaper', 'sage_molding_panel'), wash = patternOf('floor', 'whitewash_wood');
  assert.equal(molding.name, '세이지 몰딩 패널 벽지');
  assert.equal(wash.name, '화이트워시 원목 바닥');
  const [mw, mh] = size(molding.wainscot.png);
  assert.deepEqual([mw, mh], [512, 484]);
  assert.ok(Math.abs(molding.wainscot.height - mh / mw * TILE_M) < 1e-9);
  assert.ok(Math.abs(molding.wainscot.height - 3.4 / 3) < 0.01);
  assert.equal(molding.rows, 2);
  assert.equal(molding.baseboard, '#f2f2ec');
  assert.equal(wash.angle, 90);
  assert.equal(patternOf('wallpaper', 'sage_floral').rows, undefined); // 다른 벽지는 바닥부터 1.2 m 마다 그대로
  // 아이보리 로즈 벽지: 크림 플로럴과 같은 구조 (원목 벽판이 벽 아래 4분의 1) · 바닥은 웜 원목 그대로 (새 바닥 없음)
  const ivory = patternOf('wallpaper', 'ivory_rose');
  assert.equal(ivory.name, '아이보리 로즈 벽지');
  assert.deepEqual(size(ivory.wainscot.png), [512, 363]);
  assert.equal(ivory.wainscot.height, cream.wainscot.height);
  assert.equal(ivory.baseboard, '#966a40');
  assert.equal(ivory.rows, undefined);
  // 따로 팔기: 무늬마다 값이 있고 같은 부분 안에서 id 가 겹치지 않음
  for (const part of PARTS) assert.equal(new Set(patternsOf(part).map((p) => p.id)).size, patternsOf(part).length, part);
});

test('decorOf maps server ids to patterns and ignores unknown ids', () => {
  const d = decorOf({ wallpaperPattern: 'pink_tile', floorPattern: 'nope', door: 'white_panel', stairs: null, window: 'lace_cafe' });
  assert.equal(d.wallpaper.png, 'wall-pink-tile');
  assert.equal(d.floor, null);
  assert.equal(d.door.png, 'door-white-panel');
  assert.equal(d.stairs, null);
  assert.equal(d.window.png, 'furniture/window-lace-cafe-curtain');
  assert.deepEqual(decorOf({}), { wallpaper: null, floor: null, door: null, stairs: null, window: null });
});

test('window styles swap the room windows using the furniture window art', () => {
  // 창문 = 방에 원래 있는 창 모양 바꾸기 (가구처럼 더 거는 게 아님) — 그림은 가구 창문 PNG 를 같이 씀
  assert.deepEqual(patternsOf('window').map((p) => p.id), ['sage_gingham', 'red_gingham', 'lace_cafe', 'white_frame', 'cream_curtain_rail']);
  assert.match(decorImage('furniture/window-white-frame'), /\/textures\/furniture\/window-white-frame\.png$/);
  assert.match(decorImage('wall-pink-tile'), /\/textures\/homedecor\/wall-pink-tile\.png$/);
  for (const p of patternsOf('window')) assert.match(p.sill, /^#[0-9a-f]{6}$/, p.id);
  // 그림 한 장 2 m · 창턱 아래 끝 912px — 크림 커튼은 커튼이 길어서 3 m · 700px (가구 창문 모형과 같은 자리)
  const art = windowArt(patternOf('window', 'sage_gingham')), cream = windowArt(patternOf('window', 'cream_curtain_rail'));
  assert.equal(art.span, 2);
  assert.ok(Math.abs(art.center - 400 * 2 / 1024) < 1e-9);
  assert.equal(cream.span, 3);
  assert.ok(Math.abs(cream.sillTop - 40 * 3 / 1024) < 1e-9);
});

test('decorPatch keeps color and pattern of the painted part only (one of a kind)', () => {
  assert.deepEqual(decorPatch('wallpaper', { wallpaper: null, wallpaperPattern: 'pink_tile', price: 400 }), { wallpaper: null, wallpaperPattern: 'pink_tile' });
  assert.deepEqual(decorPatch('floor', { floor: '#bfe3d0', price: 200 }), { floor: '#bfe3d0', floorPattern: null });
  assert.deepEqual(decorPatch('door', { door: 'white_panel' }), { door: 'white_panel' });
  assert.equal(patternKey('stairs'), 'stairs');
});

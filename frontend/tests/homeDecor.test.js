import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
const { DECOR, PARTS, STAIRS_MIN_LEVEL, decorOf, decorPatch, patternKey, patternsOf } = await import('../src/game/homeDecor.js');

const png = (name) => new URL(`../public/textures/homedecor/${name}.png`, import.meta.url);
// PNG 머리에서 가로 · 세로 (IHDR)
const size = (name) => { const b = readFileSync(png(name)); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };

test('home-decor patterns: one item per part, sold alone, with a painted png of the agreed size', () => {
  const sizes = { wallpaper: [512, 512], floor: [512, 512], door: [512, 768], stairs: [512, 256] };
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
  assert.deepEqual(PARTS.map((part) => patternsOf(part)[0].name), ['핑크 타일 벽지', '라벤더 헤링본 바닥', '화이트 패널 문', '원목 조명 계단']);
  assert.equal(DECOR.wallpaper.patterns[0].baseboard, '#d98a90');
  assert.equal(STAIRS_MIN_LEVEL, 4); // 2층집 (home-sites.json levels: 4단계부터 floors 2)
  assert.ok(!('sets' in DECOR) && !('bundles' in DECOR)); // 세트 묶음 판매 없음
});

test('decorOf maps server ids to patterns and ignores unknown ids', () => {
  const d = decorOf({ wallpaperPattern: 'pink_tile', floorPattern: 'nope', door: 'white_panel', stairs: null });
  assert.equal(d.wallpaper.png, 'wall-pink-tile');
  assert.equal(d.floor, null);
  assert.equal(d.door.png, 'door-white-panel');
  assert.equal(d.stairs, null);
  assert.deepEqual(decorOf({}), { wallpaper: null, floor: null, door: null, stairs: null });
});

test('decorPatch keeps color and pattern of the painted part only (one of a kind)', () => {
  assert.deepEqual(decorPatch('wallpaper', { wallpaper: null, wallpaperPattern: 'pink_tile', price: 400 }), { wallpaper: null, wallpaperPattern: 'pink_tile' });
  assert.deepEqual(decorPatch('floor', { floor: '#bfe3d0', price: 200 }), { floor: '#bfe3d0', floorPattern: null });
  assert.deepEqual(decorPatch('door', { door: 'white_panel' }), { door: 'white_panel' });
  assert.equal(patternKey('stairs'), 'stairs');
});

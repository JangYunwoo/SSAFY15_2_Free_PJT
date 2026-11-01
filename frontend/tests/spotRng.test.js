import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { spotRng } from '../src/game/rng.js';

const draw = (r, n = 4) => Array.from({ length: n }, () => r());

test('spotRng: 같은 자리는 늘 같은 난수, 다른 자리 난수를 얼마나 뽑든 영향 없음', () => {
  const a = draw(spotRng(2026, 10, 20));
  draw(spotRng(2026, 9, 20), 50); // 옆 칸에서 많이 뽑아도
  assert.deepEqual(draw(spotRng(2026, 10, 20)), a);
  assert.notDeepEqual(draw(spotRng(2026, 11, 20)), a);
  assert.notDeepEqual(draw(spotRng(2026, 20, 10)), a); // 좌표를 뒤집어도 다름
  assert.notDeepEqual(draw(spotRng(7, 10, 20)), a);
});

test('spotRng: 이웃 칸 첫 난수가 고르게 퍼짐', () => {
  const v = [];
  for (let z = 0; z < 60; z++) for (let x = 0; x < 60; x++) v.push(spotRng(2026, x, z)());
  const mean = v.reduce((s, x) => s + x, 0) / v.length;
  assert.ok(Math.abs(mean - 0.5) < 0.02, `mean ${mean}`);
  assert.ok(v.filter((x) => x < 0.1).length / v.length > 0.08);
});

test('나무 흩뿌리기는 칸마다 spotRng 를 씀 (섬 전체가 난수 하나를 이어 쓰지 않음)', async () => {
  const src = await readFile(new URL('../src/game/world.js', import.meta.url), 'utf8');
  const scatter = src.slice(src.indexOf('  scatter() {'), src.indexOf('  buildFlowers() {'));
  assert.match(scatter, /r = spotRng\(2026, tx, tz\)/);
  assert.doesNotMatch(scatter, /this\.r\b/);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ISLAND_THEMES, islandThemeFor } from '../src/racing/world/islandTheme.ts';

// 노원 카트 블록 서킷 = 바다 위 방파제 해안 도로 (world/seaCoast · Track.buildSeaCoast)
test('바다 테마: 노원 카트 서킷만 · 노원 F1 · GT3 코스는 농장섬 그대로', () => {
  assert.equal(islandThemeFor('seoul-isl-kart-nowon-v2').id, 'sea');
  assert.equal(islandThemeFor('seoul-isl-f1-nowon').id, 'farm');
  assert.equal(islandThemeFor('seoul-isl-gt3-nowon-rev').id, 'farm');
  assert.equal(islandThemeFor('seoul-isl-kart-gangnam-v2').id, 'blossom');
});

test('바다 테마: 해안 꾸미기 · 노을 하늘 값이 있고, 랜덤 · 오늘의 서킷에는 나오지 않음', () => {
  const sea = ISLAND_THEMES.sea;
  assert.equal(sea.coast, true);
  for (const k of ['top', 'mid', 'horizon', 'fog', 'sun', 'hemiSky', 'hemiGround']) assert.match(sea.sky[k], /^#[0-9a-f]{6}$/i, k);
  assert.equal(sea.sky.sunOffset.length, 3);
  for (let i = 0; i < 300; i++) assert.notEqual(islandThemeFor(`random-${i}`).id, 'sea');
});


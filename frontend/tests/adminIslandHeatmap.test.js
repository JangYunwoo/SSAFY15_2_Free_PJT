import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FARM_ISLAND } from '../src/game/farmIsland.js';
import { GANGWON_ISLAND } from '../src/game/seoulMap.js';
import { islandOf, islandBounds, splitByIsland, heatColor, heatLevel, hotspots } from '../admin/islandHeatmap.js';

// 관리자 섬 지도: 서버가 준 칸 개수를 게임과 같은 섬 범위로 서울 · 강원 · 농장섬에 나눈다

test('섬 가르기: 농장섬 · 강원 범위 안은 그 섬, 나머지는 서울', () => {
  assert.equal(islandOf(FARM_ISLAND.x, FARM_ISLAND.z), 'farm');
  assert.equal(islandOf(GANGWON_ISLAND.x, GANGWON_ISLAND.z), 'gangwon');
  assert.equal(islandOf(0, 0), 'seoul');
  assert.equal(islandOf(FARM_ISLAND.x + FARM_ISLAND.rx + 1, FARM_ISLAND.z), 'seoul', '농장섬 범위 바로 바깥');
});

test('칸 나누기: 칸 가운데로 섬을 정하고, 섬마다 합계 · 최댓값을 센다', () => {
  const cell = 2;
  const farm = [Math.floor(FARM_ISLAND.x / cell), Math.floor(FARM_ISLAND.z / cell)];
  const g = splitByIsland([[0, 0, 5], [1, 0, 3], [farm[0], farm[1], 7]], cell);
  assert.equal(g.seoul.total, 8);
  assert.equal(g.seoul.max, 5);
  assert.equal(g.farm.total, 7);
  assert.equal(g.gangwon.total, 0);
  assert.deepEqual(g.seoul.cells[0], { x: 0, z: 0, n: 5 });
  assert.deepEqual(splitByIsland(null, 2).seoul, { cells: [], total: 0, max: 0 });
});

test('지도 범위: 섬 범위를 감싸고, 서울은 강원 · 농장섬을 넣지 않는다', () => {
  const f = islandBounds('farm');
  assert.ok(f.x0 < FARM_ISLAND.x - FARM_ISLAND.rx && f.x1 > FARM_ISLAND.x + FARM_ISLAND.rx);
  const s = islandBounds('seoul');
  assert.ok(s.x1 < GANGWON_ISLAND.x - GANGWON_ISLAND.rx);
  assert.ok(s.x1 < FARM_ISLAND.x - FARM_ISLAND.rx);
});

test('색 눈금: 많을수록 진하고, 0 칸 · 최대 칸 · 범위 밖 값도 색이 나온다', () => {
  assert.equal(heatLevel(0, 10), 0);
  assert.equal(heatLevel(10, 10), 1);
  assert.equal(heatLevel(3, 0), 0);
  assert.ok(heatLevel(1, 100) > 0.1, '적은 칸도 보이게 로그 눈금');
  assert.match(heatColor(0), /^rgba\(59,130,246,0\.35\)$/);
  assert.match(heatColor(1), /^rgba\(220,38,38,0\.85\)$/);
  assert.match(heatColor(5), /^rgba\(220,38,38/);
});

test('붐빈 곳: 많은 순 · 비율 · 서울은 가까운 구 이름', () => {
  const g = splitByIsland([[0, 0, 1], [3, 3, 9]], 2).seoul;
  const hot = hotspots(g, 'seoul', 5);
  assert.equal(hot[0].n, 9);
  assert.equal(hot[0].share, 0.9);
  assert.match(hot[0].where, /구 근처$/);
  const farm = hotspots({ cells: [{ x: 0, z: 0, n: 2 }], total: 2 }, 'farm');
  assert.equal(farm[0].where, '농장섬');
});

test('섬 지도 탭: 관리자 화면에 있고, 지도 코드는 탭을 열 때만 받는다', () => {
  const view = readFileSync(new URL('../admin/IslandHeatmap.jsx', import.meta.url), 'utf8');
  assert.match(view, /import\('\.\/islandHeatmap\.js'\)/);
  assert.match(view, /\/admin\/heatmap\?days=/);
  assert.doesNotMatch(view, /^import .*seoulMap/m);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SeoulMap } from '../src/game/seoulMap.js';
import { HAN_PARKS } from '../src/game/hanParks.js';

test('반포한강공원만 밝은 회색 벽돌 바닥 (paveKind) · 공원 칸 땅 그림은 brickGray · 강변도로 건너편 잔디는 그대로', () => {
  assert.deepEqual(HAN_PARKS.filter((p) => p.paveKind).map((p) => [p.id, p.paveKind]), [['banpo', 'brickGray']]);
  const m = new SeoulMap(), ov = m.groundOverrides.find((o) => 9.5 >= o.x0 && 9.5 < o.x1 && 92.5 >= o.z0 && 92.5 < o.z1); // 반포 공원 가운데를 덮는 것 (농장섬 흙 마당 등 다른 덮어 칠하기와 순서 무관)
  assert.equal(ov.kind(9.5, 92.5, 'plaza'), 'brickGray', '공원 가운데');
  assert.equal(ov.kind(9.5, 103.5, 'grass'), 'grass', '강변도로 건너편 잔디');
});

test('쉼터 코너: 자판기 둘(장식) · 기둥 시계 · 쓰레기통 · 철제 벤치 · 낮은 펜스 · 배수구 · 스쿠터 · 가로등 · 나무 구덩이', () => {
  const src = readFileSync(new URL('../src/game/hanParkCityCorner.js', import.meta.url), 'utf8');
  for (const fn of ["vendingMachine(M, x, z, face, 'drink')", "vendingMachine(M, x, z, face, 'snack')", 'standClock(', 'trashBin(', 'ironBench(', 'lowFence(', 'drainGrate(', 'scooter(', 'ironLamp(', 'treePit(']) assert.ok(src.includes(fn), fn);
  assert.doesNotMatch(src, /interactables\.push\(\{[^}]*vend/, '자판기는 장식 (상호작용 없음)');
  assert.match(readFileSync(new URL('../src/game/hanParkScene.js', import.meta.url), 'utf8'), /cityCorner\(\{ world, m, M, tiles, deco, cx, cz, nx, nz/);
});

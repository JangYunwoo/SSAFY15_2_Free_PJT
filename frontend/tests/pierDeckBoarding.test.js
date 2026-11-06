import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { islandPierLayout } from '../src/game/islandPier.js';
import { interactionProximity } from '../src/game/interactionZone.js';
import { FARM_PIER } from '../src/game/farmIsland.js';

// 2026-11-06: 선착장 나무 데크 어디에 서든 '수상택시 타기' (예전엔 데크 끝 한 점 둘레 1.4칸에서만)
test('water taxi boarding works anywhere on the pier deck, not only at its tip', () => {
  const { rect, stand } = islandPierLayout(FARM_PIER);
  const item = { x: stand[0], z: stand[1], r: 1.4, area: rect, kind: 'watertaxi' };
  const landEnd = { x: (rect.x0 + rect.x1) / 2, z: FARM_PIER.dir < 0 ? rect.z1 - 0.1 : rect.z0 + 0.1 }; // 뭍 쪽 데크 끝
  assert.ok(Math.hypot(landEnd.x - stand[0], landEnd.z - stand[1]) > 1.4, '뭍 쪽 끝은 예전 반경 밖');
  assert.equal(interactionProximity(item, landEnd), 0);
  assert.equal(interactionProximity(item, { x: rect.x0 + 0.05, z: (rect.z0 + rect.z1) / 2 }), 0, '데크 가장자리');
  assert.equal(interactionProximity(item, { x: rect.x1 + 0.5, z: (rect.z0 + rect.z1) / 2 }), Infinity, '데크 옆 물 · 땅은 아님');

  const src = readFileSync(new URL('../src/game/watertaxi.js', import.meta.url), 'utf8');
  const pushes = src.split('\n').filter((l) => l.includes('world.interactables.push(') && l.includes("kind: 'watertaxi'"));
  assert.equal(pushes.length, 2, '서울 선착장 · 섬 선착장');
  for (const p of pushes) assert.match(p, /area: (pier\.rect|rect),/);
});

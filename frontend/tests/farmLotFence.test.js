import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { fenceParts, FENCE_GAP, FENCE_RAILS } from '../src/game/farmFence.js';
import { LOT_W, LOT_D } from '../src/game/farmTowerLayout.js';

test('farm lot fence has many posts all around plus two rails, merged into one mesh per floor', () => {
  const hw = LOT_W / 2 + 0.1, hd = LOT_D / 2 + 0.1;
  const parts = fenceParts(0, 0, hw, hd);
  const box = (g) => { g.computeBoundingBox(); const b = g.boundingBox; return { w: b.max.x - b.min.x, d: b.max.z - b.min.z, x: (b.max.x + b.min.x) / 2, z: (b.max.z + b.min.z) / 2 }; };
  const all = parts.map(box);
  const posts = all.filter((p) => p.w < 0.1 && p.d < 0.1);
  const rails = all.filter((p) => p.w > 1 || p.d > 1);
  assert.equal(rails.length, 4 * FENCE_RAILS.length, '네 변 × 가로대 두 줄');
  assert.ok(posts.length >= 30, `말뚝이 촘촘해야 함 (지금 ${posts.length}개)`);
  // 네 모서리에 말뚝 · 같은 자리에 겹친 말뚝 없음
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) assert.ok(posts.some((p) => Math.abs(p.x - sx * hw) < 1e-6 && Math.abs(p.z - sz * hd) < 1e-6), `모서리 ${sx},${sz}`);
  const keys = new Set(posts.map((p) => `${p.x.toFixed(3)},${p.z.toFixed(3)}`));
  assert.equal(keys.size, posts.length, '겹친 말뚝 없음');
  // 말뚝 사이 간격이 FENCE_GAP 근처
  const south = posts.filter((p) => Math.abs(p.z - hd) < 1e-6).map((p) => p.x).sort((a, b) => a - b);
  for (let i = 1; i < south.length; i++) assert.ok(Math.abs(south[i] - south[i - 1] - FENCE_GAP) < 0.1);
  const src = readFileSync(new URL('../src/game/farmTowerInterior.js', import.meta.url), 'utf8');
  assert.match(src, /fenceMesh\(fence, S\)/, '층 울타리는 메시 하나로');
});

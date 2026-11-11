// 수족관 꾸밈: 해초 다발 · 미역 · 조약돌 · 공기 방울 · 높은 등급 물고기 둘레 빛 (예전: 막대 수초 · 테두리가 보이는 반투명 막)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AQUARIUMS } from '../src/game/aquariumSwim.js';
import { buildPlants, buildStones, buildBubbles, updateBubbles, buildAura, SWAY, rng } from '../src/game/furnitureModels/aquariumDecor.js';

test('수초: 수조마다 한 메시 · 흔들림 값(aSway) · 물 안에만 · 같은 크기 수조는 같은 모습', () => {
  for (const { inner } of Object.values(AQUARIUMS)) {
    const m = buildPlants(inner);
    const g = m.geometry, pos = g.attributes.position;
    assert.equal(g.attributes.aSway.count, pos.count);
    assert.equal(g.attributes.color.count, pos.count);
    g.computeBoundingBox();
    const b = g.boundingBox;
    assert.ok(b.min.y >= 0 && m.position.y + b.max.y <= inner.y0 + inner.h * 0.92 + 1e-6, '물 위로 안 나옴');
    assert.ok(b.min.x >= -inner.w / 2 + 0.055 && b.max.x <= inner.w / 2 - 0.055, '흔들려도 유리 밖으로 안 나옴 (x)');
    assert.ok(b.min.z >= -inner.d / 2 + 0.025 && b.max.z <= inner.d / 2 - 0.025, '흔들려도 유리 밖으로 안 나옴 (z)');
    const sway = g.attributes.aSway.array;
    assert.ok(sway.some((v, i) => i % 2 === 0 && v > 0) && sway.every((v, i) => i % 2 || v >= 0), '잎 끝만 흔들림');
    assert.deepEqual(buildPlants(inner).geometry.attributes.position.array, pos.array);
    assert.equal(m.material.customProgramCacheKey(), 'seoulisland-toon-sway');
  }
  const r1 = rng(3), r2 = rng(3);
  assert.equal(r1(), r2());
});

test('조약돌 · 방울: 바닥 위 · 방울은 물 안에서 올라감', () => {
  const { inner } = AQUARIUMS.aquarium_medium;
  const stones = buildStones(inner);
  const b = buildBubbles(inner, stones.userData.bubbleAt);
  updateBubbles(b, 1.3);
  const arr = b.instanceMatrix.array;
  for (let i = 0; i < b.count; i++) {
    const y = arr[i * 16 + 13];
    assert.ok(y > inner.y0 && y < inner.y0 + inner.h, `bubble ${i} y ${y}`);
  }
});

test('높은 등급 둘레 빛: 가장자리로 갈수록 옅은 빛 (막처럼 테두리가 보이던 툰 재질 구가 아님) · 시간 공유', () => {
  const a = buildAura({ length: 0.3, height: 0.1, width: 0.05 }, '#ffd23f');
  const mat = a.children[0].material;
  assert.ok(mat.isShaderMaterial && mat.blending === 2 /* Additive */ && !mat.depthWrite);
  assert.match(mat.fragmentShader, /pow\(f, 2\.2\)/);
  assert.equal(mat.uniforms.uT, SWAY.uSwayT);
  const src = readFileSync(new URL('../src/game/furnitureModels/aquarium.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /opacity: 0\.16/, '예전 막 재질');
  assert.doesNotMatch(src, /cylinder\(0\.012/, '예전 막대 수초');
  assert.match(src, /SWAY\.uSwayT\.value = t/);
});

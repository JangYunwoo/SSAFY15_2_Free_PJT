import assert from 'node:assert/strict';
import { test } from 'node:test';
import { WORLD_RENDER_DISTANCE, beyondDistance, isWorldSkyObject, usesWorldHorizon } from '../src/game/worldHorizon.js';
import { distanceCullExemptMaterial, toonMat } from '../src/game/toon.js';

test('world rendering uses the chosen 80-unit radius and keeps crossing models', () => {
  assert.equal(WORLD_RENDER_DISTANCE, 80);
  assert.equal(beyondDistance(80, 0, 0, 0, 0, WORLD_RENDER_DISTANCE), false);
  assert.equal(beyondDistance(81, 0, 0, 0, 0, WORLD_RENDER_DISTANCE), true);
  assert.equal(beyondDistance(81, 0, 2, 0, 0, WORLD_RENDER_DISTANCE), false);
  assert.equal(beyondDistance(48, 64, 0, 0, 0, WORLD_RENDER_DISTANCE), false);
  assert.equal(beyondDistance(49, 64, 0, 0, 0, WORLD_RENDER_DISTANCE), true);
});

test('distant sky clouds are exempt from terrain distance hiding', () => {
  assert.equal(beyondDistance(650, 0, 0, 0, 0, WORLD_RENDER_DISTANCE), true);
  assert.equal(isWorldSkyObject({ userData: { skyLayer: true } }), true);
  assert.equal(isWorldSkyObject({ userData: {} }), false);
});

test('the first tutorial cutscene restores the uncropped world view', () => {
  assert.equal(usesWorldHorizon('world', null), true);
  assert.equal(usesWorldHorizon('world', 'talk'), true);
  assert.equal(usesWorldHorizon('world', 'cutscene'), false);
  assert.equal(usesWorldHorizon('interior', 'cutscene'), false);
});

test('the Namsan tower night view draws the whole island while touring', () => {
  assert.equal(usesWorldHorizon('world', null, true), false);
  assert.equal(usesWorldHorizon('world', null, false), true);
});

test('filming performance comparison can toggle the 80-unit distance limit', () => {
  assert.equal(usesWorldHorizon('world', null, false, true), true);
  assert.equal(usesWorldHorizon('world', null, false, false), false);
  assert.equal(usesWorldHorizon('interior', null, false, true), false);
});

test('landmark exemption keeps the shared source material clipped', () => {
  const shared = toonMat('#ffffff');
  const exempt = distanceCullExemptMaterial(shared);
  const shader = {
    uniforms: {},
    vertexShader: '#include <common>\n#include <project_vertex>',
    fragmentShader: '#include <common>\n#include <clipping_planes_fragment>',
  };
  shared.onBeforeCompile(shader);
  assert.notEqual(exempt, shared);
  assert.equal(exempt.onBeforeCompile, shared.onBeforeCompile);
  assert.match(shader.fragmentShader, /uniform float uRenderRadius/);
  assert.match(shader.fragmentShader, /#ifndef NO_DISTANCE_CULL/);
  assert.equal(Object.hasOwn(exempt.defines, 'NO_DISTANCE_CULL'), true);
  assert.equal(Object.hasOwn(shared.defines ?? {}, 'NO_DISTANCE_CULL'), false);
  exempt.dispose();
  shared.dispose();
});

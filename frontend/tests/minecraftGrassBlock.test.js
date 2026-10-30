import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { ACTOR, PERSON, SeoulMap } from '../src/game/seoulMap.js';
import { groundMasks, visibleTerrain, surfacePassable } from '../src/game/terrainSurface.js';
import { WALK_SPEED } from '../src/game/movementSpeed.js';
import { acrossOf, bridgeDeckSpans } from '../src/game/bridgePiers.js';
import { U } from '../src/game/toon.js';
import { GRASS_BLOCK, onGrassBlock, grassBlockStep, grassBlockLanding, grassBlockResume, buildGrassBlock } from '../src/game/minecraftGrassBlock.js';

test('isolated island becomes a pixel block while the shore remains', () => {
  const map = new SeoulMap(), masks = groundMasks(map);
  assert.equal(visibleTerrain(map, masks.land, masks.stream, -102, 28), false);
  assert.equal(visibleTerrain(map, masks.land, masks.stream, -100.4, 29.6), true);
  const scene = new THREE.Scene(), mesh = buildGrassBlock(scene);
  assert.equal(scene.children.includes(mesh), true);
  assert.ok(Math.abs(mesh.position.y + (GRASS_BLOCK.top - GRASS_BLOCK.bottom) / 2 - GRASS_BLOCK.top) < 1e-9);
  assert.equal(mesh.material[2].map.magFilter, THREE.NearestFilter);
  assert.equal(mesh.frustumCulled, false);
  for (const material of [mesh.material[0], mesh.material[2]]) {
    const shader = { uniforms: {}, vertexShader: '#include <common>\n#include <project_vertex>', fragmentShader: '#include <common>\n#include <fog_fragment>\n#include <clipping_planes_fragment>' };
    material.onBeforeCompile(shader);
    assert.equal(shader.uniforms.uCurve, U.uCurve);
    assert.match(shader.vertexShader, /mvPosition\.y -= mvPosition\.z \* mvPosition\.z \* uCurve/);
  }
});

test('the entire block footprint is in water and clear of the bridge', () => {
  const map = new SeoulMap(), masks = groundMasks(map);
  const bridge = bridgeDeckSpans(map).decks.find((b) => b.name === '가양대교');
  assert.ok(bridge);
  const half = GRASS_BLOCK.size / 2;
  for (const dx of [-half, 0, half]) for (const dz of [-half, 0, half]) {
    const x = GRASS_BLOCK.x + dx, z = GRASS_BLOCK.z + dz;
    assert.equal(visibleTerrain(map, masks.land, masks.stream, x, z), false);
    assert.equal(!!map.hanDeckAt(x, z), false);
    assert.ok(acrossOf(bridge, x, z) > bridge.hw + 0.25, 'block clears the bridge railing');
  }
  assert.ok(GRASS_BLOCK.bottom < -0.55, 'block extends below the water surface');
});

test('normal jump can cross the water to the block and back', () => {
  const map = new SeoulMap(), masks = groundMasks(map);
  const world = { clearOfColliders: () => true, canWalk: (x, z) => surfacePassable(map, masks.land, masks.stream, x, z, 0.3, true), walkY: () => 0 };
  function jump(start, target) {
    const safe = { ...start }, p = { ...start, y: onGrassBlock(start.x, start.z) ? GRASS_BLOCK.top : 0 };
    let vy = 8.2 * PERSON;
    for (let i = 0; i < 120; i++) {
      const dt = 1 / 120, dx = target.x - p.x, dz = target.z - p.z, distance = Math.hypot(dx, dz);
      if (distance > 0.02) {
        const d = Math.min(distance, WALK_SPEED * ACTOR * dt), nx = p.x + dx / distance * d, nz = p.z + dz / distance * d;
        if (world.canWalk(nx, nz) || grassBlockStep(world, nx, nz, p.y, true, safe)) { p.x = nx; p.z = nz; }
      }
      vy -= 26 * PERSON * dt; p.y += vy * dt;
      const floor = onGrassBlock(p.x, p.z) ? GRASS_BLOCK.top : 0;
      if (p.y <= floor) return grassBlockLanding(world, p.x, p.z, safe);
    }
    assert.fail('jump did not land');
  }
  const shore = { x: -100.4, z: 29.6 }, target = { x: GRASS_BLOCK.x, z: GRASS_BLOCK.z };
  const landed = jump(shore, target);
  assert.equal(onGrassBlock(landed.x, landed.z), true);
  assert.equal(landed.y, GRASS_BLOCK.top);
  const returned = jump(landed, shore);
  assert.equal(world.canWalk(returned.x, returned.z), true);
  assert.equal(returned.y, 0);
});

test('jump reaches the top without allowing walking over water or through the block', () => {
  const world = { clearOfColliders: () => true, canWalk: (x, z) => x >= -100.6 && z >= 29.4, walkY: () => 0 };
  const { x, z, top } = GRASS_BLOCK;
  const shore = { x: -100.4, z: 29.6 }, block = { x, z };
  assert.equal(onGrassBlock(x, z), true);
  assert.equal(grassBlockStep(world, x, z, 0, false), false);
  assert.equal(grassBlockStep(world, x, z, top, true, shore), true);
  assert.equal(grassBlockStep(world, x, z, top, false), true);
  assert.equal(grassBlockStep(world, x + 1, z, top, false), false);
  assert.equal(grassBlockStep(world, x + 1, z, top, true, shore), true);
  assert.equal(grassBlockStep(world, x + 1, z, top, true, block), true);
  assert.equal(grassBlockStep(world, x + 1, z, top, true, { x: -90, z: 20 }), false);
  assert.equal(grassBlockStep(world, x + 3, z, top, true, shore), false);
  assert.equal(grassBlockStep({ clearOfColliders: () => false }, x, z, top, true), false);
  assert.deepEqual(grassBlockLanding(world, x, z, shore), { ...block, y: top });
  assert.deepEqual(grassBlockLanding(world, shore.x, shore.z, block), { ...shore, y: 0 });
  assert.deepEqual(grassBlockLanding(world, x + 1, z, shore), { ...shore, y: 0 });
  assert.deepEqual(grassBlockLanding(world, x + 1, z, block), { ...block, y: top });
});


test('resume restores a saved block position and rejects open water or blocked positions', () => {
  const map = new SeoulMap(), masks = groundMasks(map);
  const world = {
    spawn: { x: 0, z: 0 },
    canWalk: (x, z, rad) => surfacePassable(map, masks.land, masks.stream, x, z, rad, true),
    clearOfColliders: () => true,
    groundY: () => 0,
  };
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  const start = engine.indexOf('  function placeAtLastPos() {');
  const end = engine.indexOf('\n  // 거울', start);
  assert.ok(start >= 0 && end > start);
  const place = new Function('world', 'save', 'player', 'grassBlockResume', 'GRASS_BLOCK', `
    let yaw = 0;
    ${engine.slice(start, end)}
    placeAtLastPos();
    return yaw;
  `);
  const resume = (position) => {
    const player = { position: { set(x, y, z) { Object.assign(this, { x, y, z }); } }, rotation: {} };
    const yaw = place(world, { lastPosition: () => position }, player, grassBlockResume, GRASS_BLOCK);
    return { x: player.position.x, y: player.position.y, z: player.position.z, yaw };
  };
  assert.deepEqual(resume({ x: GRASS_BLOCK.x, z: GRASS_BLOCK.z, ry: 1 }), { x: GRASS_BLOCK.x, y: GRASS_BLOCK.top, z: GRASS_BLOCK.z, yaw: 1 });
  assert.deepEqual(resume({ x: -101.75, z: 28.25, ry: 1 }), { x: GRASS_BLOCK.x, y: GRASS_BLOCK.top, z: GRASS_BLOCK.z, yaw: 1 });
  assert.deepEqual(resume({ x: -102.4, z: 28.25, ry: 1 }), { x: 0, y: 0, z: 0, yaw: 0 });
  assert.deepEqual(resume({ x: -99, z: 27, ry: 1 }), { x: 0, y: 0, z: 0, yaw: 0 });
  world.clearOfColliders = () => false;
  assert.deepEqual(resume({ x: -101.75, z: 28.25, ry: 1 }), { x: 0, y: 0, z: 0, yaw: 0 });
  assert.deepEqual(resume({ x: GRASS_BLOCK.x, z: GRASS_BLOCK.z, ry: 1 }), { x: 0, y: 0, z: 0, yaw: 0 });
});

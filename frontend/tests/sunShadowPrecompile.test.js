// 타이틀 첫 프레임 · 해가 뜨고 질 때 셰이더를 새로 만들며 멈추지 않게 (engine.js 로딩 끝 · worldShadow.precompileOtherSunShadow)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { precompileOtherSunShadow } from '../src/game/worldShadow.js';

test('compiles the other sun-shadow variant and restores the live state at once', async () => {
  for (const start of [true, false]) {
    const sun = { castShadow: start }, seen = [];
    const renderer = { compileAsync: (object, camera, scene) => { seen.push([object, camera, scene, sun.castShadow]); return new Promise((r) => setTimeout(r, 5)); } };
    const done = precompileOtherSunShadow(renderer, 'chunk', 'scene', sun, 'camera');
    assert.equal(sun.castShadow, start, 'frames keep drawing with the real state');
    assert.deepEqual(seen, [['chunk', 'camera', 'scene', !start]], 'one chunk · island lights and fog · opposite shadow state');
    await done;
    assert.equal(sun.castShadow, start);
  }
});

test('a failed precompile never breaks the title', async () => {
  const sun = { castShadow: false };
  await precompileOtherSunShadow({ compileAsync: () => Promise.reject(new Error('lost context')) }, {}, {}, sun, {});
  await precompileOtherSunShadow({ compileAsync: () => { throw new Error('no gl'); } }, {}, {}, sun, {});
  assert.equal(sun.castShadow, false);
});

test('boot applies the island time of day before warming shaders, then warms the other variant', () => {
  const src = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const title = src.indexOf("  rebuildPlayer();\n  setMode('title');");
  assert.ok(title > 0);
  const tail = src.slice(title, title + 2500);
  const at = (s) => { const i = tail.indexOf(s); assert.ok(i >= 0, s); return i; };
  assert.ok(at('tickClock(0);') < at('dayNight.update(gameMinutes / 60, 0, camera);'));
  assert.ok(at('dayNight.update(gameMinutes / 60, 0, camera);') < at('await warmUp(world.scene, camera);'), 'night turns the sun shadow off before shaders are compiled');
  assert.ok(at('await preloadIslandSlowly(') < at('boot.finish();'));
  assert.ok(at('boot.finish();') < at('precompileOtherSunShadowSlowly();'), 'other variant compiles after the title is up');
  // 한꺼번에 컴파일하면 GPU 번역을 기다리며 0.8초 멈춤 → 섬 덩어리를 프레임마다 몇 개씩 · 새 프로그램 수를 세어 끊음
  const slow = src.slice(src.indexOf('async function precompileOtherSunShadowSlowly('), src.indexOf('async function precompileOtherSunShadowSlowly(') + 1500);
  assert.match(slow, /renderer\.info\.programs/);
  assert.match(slow, /precompileOtherSunShadow\(renderer, kid, world\.scene, world\.sun, camera\)/);
  assert.match(slow, /await Promise\.all\(waits\);\s*await nextFrame\(\);/);
});

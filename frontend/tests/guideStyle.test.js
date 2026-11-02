import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { GUIDE_ARRIVE_RADIUS, GUIDE_BLINK_SECONDS, guideArrowLook, guideArriveRadius, insideGuideCircle, trimPathToCircle } from '../src/game/guideStyle.js';

test('guide arrows cycle through the rainbow and pulse brightness about once a second', () => {
  const hues = new Set();
  for (let t = 0; t < 3; t += 0.25) hues.add(Math.round(guideArrowLook(t).hue * 10));
  assert.ok(hues.size >= 6, 'hue must sweep across the color wheel');
  const bright = guideArrowLook(0), dim = guideArrowLook(GUIDE_BLINK_SECONDS / 2), again = guideArrowLook(GUIDE_BLINK_SECONDS);
  assert.ok(bright.opacity > dim.opacity + 0.3 && bright.lightness > dim.lightness, 'pulse dims in the middle of the period');
  assert.ok(Math.abs(again.opacity - bright.opacity) < 1e-9, 'one pulse per GUIDE_BLINK_SECONDS');
  for (let t = -2; t < 5; t += 0.37) { const l = guideArrowLook(t); assert.ok(l.hue >= 0 && l.hue < 1 && l.opacity > 0 && l.opacity <= 1); }
});

test('arrival radius: checkpoint radius wins on foot, driving never shrinks below the car default', () => {
  assert.equal(guideArriveRadius('walk'), GUIDE_ARRIVE_RADIUS.walk);
  assert.equal(guideArriveRadius('walk', 9), 9);
  assert.equal(guideArriveRadius('car'), GUIDE_ARRIVE_RADIUS.car);
  assert.equal(guideArriveRadius('car', 2.6), GUIDE_ARRIVE_RADIUS.car);
  assert.equal(guideArriveRadius('car', 9), 9);
  assert.ok(GUIDE_ARRIVE_RADIUS.car > GUIDE_ARRIVE_RADIUS.walk);
});

test('arrival is entering the same circle that is drawn', () => {
  const goal = { x: 10, z: 0, r: 3 };
  assert.equal(insideGuideCircle(goal, goal.r, { x: 7.01, z: 0 }), true);
  assert.equal(insideGuideCircle(goal, goal.r, { x: 6.9, z: 0 }), false);
  assert.equal(insideGuideCircle(null, 3, { x: 0, z: 0 }), false);
});

test('arrows stop at the edge of the arrival circle', () => {
  const path = [{ x: 0, z: 0 }, { x: 5, z: 0 }, { x: 10, z: 0 }, { x: 10, z: 5 }];
  const trimmed = trimPathToCircle(path, { x: 10, z: 0 }, 3);
  assert.equal(trimmed.length, 3);
  assert.ok(Math.abs(trimmed.at(-1).x - 7) < 1e-3 && trimmed.at(-1).z === 0);
  assert.deepEqual(trimPathToCircle(path, { x: 0, z: 0 }, 1), [path[0]], 'already inside: nothing to draw');
  assert.equal(trimPathToCircle(path, null, 3), path);
});

test('every guide (main story blue, NPC orange, car, boat) shares one unlit glowing arrow style', () => {
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  assert.ok(!engine.includes("'#1769e0'"), 'no separate blue main-mission arrow color');
  assert.match(engine, /guideGlowMaterial\(\{ color: '#ff7a1a'/);
  assert.match(engine, /m\.toneMapped = false; m\.defines = \{ NO_GRADE: '' \}/);
  const hud = readFileSync(new URL('../src/components/WorldHud.jsx', import.meta.url), 'utf8');
  assert.ok(hud.includes('바닥의 반짝이는 화살표를 따라 가세요') && !hud.includes('주황 화살표'));
});

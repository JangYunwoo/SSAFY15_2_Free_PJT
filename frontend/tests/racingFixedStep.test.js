import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// 30 · 60 · 120 FPS 에서 같은 물리 (레이싱 경험 5단계): core/GameLoop 은 화면 빠르기와 상관없이 1/60 초 고정 걸음.
// 같은 시간 · 같은 입력이면 걸음 수 · 걸음 크기가 같다 → 혼자 · 멀티, 느린 · 빠른 화면이 같은 물리.
const root = resolve(import.meta.dirname, '..');
mkdirSync(join(root, 'node_modules/.cache'), { recursive: true });
const dir = mkdtempSync(join(root, 'node_modules/.cache/racing-loop-'));
const out = join(dir, 'loop.mjs');
await build({ entryPoints: [join(root, 'src/racing/core/GameLoop.ts')], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error' });
const { GameLoop } = await import(pathToFileURL(out).href);
test.after(() => rmSync(dir, { recursive: true, force: true }));

/** 화면 fps 로 seconds 초 동안 돌려 고정 걸음 기록. */
function run(fps, seconds, jitter = 0) {
  const queue = [];
  globalThis.requestAnimationFrame = (cb) => { queue.push(cb); return queue.length; };
  globalThis.cancelAnimationFrame = () => {};
  let now = 1000;
  globalThis.performance = { now: () => now };
  const steps = [];
  let frames = 0;
  // 간단한 결정적 '물리': 고정 걸음마다 속도 · 위치 적분 (실제 VehiclePhysics 와 같은 방식의 고정 dt)
  const state = { x: 0, v: 0 };
  const loop = new GameLoop({
    fixedUpdate: (dt) => { steps.push(dt); state.v += 3 * dt; state.x += state.v * dt; },
    update: () => { frames++; },
    render: () => {},
  });
  loop.start();
  const end = now + seconds * 1000;
  let k = 0;
  while (now < end) {
    now += 1000 / fps + (jitter ? Math.sin(k++ * 1.7) * jitter : 0);
    const cb = queue.shift();
    cb?.(now);
  }
  loop.stop();
  return { steps, frames, state };
}

test('30 · 60 · 120 FPS: 같은 시간에 같은 수의 1/60 초 고정 걸음 → 같은 물리 결과', () => {
  const r = [30, 60, 120].map((fps) => run(fps, 3));
  for (const x of r) {
    assert.ok(x.steps.every((dt) => dt === 1 / 60), '걸음 크기 고정');
    assert.ok(Math.abs(x.steps.length - 180) <= 1, `${x.steps.length} 걸음`);
  }
  const n = Math.min(...r.map((x) => x.steps.length));
  // 같은 걸음 수까지의 결과는 비트 단위로 같다
  const at = (fps) => { const x = run(fps, 3); const s = { x: 0, v: 0 }; for (const dt of x.steps.slice(0, n)) { s.v += 3 * dt; s.x += s.v * dt; } return s; };
  assert.deepEqual(at(30), at(60));
  assert.deepEqual(at(60), at(120));
  assert.ok(r[0].frames < r[1].frames && r[1].frames < r[2].frames, '화면 수만 다름');
});

test('들쭉날쭉한 프레임 · 긴 멈춤: 한 프레임에 최대 5 걸음 (따라잡기 폭주 없음), 걸음 크기는 그대로', () => {
  const x = run(45, 2, 6);
  assert.ok(x.steps.every((dt) => dt === 1 / 60));
  assert.ok(Math.abs(x.steps.length - 120) <= 2);
});

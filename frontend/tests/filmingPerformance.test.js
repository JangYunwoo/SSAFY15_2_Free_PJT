import assert from 'node:assert/strict';
import test from 'node:test';
import { createFilmingPerformanceSampler, filmingRecordingOverlay } from '../src/game/filmingPerformance.js';

test('촬영 성능 패널은 0.25초마다 새 FPS와 현재 프레임 렌더링 수치를 표시한다', () => {
  const sampler = createFilmingPerformanceSampler();
  for (let i = 0; i < 16; i++) {
    assert.equal(sampler.sample(i * 16, { triangles: 10, calls: 1 }), null);
  }
  assert.deepEqual(sampler.sample(256, { triangles: 123456, calls: 321 }), {
    fps: 63, triangles: 123456, draws: 321,
  });
  assert.equal(sampler.sample(272, { triangles: 1, calls: 1 }), null);
  sampler.reset();
  assert.equal(sampler.sample(1000, { triangles: 1, calls: 1 }), null);
  assert.equal(sampler.sample(1100, { triangles: 1, calls: 1 }), null);
});

test('녹화 영상에는 월드에서 선택한 성능 패널만 포함한다', () => {
  const filming = { panel: 'performance', performance: { fps: 60, triangles: 100, draws: 20 }, distanceLimitEnabled: false };
  assert.deepEqual(filmingRecordingOverlay(filming, 'world'), {
    performance: filming.performance, distanceLimitEnabled: false,
  });
  assert.equal(filmingRecordingOverlay({ ...filming, panel: 'filming' }, 'world'), null);
  assert.equal(filmingRecordingOverlay(filming, 'interior'), null);
});

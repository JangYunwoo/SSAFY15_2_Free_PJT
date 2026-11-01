import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CAMERA_KEYS, markTrailerSeen, titleOpacity, trailerCamera, trailerGrid, trailerSeen, TRAILER_SECONDS, TRAILER_SEEN_KEY } from '../src/racing/center/trailerPlan.ts';

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), m }; };

test('트레일러: 처음엔 안 봄 → 본 표시 뒤엔 다시 안 뜸', () => {
  const s = memory();
  assert.equal(trailerSeen(s), false);
  markTrailerSeen(s);
  assert.equal(s.m.get(TRAILER_SEEN_KEY), '1');
  assert.equal(trailerSeen(s), true);
});

test('트레일러: 저장소가 없거나 오류면 본 것으로 (매번 뜨지 않게) · 저장 오류도 삼킴', () => {
  assert.equal(trailerSeen(null), true);
  const broken = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  assert.equal(trailerSeen(broken), true);
  assert.doesNotThrow(() => markTrailerSeen(broken));
});

test('트레일러: 약 3초 · 카메라는 키 자리를 지나고 끝 뒤엔 마지막 자리', () => {
  assert.ok(TRAILER_SECONDS >= 2.5 && TRAILER_SECONDS <= 3.5);
  for (const k of CAMERA_KEYS) for (const a of ['x', 'y', 'z']) assert.ok(Math.abs(trailerCamera(k.t).pos[a] - k.pos[a]) < 1e-9);
  assert.deepEqual(trailerCamera(99).pos, CAMERA_KEYS.at(-1).pos);
  assert.deepEqual(trailerCamera(-1).pos, CAMERA_KEYS[0].pos);
  const mid = trailerCamera(0.65).pos;
  assert.ok(mid.x > CAMERA_KEYS[0].pos.x && mid.x < CAMERA_KEYS[1].pos.x);
});

test('트레일러: 내 차(0번)는 뒤에서 출발해 선두로 추월, 다른 차와 겹치지 않음', () => {
  const start = trailerGrid(4, 0), end = trailerGrid(4, TRAILER_SECONDS);
  assert.ok(start[0].z > start[1].z, '처음엔 뒤');
  assert.ok(end.slice(1).every((c) => end[0].z < c.z), '끝엔 선두');
  for (let t = 0; t <= TRAILER_SECONDS; t += 0.05) {
    const g = trailerGrid(4, t);
    for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) {
      assert.ok(Math.abs(g[i].x - g[j].x) > 1.9 || Math.abs(g[i].z - g[j].z) > 2.4, `t=${t.toFixed(2)} ${i}-${j} 겹침`);
    }
  }
  assert.equal(trailerGrid(0, 1).length, 0);
});

test('트레일러: 제목은 중반에 나타나 끝에서 사라짐', () => {
  assert.equal(titleOpacity(0.5), 0);
  assert.ok(titleOpacity(2.3) > 0.9);
  assert.ok(titleOpacity(TRAILER_SECONDS) < 0.05);
});

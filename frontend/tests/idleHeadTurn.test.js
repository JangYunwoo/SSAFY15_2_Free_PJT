import test from 'node:test';
import assert from 'node:assert/strict';

// 캐릭터 얼굴 캔버스 흉내 (node 에는 DOM 이 없음)
const ctx2d = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {}, width: 1 })), set: (o, k, v) => { o[k] = v; return true; } });
globalThis.document ??= { createElement: () => ({ style: {}, width: 0, height: 0, getContext: () => ctx2d }) };
const { Avatar, defaultLook } = await import('../src/game/character.js');

test('가만히 서 있을 때 고개 돌리기가 몇 초마다 툭 꺾이지 않음 (캐릭터가 혼자 흔들려 보임)', () => {
  // 고개를 크게 돌리다 작게 돌리는 쪽으로 바뀔 때 목표가 한 번에 바뀌면 고개가 순간 10배 빨리 꺾였음 (약 13.7초마다)
  const av = new Avatar({ ...defaultLook(), gender: 'f', hairStyle: 'bob' });
  const dt = 1 / 60;
  let prev = av.joints.head.rotation.y, max = 0;
  for (let i = 1; i < 60 * 60; i++) {
    av.animate(dt, i * dt, {});
    const y = av.joints.head.rotation.y;
    if (i > 60) max = Math.max(max, Math.abs(y - prev) / dt);
    prev = y;
  }
  assert.ok(max < 0.4, `고개 도는 빠르기 최대 ${max.toFixed(2)} rad/s`);
});

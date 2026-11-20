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

for (const [pose, angle] of [[1, 0.1], [4, -0.16]]) {
  test(`고개 갸웃 자세 ${pose}: 프레임 속도가 번갈아 바뀌어도 머리가 떨리지 않는다`, () => {
    const av = new Avatar({ ...defaultLook(), gender: 'f', hairStyle: 'bob' });
    av.fidget = { t: 100, pose, cur: pose, w: 1 };
    let time = 0, previous = av.joints.head.rotation.z, maxSpeed = 0;
    for (let i = 0; i < 240; i++) {
      const dt = i % 2 ? 1 / 30 : 1 / 120;
      time += dt;
      av.animate(dt, time, { fidget: true });
      const tilt = av.joints.head.rotation.z;
      if (i > 120) maxSpeed = Math.max(maxSpeed, Math.abs(tilt - previous) / dt);
      previous = tilt;
    }
    assert.ok(maxSpeed < 0.2, `고개 기울기 변화 ${maxSpeed.toFixed(3)} rad/s`);
    assert.ok(Math.abs(previous - angle) < 0.001, '갸웃 자세의 목표 각도를 유지한다');

    // 이동을 시작하면 갸웃 자세를 해제하고 이동 기본 자세로 돌아온다.
    for (let i = 0; i < 240; i++) {
      const dt = i % 2 ? 1 / 30 : 1 / 120;
      time += dt;
      av.animate(dt, time, { moving: true, fidget: true });
    }
    assert.equal(av.fidget.pose, 0);
    assert.ok(Math.abs(av.joints.head.rotation.z) < 0.001);
  });
}

test('갸웃하지 않을 때는 천천히 고개를 기울이는 기본 대기 동작을 유지한다', () => {
  const av = new Avatar({ ...defaultLook(), gender: 'f', hairStyle: 'bob' });
  av.fidget = { t: 100, pose: 2, cur: 2, w: 1 };
  let time = 0, previous = 0, maxSpeed = 0, maxTilt = 0;
  for (let i = 0; i < 480; i++) {
    const dt = i % 2 ? 1 / 30 : 1 / 120;
    time += dt;
    av.animate(dt, time, { fidget: true });
    const tilt = av.joints.head.rotation.z;
    maxSpeed = Math.max(maxSpeed, Math.abs(tilt - previous) / dt);
    maxTilt = Math.max(maxTilt, Math.abs(tilt));
    previous = tilt;
  }
  assert.ok(maxSpeed < 0.1);
  assert.ok(maxTilt > 0.04 && maxTilt <= 0.05);
});

test('자리 비움 졸기에서는 대기 상하 움직임과 착석 튕김을 적용하지 않는다', () => {
  const av = new Avatar({ ...defaultLook(), gender: 'f', hairStyle: 'bob' });
  const dt = 1 / 60;
  const drops = [];
  for (let i = 1; i <= 120; i++) {
    const time = i * dt;
    av.animate(dt, time, { dozing: true, fidget: false });
    drops.push(av.dozePose(dt, time, true));
  }
  assert.ok(Math.abs(av.torso.position.y) < 1e-6, '자리 비움 중 몸통이 위아래로 흔들리지 않는다');
  for (const drop of drops.slice(-30)) assert.ok(Math.abs(drop - drops.at(-1)) < 1e-9, '앉은 뒤 높이가 다시 튀지 않는다');
});

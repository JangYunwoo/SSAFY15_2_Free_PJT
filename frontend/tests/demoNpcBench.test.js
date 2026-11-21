import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { DEMO_NPC_BENCH, DEMO_NPC_BENCH_SEATS, buildDemoNpcBench } from '../src/game/demoNpcBench.js';

// 서버 DemoTrio.DEFS 의 평소 자리 (code → [x, z, yaw, anim])
const java = readFileSync(new URL('../../backend/src/main/java/com/ssafy/seoulisland/demo/DemoTrio.java', import.meta.url), 'utf8');
const home = (code) => {
  const m = java.match(new RegExp(`new Def\\("${code}",\\s*"[^"]*",\\s*(?:"[^"]*"|[\\w.]+),\\s*(-?[\\d.]+),\\s*(-?[\\d.]+),\\s*(-?[\\d.]+),\\s*"(\\w+)"`));
  assert.ok(m, `DemoTrio.DEFS 에 ${code}`);
  return { x: Number(m[1]), z: Number(m[2]), yaw: Number(m[3]), anim: m[4] };
};

test('시연 NPC 현민 · 다영의 서버 평소 자리는 이 벤치 두 자리 (화면이 그 자리 판 높이에 앉힘 · others BENCH_SEAT_R 0.3 안)', () => {
  for (const [i, code] of [[0, 'hyunmin'], [1, 'jongbin']]) {
    const h = home(code), [sx, sz] = DEMO_NPC_BENCH_SEATS[i];
    assert.equal(h.anim, 'bench', `${code} 는 벤치에 앉아 있음`);
    assert.ok(Math.hypot(h.x - sx, h.z - sz) < 0.05, `${code} (${h.x}, ${h.z}) ↔ 자리 (${sx.toFixed(2)}, ${sz.toFixed(2)})`);
    assert.ok(Math.abs(h.yaw - DEMO_NPC_BENCH.ry) < 0.01, `${code} 는 벤치 앞(길 쪽)을 봄`);
  }
});

test('벤치는 앉기 자리 · 장식 충돌체 · 꽃 비움 자리를 남긴다', () => {
  const world = { interactables: [], colliders: [], addCollider(c) { this.colliders.push(c); }, scene: { add() {} }, groundY: () => 0 };
  buildDemoNpcBench(world);
  assert.equal(world.interactables.length, 1);
  assert.equal(world.interactables[0].kind, 'bench');
  assert.deepEqual(world.interactables[0].seats, DEMO_NPC_BENCH_SEATS.map((s) => [...s]));
  assert.equal(world.colliders.length, 3);
  assert.ok(world.colliders.every((c) => c.decor));
  assert.equal(world.flowerClear.length, 1);
});

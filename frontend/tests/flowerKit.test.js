import test from 'node:test';
import assert from 'node:assert/strict';
import { Merger } from '../src/game/city.js';
import { bloom, flowerPot, KINDS, rng } from '../src/game/flowerKit.js';

const ys = (M) => { const out = []; for (let i = 1; i < M.pos.length; i += 3) out.push(M.pos[i]); return out; };

test('꽃 키트: 광화문광장 꽃 여섯 종류를 화분 높이(y0)에 피우면 땅에 핀 꽃을 그대로 올린 모양', () => {
  for (const kind of [...KINDS, 'pansy']) {
    const ground = new Merger(), pot = new Merger();
    bloom(ground, kind, 0.3, -0.2, 0.7, rng(5));
    bloom(pot, kind, 0.3, -0.2, 0.7, rng(5), 0.4);
    assert.equal(pot.pos.length, ground.pos.length, kind);
    const a = ys(ground), b = ys(pot);
    assert.ok(a.every((y, i) => Math.abs(b[i] - (y + 0.4)) < 1e-6), `${kind}: 모든 조각이 0.4 위로`);
  }
});

test('꽃 키트: 줄기 배율 hk 를 줄이면 꽃송이 높이만 낮아짐 · 화분은 같은 seed 면 같은 모습', () => {
  const tall = new Merger(), short = new Merger();
  bloom(tall, 'cosmos', 0, 0, 0.7, rng(3));
  bloom(short, 'cosmos', 0, 0, 0.7, rng(3), 0, 0.5);
  assert.ok(Math.max(...ys(short)) < Math.max(...ys(tall)) - 0.05);
  const a = new Merger(), b = new Merger(), box = { x0: -0.3, x1: 0.3, z0: -0.1, z1: 0.1, y: 0.3, n: 6, seed: 9 };
  flowerPot(a, box); flowerPot(b, box);
  assert.deepEqual(a.pos, b.pos);
  assert.ok(Math.min(...ys(a)) >= 0.3 - 0.06, '흙(y) 위 (비스듬한 잎 끝만 흙 속으로 살짝)');
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { Merger, FLAT_SPLIT } from '../src/game/city.js';

const count = (fn) => { const M = new Merger(); fn(M); return M.geometry().attributes.position.count; };

// 휘는 지평선(toon.js: 꼭짓점마다 y -= 깊이² · uCurve)은 꼭짓점 사이를 곧게 이음
//  → 땅에 깐 넓은 판은 윗면 꼭짓점 간격이 1칸 이하여야 땅(1칸 격자) 밑으로 처지지 않음 (낮은 시점에서 땅이 비쳐 보이던 것)
test('땅에 깐 얇고 넓은 판은 윗면을 1칸 격자로 나눔 (청계광장 바닥 9 × 17칸 판)', () => {
  const M = new Merger();
  M.box(9, 0.03, 17, '#e2dbcc', 0, 0.015, 0);
  const p = M.geometry().attributes.position, xs = new Set(), zs = new Set();
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 0.02) { xs.add(p.getX(i).toFixed(3)); zs.add(p.getZ(i).toFixed(3)); }
  const gap = (s) => { const v = [...s].map(Number).sort((a, b) => a - b); return Math.max(...v.slice(1).map((x, i) => x - v[i])); };
  assert.ok(gap(xs) <= FLAT_SPLIT + 1e-6 && gap(zs) <= FLAT_SPLIT + 1e-6, `윗면 꼭짓점 간격 ${gap(xs)} × ${gap(zs)}`);
});

test('키 큰 상자 · 공중에 뜬 판은 나누지 않음 (같은 크기라도 땅에 깔 때만)', () => {
  assert.equal(count((M) => M.box(3, 1.2, 3, '#888888', 0, 0.6, 0)), count((M) => M.box(3, 1.2, 3, '#888888', 0, 5, 0)), '키 큰 상자는 높이와 상관없이 같은 모양');
  assert.ok(count((M) => M.box(6, 0.05, 6, '#888888', 0, 2.5, 0)) < count((M) => M.box(6, 0.05, 6, '#888888', 0, 0.025, 0)), '공중에 뜬 판은 나누지 않음');
});

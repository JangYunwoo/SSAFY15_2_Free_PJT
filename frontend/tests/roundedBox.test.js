// 둥근 상자를 빠르게 (roundedBox · toon.rbox): three RoundedBoxGeometry 와 정점 · 법선 · uv · 그룹이 비트 단위로 같음
import test from 'node:test';
import assert from 'node:assert/strict';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { roundedBox } from '../src/game/roundedBox.js';

const same = (a, b, name) => {
  assert.equal(a.length, b.length, name);
  const x = new Uint8Array(a.buffer, a.byteOffset, a.byteLength), y = new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
  assert.ok(x.every((v, i) => v === y[i]), name);
};

test('roundedBox matches RoundedBoxGeometry bit for bit', () => {
  const sizes = [[1, 1, 1], [0.045, 1.2, 0.3], [3.1, 0.2, 2.8], [0.5, 0.5, 0.05], [12.34, 7.5, 0.9], [0.06, 0.06, 0.06]];
  for (const [w, h, d] of sizes) for (const seg of [1, 2, 3]) for (const r of [0.02, 0.08, 0.16, 1]) {
    const a = new RoundedBoxGeometry(w, h, d, seg, r), b = roundedBox(w, h, d, seg, r), name = `${w}x${h}x${d} seg${seg} r${r}`;
    assert.equal(b.index, null, name);
    for (const k of ['position', 'normal', 'uv']) same(a.attributes[k].array, b.attributes[k].array, `${name} ${k}`);
    assert.deepEqual(b.groups, a.groups, name);
    assert.deepEqual(b.parameters, a.parameters, name);
    assert.equal(b.type, 'RoundedBoxGeometry');
  }
});

test('toon.rbox uses the fast rounded box', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../src/game/toon.js', import.meta.url), 'utf8');
  assert.match(src, /roundedBox\(w, h, d, rad < 0\.08 \? 1 : 2, rad\)/);
});

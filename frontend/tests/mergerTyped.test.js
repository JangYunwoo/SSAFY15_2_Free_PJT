// Merger 가 정점을 Float32Array 에 바로 씀 (섬 짓기 빠르게): 예전 방식(Vector3 + JS 배열 → Float32BufferAttribute)과 비트 단위로 같음
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { Merger } from '../src/game/city.js';
import { soft } from '../src/game/toon.js';

// 예전 Merger.add · geometry 그대로
function reference(parts) {
  const pos = [], nor = [], uv = [], col = [], lit = [], v = new THREE.Vector3(), n3 = new THREE.Matrix3(), c = new THREE.Color();
  for (const { geom, color, matrix, litNow = 0 } of parts) {
    const g = geom.index ? geom.toNonIndexed() : geom, p = g.attributes.position, nm = g.attributes.normal, u = g.attributes.uv;
    soft(color, c); n3.getNormalMatrix(matrix);
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(matrix); pos.push(v.x, v.y, v.z);
      v.fromBufferAttribute(nm, i).applyMatrix3(n3).normalize(); nor.push(v.x, v.y, v.z);
      if (u) uv.push(u.getX(i), u.getY(i)); else uv.push(0, 0);
      col.push(c.r, c.g, c.b); lit.push(litNow);
    }
  }
  return { position: new Float32Array(pos), normal: new Float32Array(nor), uv: new Float32Array(uv), color: new Float32Array(col), lit: lit.some((x) => x) ? new Float32Array(lit) : null };
}
const bytes = (a) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
function same(g, ref, name) {
  for (const k of ['position', 'normal', 'uv', 'color']) assert.deepEqual(bytes(g.attributes[k].array), bytes(ref[k]), `${name} ${k}`);
  if (ref.lit) assert.deepEqual(bytes(g.attributes.lit.array), bytes(ref.lit), `${name} lit`); else assert.equal(g.attributes.lit, undefined, name);
}
const mat = (x, y, z, ry, s = [1, 1, 1], rx = 0.3) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, 0.1)), new THREE.Vector3(...s));

test('typed Merger.add matches the old Vector3 + array merge bit for bit (scale · rotation · no uv · lit · perspective)', () => {
  const noUv = new THREE.SphereGeometry(1, 6, 4); noUv.deleteAttribute('uv');
  const persp = new THREE.Matrix4().makePerspective(-1, 1, 1, -1, 1, 10);
  const parts = [
    { geom: new THREE.BoxGeometry(1, 2, 3), color: '#ffcc88', matrix: mat(1.5, 0.2, -3.7, 0.7) },
    { geom: new THREE.CylinderGeometry(0.3, 0.5, 1, 9), color: '#3366aa', matrix: mat(-20.1, 3, 8.25, 2.1, [2, 0.5, 1.3]) },
    { geom: noUv, color: '#aaffaa', matrix: mat(0, 0, 0, 0, [0.1, 0.1, 0.1]), litNow: 1.42 },
    { geom: new THREE.TorusGeometry(1, 0.2, 5, 7), color: '#ff0000', matrix: persp },
  ];
  const m = new Merger();
  for (const p of parts) { m.litNow = p.litNow || 0; m.geom(p.geom, p.color); }
  // geom() 는 자기 행렬을 만들므로 add 로 직접 비교
  const m2 = new Merger();
  for (const p of parts) { m2.litNow = p.litNow || 0; m2.add(p.geom, p.color, p.matrix); }
  same(m2.geometry(), reference(parts), 'add');
  assert.equal(m2.pos.length, reference(parts).position.length);
  assert.ok(!m.empty && new Merger().empty);
});

test('interleaved attributes take the slow path with the same result', () => {
  const box = new THREE.BoxGeometry(1, 1, 1).toNonIndexed(), n = box.attributes.position.count;
  const data = new THREE.InterleavedBuffer(new Float32Array(n * 8), 8);
  for (let i = 0; i < n; i++) data.array.set([...box.attributes.position.array.slice(i * 3, i * 3 + 3), ...box.attributes.normal.array.slice(i * 3, i * 3 + 3), ...box.attributes.uv.array.slice(i * 2, i * 2 + 2)], i * 8);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.InterleavedBufferAttribute(data, 3, 0)); g.setAttribute('normal', new THREE.InterleavedBufferAttribute(data, 3, 3)); g.setAttribute('uv', new THREE.InterleavedBufferAttribute(data, 2, 6));
  const parts = [{ geom: g, color: '#123456', matrix: mat(2, 3, 4, 1.1) }, { geom: box, color: '#654321', matrix: mat(-1, 0, 1, 0.2) }];
  const m = new Merger(); for (const p of parts) m.add(p.geom, p.color, p.matrix);
  same(m.geometry(), reference(parts), 'interleaved');
});

test('append joins two mergers (residence round + plain boxes) like the old array concat', () => {
  const a = [{ geom: new THREE.BoxGeometry(2, 1, 1), color: '#ddccbb', matrix: mat(0, 1, 0, 0.5) }];
  const b = [{ geom: new THREE.BoxGeometry(0.2, 0.2, 0.2), color: '#88bbee', matrix: mat(1, 2, 3, 0), litNow: 1.5 }];
  const m = new Merger(), q = new Merger({ round: false });
  m.add(a[0].geom, a[0].color, a[0].matrix); q.litNow = 1.5; q.add(b[0].geom, b[0].color, b[0].matrix);
  m.append(q);
  same(m.geometry(), reference([...a, ...b]), 'append');
  const src = readFileSync(new URL('../src/game/residenceBuildings.js', import.meta.url), 'utf8');
  assert.match(src, /m\.append\(q\)/);
  assert.doesNotMatch(src, /\.concat\(q\[a\]\)/);
});

test('glow windows still get a lit value from the vertex count so far', () => {
  const m = new Merger();
  m.box(1, 1, 1, '#ffffff'); m.glow(0.5, 0.8, 0.05, '#bfe3ff', 1, 2, 3);
  const g = m.geometry(), lit = g.attributes.lit.array;
  assert.ok(lit[0] === 0 && lit[lit.length - 1] > 1);
});

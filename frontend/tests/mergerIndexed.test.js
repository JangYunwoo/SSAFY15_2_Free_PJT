// 섬을 짓는 동안 Merger 를 인덱스 지오메트리로 (같은 정점 공유 · 섬 정점의 절반 가까이가 중복이었음)
//  펼치면 예전(펼친) Merger 와 비트 단위로 같아야 함 · 큰 메시 쪼개기(splitBigMeshes)도 인덱스 메시를 같은 구역으로 쪼갬
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { Merger, setMergerIndexing, withIndexedTwin } from '../src/game/city.js';
import { roundedBox } from '../src/game/roundedBox.js';

const bytes = (a) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
// 인덱스 지오메트리를 펼친 속성 배열
function flatten(g) {
  const out = {};
  for (const [name, a] of Object.entries(g.attributes)) {
    if (!g.index) { out[name] = a.array; continue; }
    const s = a.itemSize, idx = g.index.array, arr = new a.array.constructor(idx.length * s);
    for (let i = 0; i < idx.length; i++) for (let c = 0; c < s; c++) arr[i * s + c] = a.array[idx[i] * s + c];
    out[name] = arr;
  }
  return out;
}
function sameFlat(a, b, name) {
  const fa = flatten(a), fb = flatten(b);
  assert.deepEqual(Object.keys(fa).sort(), Object.keys(fb).sort(), name);
  for (const k of Object.keys(fa)) assert.deepEqual(bytes(fa[k]), bytes(fb[k]), `${name} ${k}`);
}
// 섬에서 쓰는 모든 모양: 둥근 상자 · 각진 상자 · 바닥 판 · 기둥 · 공 · 한옥 지붕 · 창문(lit) · 인덱스 도형 · 펼친 새 도형
function fill(m) {
  m.box(1.2, 2, 0.8, '#ddccbb', 1, 1, 2, 0.4);
  m.box(0.02, 0.5, 0.5, '#aabbcc', 0, 0, 0);
  m.box(3.5, 0.1, 2.2, '#c8b89a', 0, 0.05, 0);
  m.cyl(0.2, 0.3, 1.5, '#887766', 2, 0.75, -1, 12);
  m.sphere(0.4, '#ff8866', -1, 1, 0); m.sphere(0.05, '#ffffff', 0, 2, 0);
  m.hanokRoof(2, 1.5, 0.6, '#555566', 3, 2, 3, 0.3);
  m.glow(0.5, 0.8, 0.05, '#bfe3ff', 1, 2, 3);
  m.box(0.6, 0.9, 0.06, '#bfe3ff', 4, 1, 0); // 창문으로 바뀌는 하늘색 판
  m.geom(new THREE.TorusGeometry(0.5, 0.1, 6, 8), '#33aa55', 0, 3, 0, 1.1); // 인덱스 도형
  m.geom(new THREE.ConeGeometry(0.3, 1, 5).toNonIndexed(), '#aa3355', 1, 3, 0); // 짝 없는 펼친 도형
  return m;
}

test('indexed Merger flattens to exactly the plain Merger output (all island shapes · window lit seeds)', () => {
  const plain = fill(new Merger({ indexed: false })).geometry();
  const idx = fill(new Merger({ indexed: true }));
  const g = idx.geometry();
  assert.ok(g.index, 'indexed geometry');
  assert.ok(g.attributes.position.count < plain.attributes.position.count / 2, `${g.attributes.position.count} shared vertices vs ${plain.attributes.position.count}`);
  assert.equal(g.index.count, plain.attributes.position.count);
  assert.ok(g.index.array instanceof Uint16Array, 'small mesh uses 16-bit index');
  sameFlat(g, plain, 'fill');
  assert.equal(g.boundingSphere.radius, plain.boundingSphere.radius);
  assert.ok(g.boundingSphere.center.equals(plain.boundingSphere.center));
});

test('append and round=false work the same in indexed mode', () => {
  const make = (indexed) => { const m = fill(new Merger({ indexed })), q = new Merger({ round: false, indexed }); q.box(0.2, 0.2, 0.2, '#88bbee', 1, 2, 3); q.glow(0.3, 0.6, 0.04, '#bfe3ff', 0, 1, 0); return m.append(q).geometry(); };
  sameFlat(make(true), make(false), 'append');
  assert.throws(() => new Merger({ indexed: true }).append(new Merger({ indexed: false })));
});

test('setMergerIndexing turns the default on only while set, and returns the previous value', () => {
  assert.equal(new Merger().indexed, false);
  const was = setMergerIndexing(true);
  try { assert.equal(new Merger().indexed, true); } finally { setMergerIndexing(was); }
  assert.equal(new Merger().indexed, false);
  const src = readFileSync(new URL('../src/game/world.js', import.meta.url), 'utf8');
  assert.match(src, /const wasIndexing = setMergerIndexing\(true\);\s*try \{ this\.buildIsland\(\); \} finally \{ setMergerIndexing\(wasIndexing\); \}/);
});

test('flat shapes keep an indexed twin with the same values', () => {
  for (const [name, g] of [['rbox', roundedBox(1.3, 0.7, 2.1, 2, 0.16)], ['rbox1', roundedBox(0.3, 0.2, 0.5, 1, 0.06)], ['cyl', withIndexedTwin(new THREE.CylinderGeometry(0.2, 0.4, 1, 18))]]) {
    const twin = g.userData.indexedTwin;
    assert.ok(twin?.index, name);
    for (const k of Object.keys(g.attributes)) assert.deepEqual(bytes(flatten(twin)[k]), bytes(g.attributes[k].array), `${name} ${k}`);
  }
});

test('big mesh chunks (splitBigMeshes · splitByCells): an indexed island mesh splits into the same chunks as the flat one', async () => {
  const { splitByCells } = await import('../src/game/meshChunks.js');
  // 섬 크기 판 (삼각형 5만 개 넘고 · 두 구역 넘게 넓음) · 정점색
  const plane = new THREE.PlaneGeometry(200, 160, 160, 170).rotateX(-Math.PI / 2);
  plane.setAttribute('color', new THREE.BufferAttribute(new Float32Array(plane.attributes.position.count * 3).map((_, i) => (i % 7) / 7), 3));
  const flat = splitByCells(plane.toNonIndexed(), 32), idx = splitByCells(plane, 32);
  assert.ok(flat.length > 4, `chunks ${flat.length}`);
  assert.equal(idx.length, flat.length);
  idx.forEach((g, i) => {
    assert.ok(g.index && !flat[i].index, 'chunk stays indexed');
    sameFlat(g, flat[i], `chunk ${i}`);
    assert.equal(g.boundingSphere.radius, flat[i].boundingSphere.radius);
  });
  const src = readFileSync(new URL('../src/game/world.js', import.meta.url), 'utf8');
  assert.match(src, /for \(const cg of splitByCells\(g, CHUNK\)\)/);
  assert.doesNotMatch(src, /if \(g\.index \|\| g\.groups\.length/, 'indexed meshes are no longer skipped');
});

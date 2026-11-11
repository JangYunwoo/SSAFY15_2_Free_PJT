// 섬 전체에 걸친 큰 합본 메시(강둑 · 다리)를 size 칸 구역으로 쪼갬 (world.splitBigMeshes)
//  삼각형마다 무게중심이 든 구역으로 · 구역 차례와 구역 안 삼각형 차례는 원래 차례대로
//  인덱스 메시면 구역마다 쓰는 정점만 처음 쓰는 차례로 모아 인덱스를 다시 매김 (펼치면 펼친 메시를 쪼갠 것과 같음)
import * as THREE from 'three';

export function splitByCells(g, size) {
  const idx = g.index ? g.index.array : null, P = g.attributes.position, tn = idx ? idx.length : P.count;
  const at = idx ? (t) => idx[t] : (t) => t; // 삼각형 t 번째 꼭짓점 → 정점
  const cells = new Map();
  for (let t = 0; t < tn; t += 3) {
    const a = at(t), b = at(t + 1), c = at(t + 2);
    const key = `${Math.floor((P.getX(a) + P.getX(b) + P.getX(c)) / 3 / size)},${Math.floor((P.getZ(a) + P.getZ(b) + P.getZ(c)) / 3 / size)}`;
    let list = cells.get(key);
    if (!list) cells.set(key, (list = []));
    list.push(t);
  }
  const out = [];
  for (const tris of cells.values()) {
    const cg = idx ? indexedCell(g, idx, tris) : flatCell(g, tris);
    cg.computeBoundingSphere();
    out.push(cg);
  }
  return out;
}

function flatCell(g, tris) {
  const cg = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(g.attributes)) {
    const s = a.itemSize, arr = new a.array.constructor(tris.length * 3 * s);
    tris.forEach((t, i) => arr.set(a.array.subarray(t * s, (t + 3) * s), i * 3 * s));
    cg.setAttribute(name, new THREE.BufferAttribute(arr, s, a.normalized));
  }
  return cg;
}

function indexedCell(g, idx, tris) {
  const remap = new Map(), order = [], local = new Uint32Array(tris.length * 3);
  let o = 0;
  for (const t of tris) for (let k = 0; k < 3; k++) {
    const v = idx[t + k]; let r = remap.get(v);
    if (r === undefined) { r = order.length; remap.set(v, r); order.push(v); }
    local[o++] = r;
  }
  const cg = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(g.attributes)) {
    const s = a.itemSize, src = a.array, arr = new src.constructor(order.length * s);
    order.forEach((v, i) => { for (let c = 0; c < s; c++) arr[i * s + c] = src[v * s + c]; });
    cg.setAttribute(name, new THREE.BufferAttribute(arr, s, a.normalized));
  }
  cg.setIndex(new THREE.BufferAttribute(order.length <= 65536 ? Uint16Array.from(local) : local, 1));
  return cg;
}

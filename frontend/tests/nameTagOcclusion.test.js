import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { NameTagOcclusion, canopyOf, cellsAlong, segmentHitsBox } from '../src/game/nameTagOcclusion.js';

// world.addCollider 와 같은 4m 칸 cgrid 를 가진 가짜 섬
function fakeWorld() {
  const world = { scene: new THREE.Scene(), cgrid: new Map(), colliders: [], treeList: [], treeMeshes: [], groundY: () => 0 };
  world.addCollider = (c) => {
    world.colliders.push(c);
    const [x0, x1, z0, z1] = c.type === 'c' ? [c.x - c.r, c.x + c.r, c.z - c.r, c.z + c.r] : [c.x0, c.x1, c.z0, c.z1];
    for (let gz = Math.floor(z0 / 4); gz <= Math.floor(z1 / 4); gz++) for (let gx = Math.floor(x0 / 4); gx <= Math.floor(x1 / 4); gx++) {
      const key = gx * 1000 + gz;
      if (!world.cgrid.has(key)) world.cgrid.set(key, []);
      world.cgrid.get(key).push(c);
    }
  };
  return world;
}
// 바닥이 y=0 인 상자 건물 (지붕 높이를 광선으로 잼) + 그 충돌체
function building(world, x, z, w, d, h) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial());
  m.position.set(x, h / 2, z); m.updateMatrixWorld(true);
  world.scene.add(m);
  world.addCollider({ type: 'r', x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 });
}
const cam = (x, y, z) => new THREE.Vector3(x, y, z);

test('선분이 상자를 지나는지 (slab)', () => {
  const box = { x0: -1, x1: 1, y0: 0, y1: 5, z0: -1, z1: 1 };
  assert.equal(segmentHitsBox(0, 2, -10, 0, 2, 10, box), true);
  assert.equal(segmentHitsBox(0, 8, -10, 0, 8, 10, box), false); // 위로 넘어감
  assert.equal(segmentHitsBox(3, 2, -10, 3, 2, 10, box), false); // 옆으로 비킴
  assert.equal(segmentHitsBox(0, 2, -10, 0, 2, -2, box), false); // 상자 앞에서 끝남
});

test('xz 선분이 지나는 4m 칸을 빠짐없이 돈다', () => {
  const keys = [];
  cellsAlong(1, 1, 13, 5, (k) => { keys.push(k); return false; });
  assert.equal(keys[0], 0 * 1000 + 0);
  assert.equal(keys.at(-1), 3 * 1000 + 1);
  assert.ok(keys.length >= 4 && keys.length <= 6);
  const back = [];
  cellsAlong(-3, -3, -9, 2, (k) => { back.push(k); return false; });
  assert.equal(back[0], -1 * 1000 + -1);
  assert.equal(back.at(-1), -3 * 1000 + 0);
});

test('높은 건물 뒤 주민 이름표는 가려지고, 카메라가 높거나 옆이면 보인다', () => {
  const world = fakeWorld();
  building(world, 0, 0, 6, 6, 8);
  const occ = new NameTagOcclusion(world);
  occ.frame();
  assert.equal(occ.occluded(cam(0, 3, -15), 0, 2.4, 10, 0), true); // 건물 정면 뒤
  occ.frame();
  assert.equal(occ.occluded(cam(0, 40, -15), 0, 2.4, 10, 0), false); // 위에서 내려다봄
  assert.equal(occ.occluded(cam(10, 3, -15), 10, 2.4, 10, 0), false); // 건물 옆으로 보임
});

test('낮은 담 · 작은 소품 · 장식 충돌체는 가리지 않는다', () => {
  const world = fakeWorld();
  building(world, 0, 0, 6, 6, 1.2); // 낮은 화단 턱
  world.addCollider({ type: 'c', x: 0, z: 5, r: 0.3 }); // 가로등
  world.addCollider({ type: 'r', x0: -20, x1: 20, z0: -2, z1: 8, decor: true }); // 공원 장식 구역
  world.addCollider({ type: 'r', x0: -5, x1: 5, z0: 2, z1: 4, pool: true });
  const occ = new NameTagOcclusion(world);
  occ.frame();
  assert.equal(occ.occluded(cam(0, 3, -15), 0, 2.4, 10, 0), false);
});

test('나무 충돌 원은 잎 덩어리 상자로 가린다', () => {
  const world = fakeWorld();
  const t = { x: 0, z: 0, kind: 'round', s: 1, ry: 0 };
  world.treeList.push(t);
  world.addCollider({ type: 'c', x: 0, z: 0, r: 0.42, decor: true });
  const k = canopyOf('round');
  assert.ok(k && k.r > 0.5 && k.y1 > k.y0, '잎 상자');
  const mid = (k.y0 + k.y1) / 2;
  const occ = new NameTagOcclusion(world);
  occ.frame();
  assert.equal(occ.occluded(cam(0, mid, -12), 0, mid, 8, 0), true);
  assert.equal(occ.occluded(cam(0, k.y1 + 6, -12), 0, k.y1 + 6, 8, 0), false); // 나무 위로
});

test('지붕 높이 지도를 다 만들기 전엔 건물이 가리지 않고, 다 만들면 가린다', () => {
  const world = fakeWorld();
  building(world, 0, 0, 6, 6, 8);
  const occ = new NameTagOcclusion(world);
  assert.equal(occ.occluded(cam(0, 3, -15), 0, 2.4, 10, 0), false); // 아직 지도 없음
  occ.frame(0);
  assert.ok(occ.roofs, '작은 섬은 한 프레임에 다 만듦');
  assert.equal(occ.occluded(cam(0, 3, -15), 0, 2.4, 10, 0), true);
});

test('큰 섬은 프레임마다 나눠 만들고, 새 건물이 생기면 그 메시만 조금 뒤 더 읽는다', () => {
  const world = fakeWorld();
  for (let i = 0; i < 40; i++) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 64), new THREE.MeshBasicMaterial());
    m.position.set(i * 3, 1, 50); m.updateMatrixWorld(true); world.scene.add(m);
  }
  const occ = new NameTagOcclusion(world);
  let frames = 0;
  while (!occ.roofs && frames < 100) { occ.frame(frames * 16); frames++; }
  assert.ok(occ.roofs && frames > 1, `여러 프레임에 나눔 (${frames})`);
  assert.ok(Math.abs(occ.roofs.get((3 + 50000) * 100000 + (50 + 50000)) - 2) < 0.05, '옮긴 메시 정점 높이');
  occ.frame(5000);
  assert.equal(occ.scan, null, '바뀐 게 없으면 다시 안 읽음');
  occ.frame(60000);
  assert.equal(occ.scan, null);
  building(world, 0, -40, 6, 6, 8); // 나중에 생긴 건물 (충돌체 수가 바뀜)
  occ.frame(61000);
  assert.equal(occ.occluded(cam(0, 3, -55), 0, 2.4, -25, 0), false, '모델이 붙을 때까지 조금 기다림');
  const read = [];
  const collect = occ.collectTargets.bind(occ);
  occ.collectTargets = () => { const list = collect(); read.push(list.filter((o) => !occ.scanned.has(o)).length); return list; };
  occ.frame(64100);
  assert.deepEqual(read, [1], '새 메시만');
  assert.equal(occ.occluded(cam(0, 3, -55), 0, 2.4, -25, 0), true);
});

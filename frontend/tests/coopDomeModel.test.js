import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { buildCoopDome, DOME_BOUNDS } from '../src/game/coopDome.js';

async function sourceModel() {
  const data = readFileSync(new URL('../public/models/jamsil_dome_stadium.glb', import.meta.url));
  return (await new GLTFLoader().parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), '')).scene;
}

test('실제 GLB 완공 모델은 작업 공간을 침범하지 않고 종료 후 사라진다', async () => {
  const source = await sourceModel();
  const dome = buildCoopDome({ loadModel: async () => source });
  const model = await dome.ready;
  assert.ok(model);
  assert.equal(model.visible, false);
  const b = new THREE.Box3().setFromObject(model), epsilon = 1e-5;
  assert.ok(b.min.x >= DOME_BOUNDS.x0 - epsilon && b.max.x <= DOME_BOUNDS.x1 + epsilon);
  assert.ok(b.min.z >= DOME_BOUNDS.z0 - epsilon && b.max.z <= DOME_BOUNDS.z1 + epsilon);
  assert.ok(Math.abs(b.min.y - .04) < epsilon);
  assert.equal(model.scale.x, model.scale.y);
  assert.equal(model.scale.y, model.scale.z);
  assert.equal(model.rotation.y, 0, '입구는 원본처럼 남쪽을 향한다');
  const count = dome.root.children.length;
  dome.update(1, [], 1, true);
  assert.equal(model.visible, true);
  assert.equal(dome.pieces[0].object.parent.visible, false, '기존 건물과 겹쳐 그리지 않는다');
  dome.update(0, [], 8, false);
  assert.equal(model.visible, false);
  assert.equal(dome.pieces[0].object.parent.visible, true);
  dome.update(1, [], 20, true);
  assert.equal(model.visible, true);
  assert.equal(dome.root.children.length, count, '판마다 모델을 추가하지 않는다');
});

test('완공 뒤 로딩이 끝나도 즉시 새 외형을 반영하고 늦은 로딩이 초기화를 되돌리지 않는다', async () => {
  const source = await sourceModel();
  for (const reset of [false, true]) {
    let finish;
    const dome = buildCoopDome({ loadModel: () => new Promise(resolve => { finish = resolve; }) });
    await Promise.resolve();
    dome.update(1, [], 1, true);
    if (reset) dome.update(0, [], 8, false);
    finish(source);
    const model = await dome.ready;
    assert.equal(model.visible, !reset);
  }
});

test('모델을 못 읽어도 기존 완공 건물과 다음 판 초기화가 동작한다', async () => {
  const dome = buildCoopDome({ loadModel: async () => { throw new Error('test unavailable'); } });
  assert.equal(await dome.ready, null);
  dome.update(1, [], 1, true);
  assert.ok(dome.pieces.every(p => p.object.visible && p.object.parent.visible));
  dome.update(0, [], 8);
  assert.ok(dome.pieces.every(p => !p.object.visible));
});

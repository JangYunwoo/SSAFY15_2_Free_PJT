import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createServer } from 'vite';

test('튜토리얼은 첫 입력으로 문장만 완성하고 다음 입력으로 카메라 이동 중에도 장면을 넘긴다', async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    const { TutorialDirector } = await vite.ssrLoadModule('/src/game/firstTutorial.js');
    const dir = Object.create(TutorialDirector.prototype);
    dir.shots = [{ id: 'one', secs: 2, line: '12345678901234567890' }, { id: 'two', secs: 3, line: '다음 문장입니다' }];
    dir.i = 0; dir.cur = dir.shots[0]; dir.t = 0; dir.lineShown = 0;
    dir.camera = new THREE.PerspectiveCamera();
    dir.focus = new THREE.Vector3();
    dir.cam = {
      p0: new THREE.Vector3(0, 0, 10), p1: new THREE.Vector3(10, 0, 10),
      l0: new THREE.Vector3(), l1: new THREE.Vector3(),
    };
    dir.animate = () => {};
    dir.setup = () => { dir.cur = dir.shot; dir.t = 0; dir.lineShown = 0; };
    let ticks = 0;
    dir.tick_one = () => { ticks++; };

    assert.equal(dir.advance(), false); // 이동 중엔 다음 장면으로 넘어갈 수 없다.
    dir.update(0.1, 0);
    assert.equal(Math.floor(dir.lineShown), 4);
    assert.equal(dir.textReady, false);
    const cameraX = dir.camera.position.x;
    dir.revealLine(); // 입력해도 카메라 시간과 위치는 건너뛰지 않는다.
    assert.equal(dir.textReady, true);
    assert.equal(dir.t, 0.1);
    assert.equal(dir.camera.position.x, cameraX);
    dir.update(1.9, 2);
    assert.equal(dir.ready, true);
    assert.equal(dir.textReady, true);
    assert.equal(dir.camera.position.x, 10);
    dir.update(120, 120);
    assert.equal(dir.i, 0);
    assert.equal(dir.t, 2);
    assert.equal(dir.camera.position.x, 10);
    assert.equal(ticks, 2); // 정지한 장면의 연출을 다시 실행하지 않는다.

    assert.equal(dir.advance(), false);
    assert.equal(dir.i, 1);
    assert.equal(dir.ready, false);
    assert.equal(dir.lineShown, 0);
    dir.update(0.1, 121);
    assert.equal(Math.floor(dir.lineShown), 4);
    dir.revealLine(); // 첫 입력은 문장만 완성한다.
    assert.equal(dir.textReady, true);
    assert.equal(dir.t, 0.1);
    assert.equal(dir.ready, false);
    assert.equal(dir.advance(), true); // 문장이 완성되면 이동 중이어도 마지막 장면 입력으로 컷신이 끝난다.
  } finally {
    await vite.close();
  }
});

test('도착 컷신 동안 섬 열차는 숨기고(컷신 열차와 겹치지 않게) 장면이 끝나면 다시 보이며, 컷신 열차의 공유 모양은 버리지 않는다', async () => {
  const ctx2d = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {}, width: 1 })), set: (o, k, v) => { o[k] = v; return true; } });
  globalThis.document ??= { createElement: () => ({ style: {}, width: 0, height: 0, getContext: () => ctx2d }) };
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    const { TutorialDirector } = await vite.ssrLoadModule('/src/game/firstTutorial.js');
    const { basic } = await vite.ssrLoadModule('/src/game/toon.js');
    const rail = { hidden: false, win: basic({ color: '#d4eef6' }) };
    const dir = Object.create(TutorialDirector.prototype);
    dir.world = { railway: rail, groundY: () => 0, canWalk: () => true };
    dir.props = new THREE.Group(); dir.bang = new THREE.Object3D(); dir.props.add(dir.bang);
    dir.actor = { root: new THREE.Object3D() }; dir.guide = { root: new THREE.Object3D() };
    dir.st = { x: 0, z: 0, exit: { x: 0, z: 2 }, along: { x: 1, z: 0 }, out: { x: 0, z: 1 }, head: 10 };

    dir.shot_arrive();
    assert.equal(rail.hidden, true);
    const cars = dir.cars, geo = cars[0].children[0].geometry;
    let disposed = false; geo.addEventListener('dispose', () => { disposed = true; });

    dir.clearProps(); // 다음 장면으로
    assert.equal(rail.hidden, false);
    assert.equal(disposed, false);
    assert.equal(cars[0].parent, null);

    dir.shot_arrive(); // 다시 보기: 같은 열차를 다시 씀
    assert.equal(dir.cars, cars);
    assert.equal(rail.hidden, true);
  } finally {
    await vite.close();
  }
});

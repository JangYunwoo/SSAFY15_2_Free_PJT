import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createServer } from 'vite';

test('튜토리얼 카메라는 이동 후 멈추고 입력이 있을 때만 다음 장면으로 넘어간다', async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    const { TutorialDirector } = await vite.ssrLoadModule('/src/game/firstTutorial.js');
    const dir = Object.create(TutorialDirector.prototype);
    dir.shots = [{ id: 'one', secs: 2 }, { id: 'two', secs: 3 }];
    dir.i = 0; dir.cur = dir.shots[0]; dir.t = 0;
    dir.camera = new THREE.PerspectiveCamera();
    dir.focus = new THREE.Vector3();
    dir.cam = {
      p0: new THREE.Vector3(0, 0, 10), p1: new THREE.Vector3(10, 0, 10),
      l0: new THREE.Vector3(), l1: new THREE.Vector3(),
    };
    dir.animate = () => {};
    dir.setup = () => { dir.cur = dir.shot; dir.t = 0; };
    let ticks = 0;
    dir.tick_one = () => { ticks++; };

    assert.equal(dir.advance(), false); // 이동 중엔 다음 장면으로 넘어갈 수 없다.
    dir.update(2, 0);
    assert.equal(dir.ready, true);
    assert.equal(dir.camera.position.x, 10);
    dir.update(120, 120);
    assert.equal(dir.i, 0);
    assert.equal(dir.t, 2);
    assert.equal(dir.camera.position.x, 10);
    assert.equal(ticks, 1); // 정지한 장면의 연출을 다시 실행하지 않는다.

    assert.equal(dir.advance(), false);
    assert.equal(dir.i, 1);
    assert.equal(dir.ready, false);
    dir.skipShot(); // 이동 중 첫 입력은 현재 장면을 끝까지 보여 준다.
    dir.update(1 / 60, 121);
    assert.equal(dir.ready, true);
    assert.equal(dir.advance(), true); // 마지막 장면 입력 후에만 컷신이 끝난다.
  } finally {
    await vite.close();
  }
});

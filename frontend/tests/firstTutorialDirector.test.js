import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createServer } from 'vite';

test('튜토리얼 문장은 한 글자씩 나오고 첫 입력으로 완성한 뒤 다음 입력으로 장면을 넘긴다', async () => {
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
    assert.equal(dir.advance(), false);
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
    dir.skipShot(); // 첫 입력은 문장 전체와 카메라 이동을 완료한다.
    assert.equal(dir.textReady, true);
    dir.update(1 / 60, 121);
    assert.equal(dir.ready, true);
    assert.equal(dir.advance(), true); // 마지막 장면 입력 후에만 컷신이 끝난다.
  } finally {
    await vite.close();
  }
});

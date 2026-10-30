import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createServer } from 'vite';

test('튜토리얼 문장은 한 글자씩 나오고 카메라 이동 후 자동으로 다음 장면으로 넘어간다', async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    const { TutorialDirector } = await vite.ssrLoadModule('/src/game/firstTutorial.js');
    const dir = Object.create(TutorialDirector.prototype);
    dir.shots = [
      { id: 'one', secs: 2, line: '12345678901234567890' },
      { id: 'two', secs: 3, line: '다음 문장입니다' },
    ];
    dir.i = 0; dir.cur = dir.shots[0]; dir.t = 0; dir.lineShown = 0;
    dir.camera = new THREE.PerspectiveCamera();
    dir.focus = new THREE.Vector3();
    dir.cam = {
      p0: new THREE.Vector3(0, 0, 10), p1: new THREE.Vector3(10, 0, 10),
      l0: new THREE.Vector3(), l1: new THREE.Vector3(),
    };
    dir.animate = () => {};
    dir.setup = () => { dir.cur = dir.shot; dir.t = 0; dir.lineShown = 0; };

    assert.equal(dir.update(0.1, 0), false);
    assert.equal(Math.floor(dir.lineShown), 4);
    assert.equal(dir.i, 0);

    assert.equal(dir.update(1.9, 2), false);
    assert.equal(dir.i, 1);
    assert.equal(dir.t, 0);
    assert.equal(dir.lineShown, 0);
    assert.equal(dir.camera.position.x, 10);

    assert.equal(dir.update(3, 5), true);
    assert.equal(dir.i, 2);
    assert.equal(dir.cur, null);
  } finally {
    await vite.close();
  }
});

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

    const middle = cars[1];
    const shell = middle.children.filter((mesh) => mesh.userData.filmingShell);
    middle.updateMatrixWorld(true);
    const throughDoor = new THREE.Raycaster(new THREE.Vector3(3, 1.2, 0), new THREE.Vector3(-1, 0, 0));
    const throughWall = new THREE.Raycaster(new THREE.Vector3(3, 1.2, 0.9), new THREE.Vector3(-1, 0, 0));
    assert.equal(throughDoor.intersectObjects(shell).length, 0, '가운데 문은 차체에 실제 구멍이 있다');
    assert.ok(throughWall.intersectObjects(shell).length > 0, '문 양옆 차체는 그대로 가린다');
    const { setTramDoors } = await vite.ssrLoadModule('/src/game/tramLook.js');
    setTramDoors(middle, 1, 1);
    assert.equal(middle.userData.doorBackdrops[1].visible, false, '열린 문 안쪽 검은 판을 숨긴다');
    assert.equal(middle.userData.doorSidePanels[1].visible, false, '옆면 무늬가 문을 덮지 않는다');
    setTramDoors(middle, 0, 1);
    assert.equal(middle.userData.doorBackdrops[1].visible, true, '문을 닫으면 판을 복구한다');
    setTramDoors(middle, 1, 1);
    dir.clearProps();
    dir.shot_arrive();
    assert.equal(middle.userData.doorBackdrops[1].visible, true, '컷신을 다시 시작할 때 문을 닫는다');
    assert.equal(middle.userData.doorSidePanels[1].visible, true);

    rail.placeCars = () => {};
    rail.midCar = () => ({ x: 0, z: 0, h: 0, tx: 0, tz: 1 });
    rail.doorFront = () => ({ x: 1.05, z: 0 });
    dir.cur = { secs: 5 };
    dir.actor.root.scale.setScalar(0.8);
    dir.tick_arrive(3.55 / 5, 0);
    assert.equal(dir.actor.root.position.y, 0.39, '문 안에서는 바퀴가 아닌 차내 바닥에 서 있다');
    assert.equal(dir.actor.root.scale.x, 0.8, '등장할 때부터 원래 크기다');
    dir.tick_arrive(4.25 / 5, 0);
    assert.ok(dir.actor.root.position.y < 0.39 && dir.actor.root.position.y > 0, '문 밖으로 나올 때 승강장으로 내려온다');
    assert.equal(dir.actor.root.scale.x, 0.8, '이동하는 동안 크기가 변하지 않는다');
  } finally {
    await vite.close();
  }
});

test('낚시 컷: 낚싯대를 비스듬히 들고 기다리다 챔질로 들어 올리고 · 물고기는 물에서 포물선으로 올라와 줄 끝에 매달림 · 하얀 줄이 낚싯대 끝과 이어짐', async () => {
  const ctx2d = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {}, width: 1 })), set: (o, k, v) => { o[k] = v; return true; } });
  globalThis.document ??= { createElement: () => ({ style: {}, width: 0, height: 0, getContext: () => ctx2d }) };
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    const { TutorialDirector } = await vite.ssrLoadModule('/src/game/firstTutorial.js');
    const { fishingGear } = await vite.ssrLoadModule('/src/game/worldSeaFishing.js');
    const dir = Object.create(TutorialDirector.prototype);
    const root = new THREE.Object3D(), armR = new THREE.Object3D(), handR = new THREE.Object3D();
    root.add(armR); armR.add(handR); armR.position.set(0.3, 1, 0); handR.position.y = -0.4;
    dir.actor = { root, s: 0.3, joints: { armR, handR }, animate() {} };
    dir.guide = { root: new THREE.Object3D() }; dir.guide.root.visible = false; dir.guideAnim = {}; dir.bang = { visible: false };
    dir.props = new THREE.Group(); dir.world = {}; dir.actor.root.scale.setScalar(1);
    dir.rod = fishingGear(); dir.holdInHand(dir.rod.rod);
    dir.bobber = new THREE.Mesh(new THREE.SphereGeometry(0.07), new THREE.MeshBasicMaterial()); dir.bobber.position.set(0, -0.42, 3.2);
    dir.bobberHome = dir.bobber.position.clone(); dir.props.add(dir.bobber);
    dir.fishLine = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 1, 6), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
    const tip = () => dir.rod.tip.getWorldPosition(new THREE.Vector3());
    const lineEnds = () => { const L = dir.fishLine, h = new THREE.Vector3(0, 0.5 * L.scale.y, 0).applyQuaternion(L.quaternion); return [L.position.clone().sub(h), L.position.clone().add(h)]; }; // 원기둥 +y 쪽이 줄 끝
    const step = (u, t) => { dir.tick_fish(u, t); dir.animate(1, t); };

    step(0.2, 1);
    assert.equal(dir.fishArm, -0.9, '기다릴 때는 낚싯대를 앞으로 비스듬히');
    assert.equal(dir.actor.joints.armR.rotation.x, -0.9);
    assert.equal(dir.fishLine.material.color.getHexString(), 'ffffff', '하얀 줄');
    let [a, b] = lineEnds();
    assert.ok(a.distanceTo(tip()) < 1e-4 && b.distanceTo(dir.bobber.position) < 1e-4, '줄: 낚싯대 끝 → 찌');
    assert.equal(dir.fishProp, undefined);

    step(0.7, 2);
    assert.ok(dir.fishProp, '챔질하면 물고기가 나옴');
    assert.equal(dir.bobber.visible, false);
    assert.ok(dir.fishProp.position.y > dir.bobberHome.y + 0.3, '물 위로 포물선');
    assert.ok(dir.fishArm < -1.3, '낚싯대를 들어 올리는 중');

    for (let t = 3; t < 5; t += 0.1) step(1, t);
    assert.ok(dir.actor.joints.armR.rotation.x < -1.8, '다 낚으면 낚싯대를 높이 든 채');
    const hang = tip(); hang.y -= 0.75;
    assert.ok(dir.fishProp.position.distanceTo(hang) < 0.12, '줄 끝(낚싯대 끝 0.75 아래)에 매달림');
    [a, b] = lineEnds();
    assert.ok(a.distanceTo(tip()) < 1e-4 && b.distanceTo(dir.fishProp.position) < 1e-4, '줄: 낚싯대 끝 → 물고기 입');

    dir.clearProps();
    assert.equal(dir.fishArm, null); assert.equal(dir.fishLine, null);
  } finally {
    await vite.close();
  }
});

test('말 건 직후 장면은 플레이어가 김싸피에 바짝 붙어 말을 걸어도 둘 사이를 HELLO_GAP 만큼 띄워 세운다', async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    const { TutorialDirector, HELLO_GAP } = await vite.ssrLoadModule('/src/game/firstTutorial.js');
    const body = () => ({ root: new THREE.Object3D() });
    for (const me of [{ x: 10.2, z: 5.1 }, { x: 10, z: 5 }, { x: 4, z: 9 }]) {
      const dir = Object.create(TutorialDirector.prototype);
      dir.actor = body(); dir.guide = body();
      dir.guide.root.rotation.y = 0.7;
      Object.defineProperty(dir, 'talkSpot', { value: { x: 10, z: 5 } });
      dir.env = { playerPos: () => me };
      dir.ground = () => 0;
      dir.twoShot = () => ({});
      dir.shot_hello();
      const a = dir.actor.root.position, g = dir.guide.root.position;
      assert.ok(Math.abs(Math.hypot(a.x - g.x, a.z - g.z) - HELLO_GAP) < 1e-6, `${me.x},${me.z}`);
      // 서로 마주 봄
      assert.ok(Math.abs(dir.actor.root.rotation.y - Math.atan2(g.x - a.x, g.z - a.z)) < 1e-6);
      assert.ok(Math.abs(dir.guide.root.rotation.y - Math.atan2(a.x - g.x, a.z - g.z)) < 1e-6);
    }
  } finally {
    await vite.close();
  }
});

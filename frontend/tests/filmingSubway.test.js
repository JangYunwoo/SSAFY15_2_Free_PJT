import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import LINE from '../../shared/tram-line.json' with { type: 'json' };
import { createFilmingSubway, filmingTrainHead } from '../src/game/filmingSubway.js';
import { LANDMARKS, SeoulMap } from '../src/game/seoulMap.js';
import { plazaLayout } from '../src/game/gwanghwamunPlaza.js';
import { TRAM_STEP } from '../src/game/tramPlan.js';
import { CAR_GAP } from '../src/game/tramLine.js';

test('촬영은 기존 방향으로 시청역에 들어오며 카메라만 분수 쪽을 보고 종료 시 복원한다', () => {
  const stop = LINE.stations.find((station) => station.id === 'cityhall').d;
  assert.ok(filmingTrainHead(0) < stop);
  assert.ok(filmingTrainHead(17) > filmingTrainHead(0));
  assert.equal(filmingTrainHead(22), stop);
  assert.equal(filmingTrainHead(24), stop);

  const cars = [new THREE.Group(), new THREE.Group(), new THREE.Group()];
  const shell = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  shell.userData.filmingShell = true;
  cars[1].add(shell);
  const windowPanel = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 0.98), new THREE.MeshBasicMaterial());
  windowPanel.position.x = 0.75;
  windowPanel.userData.filmingSidePanel = true;
  cars[1].add(windowPanel);
  const oldWindowRim = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.035, 6, 20), new THREE.MeshBasicMaterial());
  oldWindowRim.position.x = 0.75;
  cars[1].add(oldWindowRim);
  let restored = false;
  const railway = {
    trains: [{ cars }],
    at: (distance) => ({ x: distance, h: 0, z: 0 }),
    placeCars: (placed, head) => placed.forEach((car, index) => {
      car.position.set(head - index * 3.1, 0, 0);
      car.rotation.y = Math.PI / 2;
    }),
    update: () => { restored = true; cars.forEach((car) => car.position.set(0, 0, 0)); },
  };
  const world = { scene: new THREE.Scene(), railway, stations: [{ id: 'cityhall', x: stop, z: 2 }] };
  const camera = new THREE.PerspectiveCamera(46, 16 / 9);
  camera.position.set(2, 3, 4);
  const player = new THREE.Group();
  const film = createFilmingSubway({ world, camera, player });
  assert.equal(camera.parent, world.scene);
  assert.equal(player.visible, false);
  assert.equal(shell.visible, false);
  assert.equal(windowPanel.visible, false);
  assert.equal(oldWindowRim.visible, false);
  const filmingPanels = [];
  cars[1].traverse((object) => { if (object.geometry?.type === 'ShapeGeometry') filmingPanels.push(object); });
  assert.equal(filmingPanels.length, 2, '객실 벽과 창틀을 따로 그린다');
  assert.equal(filmingPanels[0].geometry.parameters.shapes.holes.length, 2, '창문과 기존 열차 문 자리를 비운다');
  assert.equal(filmingPanels[1].geometry.parameters.shapes.holes.length, 1, '창틀 안쪽은 비어 있다');
  film.resize(4 / 3);
  film.update(0);
  const wall = filmingPanels[0];
  const rayTo = (point) => new THREE.Raycaster(camera.position, cars[1].localToWorld(point).sub(camera.position).normalize());
  assert.equal(rayTo(new THREE.Vector3(0.69, 1.16, -0.85)).intersectObject(wall).length, 0, '창문 가운데는 밖이 보여야 한다');
  assert.equal(rayTo(new THREE.Vector3(0.69, 1.16, 0)).intersectObject(wall).length, 0, '중앙 열차 문이 객실 벽에 가리지 않아야 한다');
  assert.equal(rayTo(new THREE.Vector3(0.69, 1.16, 0.6)).intersectObject(wall).length, 1, '창문과 문 바깥은 객실 벽이 보여야 한다');
  camera.updateMatrixWorld(true);
  const doorOnScreen = cars[1].localToWorld(new THREE.Vector3(0.75, 1.16, 0)).project(camera);
  assert.ok(Math.abs(doorOnScreen.x) < 1 && Math.abs(doorOnScreen.y) < 1, `원래 열차 문이 촬영 화면 안에 보여야 한다: ${doorOnScreen.toArray()}`);
  film.seek(17);
  assert.equal(film.update(1), false);
  assert.ok(cars[0].position.x < stop);
  assert.ok(cars[0].position.x > cars[1].position.x);
  assert.ok(cars[0].rotation.y > 0);
  assert.ok(camera.getWorldDirection(new THREE.Vector3()).z < -0.9);
  const eyeInCar = cars[1].worldToLocal(camera.position.clone());
  assert.ok(eyeInCar.x * windowPanel.position.x < 0, '눈 위치는 창문 반대편 좌석이다');
  assert.ok(Math.abs(eyeInCar.z + 0.85) < 0.01, '좌석과 창문 중심이 정렬된다');
  film.seek(24);
  assert.equal(film.update(0), true);
  assert.equal(cars[0].position.x, stop);
  film.dispose();
  assert.equal(restored, true);
  assert.equal(shell.visible, true);
  assert.equal(windowPanel.visible, true);
  assert.equal(oldWindowRim.visible, true);
  assert.equal(player.visible, true);
  assert.equal(camera.fov, 46);
  assert.equal(camera.parent, null);
  assert.deepEqual(camera.position.toArray(), [2, 3, 4]);
});

test('촬영에 필요한 실제 열차나 시청역이 없으면 시작하지 않는다', () => {
  const camera = new THREE.PerspectiveCamera();
  const player = new THREE.Group();
  assert.throws(() => createFilmingSubway({ world: { scene: new THREE.Scene(), railway: { trains: [] }, stations: [] }, camera, player }), /인게임 지하철/);
});

test('실제 시청 선로 위치에서 카메라는 광화문광장 분수를 향한다', () => {
  const map = new SeoulMap();
  const samples = map.transport.railSamples;
  const at = (distance) => {
    const f = ((distance % LINE.len) + LINE.len) % LINE.len / TRAM_STEP;
    const i = Math.floor(f), next = samples[(i + 1) % samples.length], current = samples[i], u = f - i;
    return { x: current.x + (next.x - current.x) * u, z: current.z + (next.z - current.z) * u, h: current.h + (next.h - current.h) * u };
  };
  const cars = [new THREE.Group(), new THREE.Group(), new THREE.Group()];
  const railway = {
    trains: [{ cars }], at,
    placeCars: (placed, head) => placed.forEach((car, index) => {
      const p = at(head - index * CAR_GAP), q = at(head - index * CAR_GAP + 0.6);
      car.position.set(p.x, p.h + 0.04, p.z);
      car.rotation.y = Math.atan2(q.x - p.x, q.z - p.z);
    }),
    update: () => {},
  };
  const cityhall = map.transport.stationAnchors.find((entry) => entry.id === 'cityhall');
  const world = { scene: new THREE.Scene(), railway, stations: [{ id: 'cityhall', x: cityhall.platformX, z: cityhall.platformZ }] };
  const camera = new THREE.PerspectiveCamera();
  const film = createFilmingSubway({ world, camera, player: new THREE.Group() });
  film.seek(22);
  film.update(0);
  const plaza = LANDMARKS.find((entry) => entry.id === 'gwanghwamun');
  const [fx, fz] = plazaLayout(plaza.hd).fountain;
  const fountain = new THREE.Vector3(plaza.x + fx, camera.position.y, plaza.z + fz);
  const towardFountain = fountain.sub(camera.position).normalize();
  assert.ok(camera.getWorldDirection(new THREE.Vector3()).dot(towardFountain) > 0.95);
  assert.ok(cars[0].position.x < cars[1].position.x);
  film.dispose();
});

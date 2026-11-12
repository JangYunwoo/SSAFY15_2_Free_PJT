import * as THREE from 'three';
import LINE from '../../../shared/tram-line.json' with { type: 'json' };
import { CAR_GAP } from './tramLine.js';
import { LANDMARKS, nearLandmark } from './seoulMap.js';
import { plazaLayout } from './gwanghwamunPlaza.js';
import { FILM_DURATION, filmPose } from './filmingTimeline.js';

const CITYHALL = LINE.stations.find((station) => station.id === 'cityhall');
const APPROACH_DISTANCE = 76;
const MOVE_SPEED = APPROACH_DISTANCE / 19;

// 선로 위 실제 열차가 시청 정류장에 들어와 멈추는 촬영용 이동 거리.
export function filmingTrainHead(time) {
  const t = Math.max(0, Math.min(FILM_DURATION, time));
  if (t >= 22) return CITYHALL.d;
  const brake = Math.max(0, Math.min(1, (t - 16) / 6));
  const travelled = t <= 16 ? t * MOVE_SPEED : 16 * MOVE_SPEED + 6 * MOVE_SPEED * (brake - brake * brake / 2);
  return CITYHALL.d - APPROACH_DISTANCE + travelled;
}

const material = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.85 });
function box(parent, color, size, position) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material(color));
  mesh.position.set(...position);
  parent.add(mesh);
  return mesh;
}

function oval(parent, side, windowZ) {
  const openingX = -side * windowZ;
  const opening = (clockwise) => {
    const path = new THREE.Path();
    path.absellipse(openingX, 0, 0.47, 0.32, 0, Math.PI * 2, clockwise);
    return path;
  };
  const wallShape = new THREE.Shape();
  wallShape.moveTo(-1.35, -0.47);
  wallShape.lineTo(1.35, -0.47);
  wallShape.lineTo(1.35, 0.47);
  wallShape.lineTo(-1.35, 0.47);
  wallShape.closePath();
  wallShape.holes.push(opening(true));
  // 기존 열차 중앙 문이 촬영용 객실 벽에 가리지 않도록 문 자리만 비운다.
  const doorway = new THREE.Path();
  doorway.moveTo(-0.31, -0.46);
  doorway.lineTo(-0.31, 0.40);
  doorway.lineTo(0.31, 0.40);
  doorway.lineTo(0.31, -0.46);
  doorway.closePath();
  wallShape.holes.push(doorway);
  const wall = new THREE.Mesh(new THREE.ShapeGeometry(wallShape, 32), material('#e9dfc5'));
  wall.material.side = THREE.DoubleSide;
  wall.position.set(side * 0.69, 1.16, 0);
  wall.rotation.y = side * Math.PI / 2;
  parent.add(wall);

  const trimShape = new THREE.Shape();
  trimShape.absellipse(openingX, 0, 0.50, 0.35, 0, Math.PI * 2, false);
  trimShape.holes.push(opening(true));
  const trim = new THREE.Mesh(new THREE.ShapeGeometry(trimShape, 32), material('#c5b27a'));
  trim.material.side = THREE.DoubleSide;
  trim.position.set(side * 0.685, 1.16, 0);
  trim.rotation.y = side * Math.PI / 2;
  parent.add(trim);
}

// 실제 world.scene, 실제 Railway.trains 의 차체와 시청역을 촬영한다.
// 서버 열차 위치는 바꾸지 않는다. 화면에서만 차체를 잠시 선로 위 연출 위치로 옮긴다.
export function createFilmingSubway({ world, camera, player }) {
  const railway = world.railway;
  const train = railway?.trains?.[0];
  const station = world.stations?.find((entry) => entry.id === 'cityhall');
  if (!train || !station || !CITYHALL) throw new Error('촬영할 인게임 지하철이나 시청역을 찾을 수 없습니다');
  const car = train.cars[1];
  const cameraState = {
    position: camera.position.clone(), quaternion: camera.quaternion.clone(),
    fov: camera.fov, near: camera.near, far: camera.far,
    parent: camera.parent, playerVisible: player.visible,
  };
  const plaza = LANDMARKS.find((entry) => entry.id === 'gwanghwamun');
  const [fx, fz] = plazaLayout(plaza.hd).fountain;
  const [fountainX, fountainZ] = nearLandmark('gwanghwamun', plaza.x0 + fx, plaza.z0 + fz);
  const mid = railway.at(CITYHALL.d - CAR_GAP);
  const ahead = railway.at(CITYHALL.d - CAR_GAP + 1);
  const side = (fountainX - mid.x) * (ahead.z - mid.z) - (fountainZ - mid.z) * (ahead.x - mid.x) < 0 ? -1 : 1;
  railway.placeCars(train.cars, filmingTrainHead(0));
  const hidden = [];
  car.traverse((object) => {
    if (object.userData.filmingShell || (object.isMesh && object.position.x * side > 0
      && (object.geometry?.type === 'CircleGeometry' || object.geometry?.type === 'TorusGeometry'
        || object.userData.filmingSidePanel))) {
      hidden.push([object, object.visible]);
      object.visible = false;
    }
  });
  player.visible = false;
  const cab = new THREE.Group();
  car.add(cab);
  // 반대편 좌석에서 창문을 보는 구도: 카메라가 창틀 앞에 붙지 않도록 눈 자리를 좌석 위에 둔다.
  const windowZ = -0.85;
  const seatX = -side * 0.22;
  box(cab, '#655e57', [1.4, 0.04, 2.7], [0, 0.45, 0]);
  box(cab, '#a4957b', [0.42, 0.15, 0.42], [seatX, 0.64, windowZ]);
  box(cab, '#a4957b', [0.12, 0.48, 0.42], [-side * 0.42, 0.91, windowZ]);
  box(cab, '#e9dfc5', [1.4, 0.04, 2.7], [0, 1.63, 0]);
  for (const z of [-1.36, 1.36]) box(cab, '#e9dfc5', [1.4, 1.14, 0.04], [0, 1.04, z]);
  oval(cab, side, windowZ);

  const phone = new THREE.Group();
  world.scene.add(camera); // 카메라 자식 소품도 실제 월드 렌더러가 그리도록 한다.
  camera.add(phone);
  box(phone, '#d5a58a', [0.11, 0.33, 0.12], [-0.2, -0.27, -0.02]);
  box(phone, '#d5a58a', [0.11, 0.33, 0.12], [0.2, -0.27, -0.02]);
  box(phone, '#343948', [0.37, 0.68, 0.045], [0, 0, 0]);
  box(phone, '#998bc5', [0.33, 0.6, 0.008], [0, 0, 0.03]);
  phone.visible = false;

  let time = 0;
  const focus = new THREE.Vector3();
  const target = new THREE.Vector3();
  const localEye = new THREE.Vector3(seatX, 1.16, windowZ);
  const localLook = new THREE.Vector3(side * 4, 1.16, windowZ + 0.15);
  camera.fov = 58;
  camera.near = 0.015;
  camera.updateProjectionMatrix();
  return {
    seek(next) { time = Math.max(0, Math.min(FILM_DURATION, next)); },
    focus() { const p = railway.at(filmingTrainHead(time)); return focus.set(p.x, p.h, p.z); },
    resize(aspect) { camera.aspect = aspect; camera.updateProjectionMatrix(); },
    update(dt) {
      time = Math.min(FILM_DURATION, time + Math.max(0, dt));
      const pose = filmPose(time);
      railway.placeCars(train.cars, filmingTrainHead(time));
      car.updateMatrixWorld(true);
      const eye = localEye.clone();
      eye.y += Math.sin(time * 8) * 0.003 * pose.speed;
      camera.position.copy(car.localToWorld(eye));
      target.copy(localLook);
      target.z += pose.look * 0.45;
      camera.lookAt(car.localToWorld(target));
      phone.visible = pose.phone > 0;
      phone.position.set(0.18, -0.96 + pose.phone * 0.62, -0.78);
      phone.rotation.x = (1 - pose.phone) * -0.3;
      return pose.done;
    },
    dispose() {
      phone.removeFromParent();
      cab.removeFromParent();
      for (const object of [phone, cab]) object.traverse((part) => { part.geometry?.dispose(); part.material?.dispose(); });
      for (const [object, visible] of hidden) object.visible = visible;
      railway.update(0);
      player.visible = cameraState.playerVisible;
      camera.position.copy(cameraState.position);
      camera.quaternion.copy(cameraState.quaternion);
      camera.fov = cameraState.fov;
      camera.near = cameraState.near;
      camera.far = cameraState.far;
      camera.updateProjectionMatrix();
      camera.removeFromParent();
      cameraState.parent?.add(camera);
    },
  };
}

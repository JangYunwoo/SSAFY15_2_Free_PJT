// 레이싱의 그린 몸통 크기 · 머리만 내미는 운전자 (tests/racingDrawnBody.test.js 가 esbuild 로 묶어 부름)
import * as THREE from 'three';
import { customCar, findCar } from 'racing/vehicle/cars';
import { HEAD_OUT, DRAWN_HEIGHT_MARGIN } from 'racing/vehicle/cars/DrawnBodyVisual';
import { seatDriver } from 'racing/core/seat';

export { HEAD_OUT, DRAWN_HEIGHT_MARGIN };

export function measure(carId: string, body: () => THREE.Object3D) {
  const def = customCar(findCar(carId), null, null, body);
  const visual = def.createVisual(undefined, 0, true) as unknown as { root: THREE.Object3D; seatPoint: THREE.Vector3; headOnly?: boolean };
  const holder = visual.root.getObjectByName('drawn-body')!;
  const size = new THREE.Box3().setFromObject(holder).getSize(new THREE.Vector3());
  const avatar = new THREE.Group();
  const m = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1, 0.5));
  m.position.y = 0.5;
  avatar.add(m);
  seatDriver(visual, avatar);
  visual.root.updateMatrixWorld(true);
  const a = new THREE.Box3().setFromObject(avatar);
  return { dims: def.spec.dims, size: size.toArray(), headOnly: visual.headOnly, seatY: visual.seatPoint.y, avatarTop: a.max.y, avatarBottom: a.min.y };
}

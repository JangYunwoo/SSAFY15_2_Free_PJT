// 레이싱의 그린 몸통 크기 · 머리만 내미는 운전자 (tests/racingDrawnBody.test.js 가 esbuild 로 묶어 부름)
import * as THREE from 'three';
import { customCar, findCar, gridCarVisual } from 'racing/vehicle/cars';
import { HEAD_OUT, DRAWN_HEIGHT_MARGIN, DRAWN_MIN_HEIGHT, DRAWN_GROW_CAP, KART_DRAWN_MAX_HEIGHT, drawnScale } from 'racing/vehicle/cars/DrawnBodyVisual';
import { seatDriver } from 'racing/core/seat';

export { HEAD_OUT, DRAWN_HEIGHT_MARGIN, DRAWN_MIN_HEIGHT, DRAWN_GROW_CAP, KART_DRAWN_MAX_HEIGHT, drawnScale };

export function gridUsesDrawnBody(playerCarId: string, body?: () => THREE.Object3D) {
  const car = customCar(findCar('f1-ferrari'), null, null, body);
  const visual = gridCarVisual(car, playerCarId, false, body);
  return Boolean(visual.root.getObjectByName('drawn-body'));
}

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
  // 몸통 · 운전자 밖에서 실제로 보이는 메시 (바퀴 등): 그린 차는 0 이어야
  const shown = (o: THREE.Object3D): boolean => { for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false; return true; };
  const inside = (o: THREE.Object3D): boolean => { for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p === holder || p === avatar) return true; return false; };
  let extraMeshes = 0;
  visual.root.traverse((o) => { if (o instanceof THREE.Mesh && !inside(o) && shown(o)) extraMeshes++; });
  // 몸통 바닥 높이 (차 root 좌표)
  const bodyBottom = new THREE.Box3().setFromObject(holder).min.y;
  return { dims: def.spec.dims, size: size.toArray(), headOnly: visual.headOnly, seatY: visual.seatPoint.y, avatarTop: a.max.y, avatarBottom: a.min.y, extraMeshes, bodyBottom };
}

/** 몸 · 팔 · 손 · 다리 + 머리 관절(머리 · 머리카락 · 모자)인 캐릭터를 그린 몸통에 앉힘 → 메시마다 실제로 보이는지(부모까지) */
export function seatedVisibility(carId: string, body: () => THREE.Object3D) {
  const def = customCar(findCar(carId), null, null, body);
  const visual = def.createVisual(undefined, 0, true) as unknown as { root: THREE.Object3D; seatPoint: THREE.Vector3; headOnly?: boolean };
  const box = (name: string, parent: THREE.Object3D, x: number, y: number, w = 0.2) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, w, w));
    m.name = name; m.position.set(x, y, 0); parent.add(m);
    return m;
  };
  const avatar = new THREE.Group(), root = new THREE.Group(), torso = new THREE.Group();
  avatar.add(root); root.add(torso);
  box('body', torso, 0, 0.5, 0.4);
  for (const sx of [-1, 1]) {
    const arm = new THREE.Group(); arm.position.set(sx * 0.4, 0.7, 0); torso.add(arm);
    box(`arm${sx}`, arm, 0, -0.1); box(`hand${sx}`, arm, 0, -0.3, 0.1);
    box(`leg${sx}`, root, sx * 0.1, 0.1);
  }
  const head = new THREE.Group(); head.position.y = 0.85; torso.add(head);
  box('head', head, 0, 0.1, 0.3); box('hair', head, 0, 0.2); box('hat', head, 0, 0.3);
  avatar.userData.head = head;
  const shown = () => {
    const out: Record<string, boolean> = {};
    avatar.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      let v = true;
      for (let p: THREE.Object3D | null = o; p; p = p.parent) v &&= p.visible;
      out[o.name] = v;
    });
    return out;
  };
  seatDriver(visual, avatar);
  const seated = shown();
  // 같은 캐릭터를 자리 없는 차(머리만 아님)에 다시 앉히면 전부 다시 보임
  seatDriver({ root: new THREE.Group(), seatPoint: new THREE.Vector3() }, avatar);
  return { headOnly: visual.headOnly, seated, reseated: shown() };
}

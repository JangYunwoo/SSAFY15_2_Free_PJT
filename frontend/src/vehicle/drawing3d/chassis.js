// ============================================================
//  공통 섀시 연결 인터페이스: 겉모습(그린 몸통)과 주행(바퀴·조향·충돌·좌석)을 나눈다
//  - 그린 탈것은 겉모습만 만든다. 달리는 일은 모두 섬의 Car(car.js) 가 템플릿으로 한다
//  - chassisFor(model) → Car.setTemplate 에 그대로 넣는 템플릿 (physics · size · attachment)
//  - mountBody(model, template) → Car.setBody 에 그대로 넣는 몸통 Group (바닥 y=0 · 앞 +z)
//  - 성능(physics)은 겉모습과 무관: 차종 성능 프리셋을 따로 받는다 (기본 = 기본 차 성능)
// ============================================================
import * as THREE from 'three';
import { DEFAULT_TEMPLATE } from '../../game/car.js';

export const CHASSIS_CODE = 'drawn-silhouette';
export const RIDE_HEIGHT = 0.12; // 몸통 바닥을 땅에서 띄우는 높이: 바퀴가 몸통 아래로 살짝 보이게

/**
 * 그린 탈것 → 섀시 템플릿. physics 를 주면 그 성능 (차종 프리셋), 없으면 기본 차 성능
 * 충돌 크기·바퀴 자리는 기본 차와 같다 → 모든 도로에서 기본 차가 가는 곳은 다 간다
 */
export function chassisFor(model, { physics = DEFAULT_TEMPLATE.physics } = {}) {
  const D = DEFAULT_TEMPLATE;
  return {
    code: CHASSIS_CODE,
    version: 'v1',
    physics: { ...D.physics, ...physics },
    size: { ...D.size },
    attachment: { seat: [...D.attachment.seat], wheels: D.attachment.wheels.map((w) => [...w]), wheelRadius: D.attachment.wheelRadius },
  };
}

/** 몸통을 섀시 위에 올린다: 몸통 Mesh 는 공유하지 않고 Group 으로 감싸 높이만 올림 */
export function mountBody(model, template = chassisFor(model)) {
  const g = new THREE.Group();
  g.name = 'drawn-vehicle-body';
  const body = model.mesh.clone();
  body.position.y += RIDE_HEIGHT;
  g.add(body);
  g.userData.chassis = template.code;
  return g;
}

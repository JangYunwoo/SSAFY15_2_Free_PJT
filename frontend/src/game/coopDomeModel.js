import * as THREE from 'three';
import { buildArenaModel } from './coopArenaModel.js';

let modelPromise;
export function loadCompletedDome() {
  if (!modelPromise) {
    modelPromise = Promise.resolve(buildArenaModel().root);
  }
  return modelPromise;
}

// 입구(+Z)는 남쪽으로 유지하고 비율을 보존해 기존 충돌 영역 안에 맞춘다.
export function fitCompletedDome(source, bounds) {
  const model = source.clone(true);
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  if (!(size.x > 0 && size.z > 0 && size.y > 0)) throw new Error('완공 모델의 크기가 올바르지 않습니다');
  const scale = Math.min((bounds.x1 - bounds.x0) / size.x, (bounds.z1 - bounds.z0) / size.z);
  const holder = new THREE.Group();
  holder.name = 'seoul-arena-completed';
  holder.scale.setScalar(scale);
  model.position.sub(new THREE.Vector3((box.min.x + box.max.x) / 2, box.min.y, (box.min.z + box.max.z) / 2));
  holder.position.set((bounds.x0 + bounds.x1) / 2, .04, (bounds.z0 + bounds.z1) / 2);
  holder.add(model);
  return holder;
}

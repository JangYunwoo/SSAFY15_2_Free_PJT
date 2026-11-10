// 집 수족관 물고기 모형: 낚을 때 보는 caughtFishMesh 그림체 (체형 16가지 · 어종별 생김새 · 게 · 문어 · 새우 포함).
//  길이 1 · 몸 가운데 원점 · 머리 +X 로 맞춘 원본을 어종마다 한 번 만들고, 마리마다 모양 · 재질을 같이 쓰는 복사본을 준다.
//  누운 물고기(넙치 · 가자미)는 옆으로 눕힘. dims = 길이 1 당 {x, y(높이), z(폭)} → aquariumSwim.fishSize 가 수조에 맞춤.
//  (world.js 없이 three 만 써서 node 시험에서도 만든다)
import * as THREE from 'three';
import { buildCaughtFish } from './caughtFishMesh.js';

const protos = new Map();
const _box = new THREE.Box3(), _size = new THREE.Vector3(), _center = new THREE.Vector3();

export function aquariumFishProto(f, habit = 'swim') {
  const key = `${f.speciesCode}|${f.shape}|${f.color}|${habit}`;
  let p = protos.get(key);
  if (p) return p;
  const pivot = buildCaughtFish({ speciesCode: f.speciesCode, shape: f.shape, color: f.color }, { lite: true });
  const body = pivot.userData.inner;
  body.removeFromParent();
  body.rotation.set(habit === 'lie' ? -Math.PI / 2 : 0, 0, 0);
  body.position.set(0, 0, 0);
  body.scale.setScalar(1);
  const unit = new THREE.Group();
  unit.add(body);
  unit.updateMatrixWorld(true);
  _box.setFromObject(unit).getSize(_size);
  _box.getCenter(_center);
  const k = 1 / (_size.x || 1);
  body.position.copy(_center).multiplyScalar(-1); // 몸 가운데를 원점에
  unit.scale.setScalar(k);
  p = { mesh: unit, dims: { x: 1, y: _size.y * k, z: _size.z * k } };
  protos.set(key, p);
  return p;
}

/** 마리마다 쓰는 복사본 (모양 · 재질은 원본과 같이 씀) */
export function aquariumFishModel(f, habit = 'swim') {
  if (!f?.shape && !f?.speciesCode) throw new Error('모르는 물고기');
  const p = aquariumFishProto(f, habit);
  const g = new THREE.Group();
  g.add(p.mesh.clone());
  g.userData.dims = p.dims;
  return g;
}

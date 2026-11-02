import * as THREE from 'three';

// 낚아 올린 물고기 (필드 낚시): 줄 끝에 입이 걸려 매달린 모습. 머리 = +X 로 만들고 매달 때 세운다.
// 길이(m)는 실제 길이(cm)를 보기 좋게 줄인 값.
export const caughtFishLength = (lengthCm) => THREE.MathUtils.clamp(0.35 + (Number(lengthCm) || 20) * 0.012, 0.4, 1.4);

/** 원점 = 입(줄이 걸린 곳). 몸은 그 아래로 머리를 위로 한 채 매달린다 */
export function buildCaughtFish(fish) {
  const pivot = new THREE.Group();
  const group = new THREE.Group();
  const color = /^#[0-9a-f]{6}$/i.test(fish?.color || '') ? fish.color : '#7a8b99';
  const mat = new THREE.MeshStandardMaterial({ color });
  const body = new THREE.Mesh(new THREE.BoxGeometry(1, 0.4, 0.2), mat);
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.36, 0.06), mat);
  tail.position.x = -0.62;
  group.add(body, tail);
  const length = caughtFishLength(fish?.lengthCm);
  group.scale.setScalar(length);
  group.rotation.z = Math.PI / 2;
  group.position.y = -0.5 * length;
  pivot.add(group);
  pivot.userData.length = length;
  return pivot;
}

/** 매달린 채 살짝 퍼덕임 */
export function animateCaughtFish(group, t) {
  group.rotation.y = Math.sin(t * 1.3) * 0.5;
  group.rotation.x = Math.sin(t * 7) * 0.12;
}

export function disposeCaughtFish(group) {
  group?.removeFromParent();
  group?.traverse((obj) => { obj.geometry?.dispose(); obj.material?.dispose?.(); });
}

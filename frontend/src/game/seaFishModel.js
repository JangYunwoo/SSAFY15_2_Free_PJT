import * as THREE from 'three';
import { seaFishByCode } from './seaFishCatalog.js';
import { buildCaughtFish } from './caughtFishMesh.js';

// 수산시장 수조 · 얼음 진열대 · 튜토리얼 손에 든 생선: 낚아 올린 물고기와 같은 섬 그림체 3D 물고기 (caughtFishMesh.js).
//  머리 = +X, 몸 가운데 = 원점, 눕히지 않은 옆모습. 길이는 예전 진열 생선과 같게 (몸 + 꼬리 약 1.44) 맞춰서
//  수산시장의 FISH_SCALE · 자리 값은 그대로 쓴다.
//  수산시장에는 수십 마리가 놓이니 어종마다 한 번만 만들고, 마리마다 모양(geometry) · 재질을 같이 쓰는 복사본을 준다.
//  (수산시장을 나갈 때 dispose 해도 three 가 다음에 그릴 때 다시 올리므로 다시 들어와도 그대로 보인다)
const MODEL_LENGTH = 1.2; // caughtFishMesh 몸 길이 1 + 꼬리 → 약 1.44
const protos = new Map();

function proto(code) {
  let p = protos.get(code);
  if (p) return p;
  const fish = seaFishByCode(code);
  if (!fish) throw new Error(`알 수 없는 생선: ${code}`);
  // 얼음 위에 눕히면 옆면이 위 빛을 정면으로 받아 툰 명암의 가장 밝은 단만 보임 → 바탕색을 조금 진하게 넘겨 색이 날아가지 않게
  const color = `#${new THREE.Color(fish.color).offsetHSL(0, 0.08, -0.14).getHexString()}`;
  const pivot = buildCaughtFish({ speciesCode: code, shape: fish.shape, color }, { lite: true });
  p = pivot.userData.inner;
  p.removeFromParent();
  p.rotation.set(0, 0, 0);
  p.position.set(0, 0, 0);
  p.scale.setScalar(MODEL_LENGTH);
  protos.set(code, p);
  return p;
}

export function makeSeaFishModel(code) {
  const group = new THREE.Group();
  group.add(proto(code).clone());
  group.userData.speciesCode = code;
  return group;
}

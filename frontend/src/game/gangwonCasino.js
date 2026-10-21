import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { GANGWON_ISLAND } from './seoulMap.js';
import { stylize } from './toon.js';

const { x, z } = GANGWON_ISLAND;

// 원본 카펫의 윗면은 y=0.215다. 건물을 0.2 내려 카펫과 게임 바닥(y=0)을 맞춘다.
export const CASINO_GROUND_OFFSET = -0.2;
export const CASINO_COLLIDER = { type: 'r', x0: x - 10.2, x1: x + 10.2, z0: z - 9.5, z1: z + 3.17 };
export const CASINO_INTERACTION = {
  x, z: z + 5.5, area: { x0: x - 4.8, x1: x + 4.8, z0: z + 3.2, z1: z + 7.5 },
  label: '크림슨 카지노 들어가기', kind: 'shop', shop: 'casino', ret: [x, z + 6.5],
};

export function prepareCasinoScene(scene) {
  const siteMeshes = [];
  scene.traverse((part) => {
    if (!part.isMesh) return;
    if (part.name.startsWith('GEO-SITE')) { siteMeshes.push(part); return; }
    // 지면과 같은 원근 곡률을 적용하되, 원본 네온·유리 재질은 유지한다.
    for (const material of Array.isArray(part.material) ? part.material : [part.material]) {
      if (material) stylize(material);
    }
    part.castShadow = true;
    part.receiveShadow = true;
  });
  for (const part of siteMeshes) part.removeFromParent();
  return scene;
}

export function buildGangwonCasino(world) {
  // 은행과 마찬가지로 에셋의 넓은 부지/받침대를 쓰지 않고 게임 지면 위에 건물만 세운다.
  // 정면은 남쪽(+z)이며, 카펫 높이는 섬 바닥에 맞춘다.
  const model = `${import.meta.env.BASE_URL}models/crimson_casino.glb`;
  new GLTFLoader().loadAsync(model).then(({ scene }) => {
    scene.position.set(x, CASINO_GROUND_OFFSET, z - 3);
    prepareCasinoScene(scene);
    world.scene.add(scene);
  }).catch((error) => console.error('강원 카지노 모델을 불러오지 못했어요', error));

  // 유리 로비까지 건물 몸체로 취급한다. 상호작용은 정문 바깥의 실제 땅 위에서 한다.
  world.addCollider(CASINO_COLLIDER);
  world.interactables.push(CASINO_INTERACTION);
  world.landmarkPins?.push({ name: '강원 아일랜드 카지노', x, z,
    a: { x, z, y: 11.5, hw: 11, hd: 8 } });

  // 선착장에서 카지노 입구까지 걷는 길이 좁아지지 않도록 소품을 배치하지 않는다.
  const marker = new THREE.PointLight('#e94d6b', 2.5, 8);
  marker.position.set(x, 3, z + 5.2);
  world.scene.add(marker);
}

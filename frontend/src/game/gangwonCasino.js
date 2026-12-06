import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { GANGWON_ISLAND, onGangwonIsland } from './seoulMap.js';
import { stylize } from './toon.js';
import { buildGangwonFountainShow } from './gangwonFountainShow.js';
import { buildGangwonFireworks } from './gangwonFireworks.js';
import { buildGangwonBeach, inBeachZone } from './gangwonBeach.js';
import { buildGangwonClub, CLUB } from './gangwonClub.js';
import { buildGangwonPool } from './gangwonPool.js';
import { buildGangwonSpa } from './gangwonSpa.js';
import { buildGangwonFishCart } from './gangwonFishCart.js';
import { buildGangwonSwimCart } from './gangwonSwimCart.js';
import { buildGangwonCrowd } from './gangwonCrowd.js';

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
  world.landmarkPins?.push({ name: '크림슨 카지노', x, z,
    a: { x, z, y: 11.5, hw: 11, hd: 8 } });

  // 선착장 도착 광장 바로 앞 음악 분수쇼 호수 (길은 호수 양옆으로 돌아 카지노 앞 산책로로 이어짐)
  buildGangwonFountainShow(world);
  // 밤 내내 카지노 뒤 하늘 불꽃놀이 (gangwonFireworks.js)
  buildGangwonFireworks(world);
  // 바닷가 꾸미기: 비치 바(남동) · 카바나 라운지(남서) · 모닥불 라운지(북쪽) · 물가 소품 (gangwonBeach.js)
  // 분수쇼 호수 서쪽 산책로 가장자리 생선 판매 카트 (낚시한 생선을 바로 팖 · 노량진 매입상과 같은 판매 — gangwonFishCart.js)
  //  카트 처마 전구도 해변 전구 목록으로 켜지게 바닷가와 같이 지음
  buildGangwonBeach(world, [buildGangwonPool, buildGangwonSpa, buildGangwonFishCart, buildGangwonSwimCart]); // 카지노 서쪽 수영장도 같은 전구 · 횃불로 (gangwonPool.js)
  // 카지노 동쪽 야외 클럽 (무대 · 댄스 플로어 · 조명 · 들어가면 클럽 곡 — gangwonClub.js)
  buildGangwonClub(world);
  buildGangwonCrowd(world);
  // 모래섬 둘레 야자수 (광장 · 카지노 · 앞으로 들어설 수영장(서) · 클럽(동) 자리는 비움)
  for (const [px, pz, sc, ry] of gangwonPalms()) {
    world.treeList.push({ x: px, z: pz, kind: 'palm', s: sc, ry });
    world.addCollider({ type: 'c', x: px, z: pz, r: 0.35 * sc, decor: true });
  }
  // 걷는 길이 좁아지지 않도록 다른 소품은 배치하지 않는다.
  const marker = new THREE.PointLight('#e94d6b', 2.5, 8);
  marker.position.set(x, 3, z + 5.2);
  world.scene.add(marker);
}

// 야자수 자리 (순수 계산): 섬 둘레 두 겹 + 광장 양옆 줄 · 비우는 곳 — 가운데 광장(카지노 앞 · 분수 · 도착 광장),
//  카지노 몸체 둘레, 수영장(서) · 클럽(동) 자리 (카지노와 같은 줄 x 214~244 · 266~296, z -112 ~ -84)
export function gangwonPalms() {
  const { rx, rz } = GANGWON_ISLAND, out = [];
  const hash = (i, k) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };
  const free = (px, pz) => {
    const dx = px - x, dz = pz - z;
    if (!onGangwonIsland(px, pz) || Math.hypot(dx / rx, dz / rz) > 0.9) return false; // 물가 모래톱까지는 안 감
    if (Math.abs(dx) < 19.5 && dz > -13.5) return false;                      // 가운데 광장
    if (Math.abs(dx) < 12.5 && dz > -16 && dz < 6) return false;              // 카지노 몸체 둘레
    if (Math.abs(dx) > 11 && Math.abs(dx) < 41 && dz > -19 && dz < 9) return false; // 수영장 · 클럽 자리
    if (inBeachZone(px, pz, 1.5)) return false;                                // 바닷가 꾸민 자리 (gangwonBeach.js)
    return out.every(([qx, qz]) => Math.hypot(qx - px, qz - pz) > 3.2);
  };
  let i = 0;
  for (const [ring, n] of [[0.8, 46], [0.6, 34], [0.4, 22]]) for (let k = 0; k < n; k++, i++) {
    const a = (k / n) * Math.PI * 2 + hash(i, 1) * 0.12, f = ring + (hash(i, 2) - 0.5) * 0.08;
    const px = x + Math.cos(a) * rx * f, pz = z + Math.sin(a) * rz * f;
    if (free(px, pz)) out.push([px, pz, 0.85 + hash(i, 3) * 0.35, hash(i, 4) * 6.28]);
  }
  // 바닷가 자리 둘레를 감싸는 야자수 (구역 바깥 테두리 · 물가 쪽은 비움)
  for (const [zx, zz, r, a0, a1] of [[x + 24, z + 17, 13, Math.PI * 1.0, Math.PI * 2.0], [x - 24, z + 17, 13, Math.PI * 1.0, Math.PI * 2.0], [x, z - 25, 12, Math.PI * 0.05, Math.PI * 0.95]]) {
    for (let k = 0; k <= 6; k++, i++) {
      const a = a0 + (a1 - a0) * (k / 6), px = zx + Math.cos(a) * r, pz = zz + Math.sin(a) * r;
      if (free(px, pz) || (onGangwonIsland(px, pz) && Math.hypot((px - x) / rx, (pz - z) / rz) < 0.9 && !inBeachZone(px, pz, 1) && Math.abs(px - x) > 19.5)) out.push([px, pz, 0.9 + hash(i, 5) * 0.3, hash(i, 6) * 6.28]);
    }
  }
  // 야외 클럽 자리 (무대 · 플로어 · 입구 아치 둘레) 는 비움
  //  (클럽은 앞이 동쪽이 되게 돌려 놓아 긴 변이 남북 · 무대가 서쪽 · 입구 아치가 동쪽)
  const clubFree = ([px, pz]) => !(Math.abs(pz - CLUB.z) < CLUB.w / 2 + 4 && px > CLUB.x - CLUB.d / 2 - 6 && px < CLUB.x + CLUB.d / 2 + 3.5);
  return out.filter(clubFree);
}

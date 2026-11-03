// ============================================================
//  가구 모형 (가구점 진열 · 내 집 배치) — 동글서울 동글동글 그림체
//  item: shared/items.json 의 가구 { style, colors, size:[가로, 깊이], mount?, seats? }
//  모형은 furnitureModels/*.js (논현 가구점 25종) · 여기는 레이싱 트로피 같은 보상 가구
//   기준: 바닥 가운데가 원점 · 정면 = +z · size 칸 안에 들어감 · 실내 주민 키 1.7 (엉덩이 0.35)
//   mount 'wall' = 뒤(-z)가 벽에 붙음 (놓을 때 벽까지 밀어 줌) · 'ceiling' = 천장(kit.js CEILING_Y)에 매달림
// ============================================================
import * as THREE from 'three';
import { box } from './world.js';
import { FURNITURE_MODELS } from './furnitureModels/index.js';
import { sphere, cylinder } from './furnitureModels/kit.js';

export function makeFurniture(item) {
  const g = new THREE.Group();
  const c = item.colors?.[0] || '#c99468';
  const build = FURNITURE_MODELS[item.style];
  if (build) build(g, item);
  else switch (item.style) {
    case 'trophy': {
      // 레이싱 리그 트로피: 받침 + 손잡이 컵 + 꼭대기에 작은 차 모형
      const c2 = item.colors?.[1] || '#3b3b44';
      box(0.6, 0.25, 0.6, c2, 0, 0.13, 0, g);
      cylinder(0.08, 0.12, 0.35, c, 0, 0.42, 0, g);
      cylinder(0.3, 0.14, 0.4, c, 0, 0.8, 0, g);
      for (const sx of [-1, 1]) sphere(0.1, c, sx * 0.32, 0.85, 0, g, 0.6, 1.2, 0.6);
      box(0.42, 0.1, 0.2, '#ff6b6b', 0, 1.06, 0, g);
      box(0.2, 0.08, 0.16, '#1f2a44', -0.02, 1.14, 0, g);
      for (const sx of [-0.14, 0.14]) for (const sz of [-0.1, 0.1]) cylinder(0.04, 0.04, 0.04, '#222222', sx, 1.02, sz, g, 8).rotation.x = Math.PI / 2;
      break;
    }
    default:
      box(0.8, 0.8, 0.8, c, 0, 0.4, 0, g);
  }
  g.userData.item = item;
  return g;
}

// 놓을 자리 미리보기 (반투명)
export function ghostOf(group) {
  const g = group.clone(true);
  const shadows = [];
  g.traverse((o) => {
    if (!o.isMesh) return;
    if (o.userData.blobShadow) { shadows.push(o); return; }
    const translucent = (material) => {
      const copy = material.clone();
      copy.transparent = true;
      copy.opacity = Math.min(copy.opacity ?? 1, 0.72);
      copy.depthWrite = false;
      return copy;
    };
    o.material = Array.isArray(o.material) ? o.material.map(translucent) : translucent(o.material);
  });
  for (const shadow of shadows) shadow.parent.remove(shadow);
  return g;
}

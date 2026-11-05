import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { stylize, toonMat } from './toon.js';
import { BUILDING_ASSETS } from './buildingAssets.js';

const models = new Map();
const SHOWROOM_CAR_PART = /^(?:car-(?:silver|pearl|red|tire|window)|vovol-(?:chrome|frame|letter))$/;

function loadModel(asset) {
  if (!models.has(asset.file)) {
    models.set(asset.file, new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/${asset.file}.glb`).then(({ scene }) => {
      scene.traverse((object) => {
        if (!object.isMesh) return;
        const materials = [object.material].flat();
        // 원본 PBR·간판·투명 유리는 유지하면서 섬의 지평선/시간대 셰이더를 적용한다.
        materials.forEach(stylize);
        object.castShadow = !materials.some((material) => material.transparent);
        object.receiveShadow = true;
      });
      scene.scale.setScalar(asset.scale);
      scene.position.x = -(asset.siteOffsetX || 0) * asset.scale;
      return scene;
    }));
  }
  return models.get(asset.file);
}

export function addBuildingAsset({ add, col }, id, { x = 0, z = 0 } = {}) {
  const asset = BUILDING_ASSETS[id];
  const k = asset.scale, offset = (asset.siteOffsetX || 0) * k;
  const group = new THREE.Group();
  group.name = `seoul-building-${asset.file}`;
  group.position.set(x, 0, z);
  // 로딩 중에도 같은 높이의 자리 건물을 둬 장소 라벨과 충돌 위치가 안정적이다.
  const placeholder = new THREE.Group();
  for (const bounds of asset.collisions || [asset.collision]) {
    const [x0, x1, z0, z1] = bounds.map((value) => value * k);
    col(x + x0 - offset, x + x1 - offset, z + z0, z + z1);
    const part = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, asset.height * k, z1 - z0), toonMat('#efe6d2'));
    part.position.set((x0 + x1) / 2 - offset, asset.height * k / 2, (z0 + z1) / 2);
    placeholder.add(part);
  }
  group.add(placeholder);
  add(group);
  loadModel(asset).then((model) => {
    placeholder.removeFromParent();
    placeholder.children.forEach((part) => part.geometry.dispose());
    group.add(model.clone(true));
  }).catch((error) => console.warn(`${asset.file} 모델을 불러오지 못해 자리 건물로 둡니다`, error));
}

export function showroomDisplayCar(model, bay, color) {
  const prefix = `GEO-DISPLAY_FRONT_${bay}-`;
  const parts = new THREE.Group();
  model.updateMatrixWorld(true);
  const fromWorld = model.matrixWorld.clone().invert();
  model.traverse((object) => {
    if (!object.isMesh || !object.name.startsWith(prefix)) return;
    const part = object.name.slice(prefix.length);
    if (!SHOWROOM_CAR_PART.test(part)) return;
    const mesh = object.clone(false);
    mesh.geometry.userData.shared = true;
    mesh.matrix.copy(fromWorld).multiply(object.matrixWorld).decompose(mesh.position, mesh.quaternion, mesh.scale);
    if (part === 'car-silver' || part === 'car-pearl') mesh.material = toonMat(color);
    if (part === 'car-window') mesh.material = toonMat('#bfe6f7');
    if (part === 'car-tire') mesh.material = toonMat('#3b3b44');
    parts.add(mesh);
  });
  const bounds = new THREE.Box3().setFromObject(parts);
  if (bounds.isEmpty()) throw new Error(`Missing showroom car: ${bay}`);
  const center = bounds.getCenter(new THREE.Vector3());
  parts.position.set(-center.x, -bounds.min.y, -center.z);
  const car = new THREE.Group();
  car.scale.setScalar(1.9 / (bounds.max.x - bounds.min.x));
  car.add(parts);
  return car;
}

export async function loadShowroomDisplayCar(bay, color) {
  return showroomDisplayCar(await loadModel(BUILDING_ASSETS.cardealer), bay, color);
}

const CAFES = {
  cafe_curve: ['스타벅스 커브 DT', '화곡', '목동 서쪽 너른 들판의 곡면 유리 카페예요.'],
  cafe_garden: ['스타벅스 가든 DT', '마곡', '서울식물원 남쪽의 정원형 카페예요.'],
};

export const CAFE_BUILDERS = Object.fromEntries(Object.entries(CAFES).map(([id, [title, area, line]]) => [id, (ctx) => {
  addBuildingAsset(ctx, id);
  ctx.sign(title, `${title} (${area})`, [line], -ctx.l.hw + 0.5, ctx.l.hd + 0.35);
}]));

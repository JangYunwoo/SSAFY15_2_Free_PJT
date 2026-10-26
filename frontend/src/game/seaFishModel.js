import * as THREE from 'three';
import { seaFishByCode } from './seaFishCatalog.js';

// 수산시장 수조용 작은 저폴리 생선. GLB를 추가로 로드하지 않고 동일한 몸형을 재사용한다.
export function makeSeaFishModel(code) {
  const fish = seaFishByCode(code);
  if (!fish) throw new Error(`알 수 없는 생선: ${code}`);
  const group = new THREE.Group();
  const dims = {
    slender: [0.55, 0.12, 0.12], stream: [0.62, 0.23, 0.17],
    stout: [0.58, 0.30, 0.22], deep: [0.58, 0.36, 0.17],
  }[fish.shape];
  const bodyMat = new THREE.MeshStandardMaterial({ color: fish.color, roughness: 0.62, metalness: 0.1 });
  const finMat = new THREE.MeshStandardMaterial({ color: fish.color, side: THREE.DoubleSide, roughness: 0.75 });
  const eyeMat = new THREE.MeshStandardMaterial({ color: '#17232a', roughness: 0.4 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), bodyMat);
  body.scale.set(...dims); group.add(body);
  const triangle = (points, material, z = 0) => {
    const shape = new THREE.Shape(); shape.moveTo(...points[0]);
    for (const point of points.slice(1)) shape.lineTo(...point);
    shape.closePath();
    const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), material);
    mesh.position.z = z; group.add(mesh); return mesh;
  };
  const [wide, tall, depth] = dims;
  triangle([[-wide * .80, 0], [-wide * 1.48, tall * .8], [-wide * 1.38, 0], [-wide * 1.48, -tall * .8]], finMat);
  triangle([[-wide * .2, tall * .88], [-wide * .35, tall * 1.7], [wide * .28, tall * .9]], finMat);
  triangle([[-wide * .1, -tall * .85], [-wide * .28, -tall * 1.3], [wide * .15, -tall * .85]], finMat);
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), eyeMat);
    eye.position.set(wide * .63, tall * .24, side * depth * .96); group.add(eye);
  }
  if (code === 'MACKEREL' || code === 'JACK_MACKEREL') {
    const markMat = new THREE.MeshStandardMaterial({ color: code === 'MACKEREL' ? '#1c405d' : '#d8bd73', side: THREE.DoubleSide });
    for (const side of [-1, 1]) {
      if (code === 'JACK_MACKEREL') triangle([[-wide * .7, tall * .1], [wide * .7, tall * .1], [wide * .7, tall * .17], [-wide * .7, tall * .17]], markMat, side * (depth + .006));
      else for (let i = -2; i <= 2; i++) triangle([[i * .13 - .06, tall * .72], [i * .13, tall * .22], [i * .13 + .025, tall * .7]], markMat, side * (depth + .006));
    }
  }
  group.userData.speciesCode = code;
  return group;
}

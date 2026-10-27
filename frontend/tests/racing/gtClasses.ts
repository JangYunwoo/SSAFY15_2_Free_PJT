// 레이싱 리그 골드 GT4 · 플래티넘 GT3 (1025 #5): 티어 차 · 성능 순서 · 모양 · 폴리곤 수 (tests/racingGtClasses.test.js 가 esbuild 로 묶어 부름)
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CARS, findCar } from 'racing/vehicle/cars';
import { TIERS } from 'racing/tiers';
import { addGtModel, GltfGtVisual, gtModelCredit, gtModelReady } from 'racing/vehicle/cars/GltfGtVisual';

export function tierCars(tierId: string) {
  const t = TIERS.find((x) => x.id === tierId)!;
  return CARS.filter((c) => c.spec.body === t.body && c.cls === t.cls).map((c) => ({
    id: c.id, name: c.name, look: c.spec.look ?? null, glb: c.spec.glb ?? null, dims: c.spec.dims, wheelRadius: c.physics.wheelRadius, physics: JSON.stringify(c.physics), gearTop: c.gearbox.gearTopSpeeds.at(-1), stats: c.stats,
  }));
}

/** 티어 기본 차 수치: 최고속도 · 0-100 · 횡 g · 다운포스 · 마찰. */
export function tierFigures() {
  return TIERS.map((t) => {
    const c = CARS.find((x) => x.spec.body === t.body && x.cls === t.cls)!;
    return { tier: t.id, top: c.spec.top, t100: c.stats.t100, lateralG: c.stats.lateralG, downforce: c.physics.downforce, mu: c.physics.frontFriction, kw: c.spec.kw };
  });
}

/** 차 모양: (보이는) 삼각형 수 · 그리기 수 · 크기 · 맨 위 높이 (윙) · 도색 재질이 따로 있는지. far = 멀리 보기(LOD). */
export function visualOf(carId: string, far = false) {
  const v = findCar(carId).createVisual();
  if (far) v.setDetail?.(false);
  let tris = 0, draws = 0, paintMeshes = 0;
  v.root.updateMatrixWorld(true);
  v.root.traverseVisible((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    draws++;
    const g = m.geometry;
    tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
    const mat = m.material as THREE.MeshPhysicalMaterial;
    if (mat.clearcoat === 1 && mat.color.getHex() === findCar(carId).spec.color) paintMeshes++;
  });
  const box = new THREE.Box3().setFromObject(v.root);
  const size = box.getSize(new THREE.Vector3());
  const kind = v instanceof GltfGtVisual ? 'glb' : 'code';
  const bodyGeometries: string[] = [];
  v.root.traverse((o) => { if ((o as THREE.Mesh).isMesh && o.parent !== v.root && o.parent?.parent === v.root && (o as THREE.Mesh).geometry.attributes.position.count > 500) bodyGeometries.push((o as THREE.Mesh).geometry.uuid); });
  v.dispose();
  return { kind, tris: Math.round(tris), draws, paintMeshes, width: size.x, height: size.y, length: size.z, bodyGeometries };
}

/** GT 차체 GLB 를 (브라우저 대신) 파일 바이트로 넣는다. */
export async function loadGtGlb(name: string, bytes: Uint8Array): Promise<void> {
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const gltf = await new GLTFLoader().parseAsync(buf, '');
  addGtModel(name, gltf.scene);
}

export { gtModelCredit, gtModelReady };

export const resolve = (id: string) => findCar(id).id;

export const soundOf = (id: string) => findCar(id).engine;

// 레이싱 리그 골드 GT4 · 플래티넘 GT3 (1025 #5): 티어 차 · 성능 순서 · 모양 · 폴리곤 수 (tests/racingGtClasses.test.js 가 esbuild 로 묶어 부름)
import * as THREE from 'three';
import { CARS, findCar } from 'racing/vehicle/cars';
import { TIERS } from 'racing/tiers';

export function tierCars(tierId: string) {
  const t = TIERS.find((x) => x.id === tierId)!;
  return CARS.filter((c) => c.spec.body === t.body && c.cls === t.cls).map((c) => ({
    id: c.id, name: c.name, look: c.spec.look ?? null, physics: JSON.stringify(c.physics), gearTop: c.gearbox.gearTopSpeeds.at(-1), stats: c.stats,
  }));
}

/** 티어 기본 차 수치: 최고속도 · 0-100 · 횡 g · 다운포스 · 마찰. */
export function tierFigures() {
  return TIERS.map((t) => {
    const c = CARS.find((x) => x.spec.body === t.body && x.cls === t.cls)!;
    return { tier: t.id, top: c.spec.top, t100: c.stats.t100, lateralG: c.stats.lateralG, downforce: c.physics.downforce, mu: c.physics.frontFriction, kw: c.spec.kw };
  });
}

/** 차 모양: 삼각형 수 · 그리기 수 · 크기 · 맨 위 높이 (윙) · 도색 재질이 따로 있는지. */
export function visualOf(carId: string) {
  const v = findCar(carId).createVisual();
  let tris = 0, draws = 0, paintMeshes = 0;
  v.root.updateMatrixWorld(true);
  v.root.traverse((o) => {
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
  v.dispose();
  return { tris: Math.round(tris), draws, paintMeshes, width: size.x, height: size.y, length: size.z };
}

export const resolve = (id: string) => findCar(id).id;

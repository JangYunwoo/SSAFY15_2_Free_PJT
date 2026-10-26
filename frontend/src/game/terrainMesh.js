// 땅·차도 겉면 판: 지도 전체를 2칸 격자(terrainHeight.js STEP)로 덮고 언덕 높이(꼭짓점 높이)만큼 꼭짓점을 올림
//  두 판이 같은 격자·같은 높이라 차도가 땅에 묻히거나 뜨지 않음 · 걷는 높이(world.groundY)도 같은 삼각형으로 보간
import * as THREE from 'three';
import { NX, NZ, HX, HZ } from './mapConst.js';
import { STEP, GW } from './terrainHeight.js';

export function terrainPlane(ter) {
  const g = new THREE.PlaneGeometry(NX, NZ, NX / STEP, NZ / STEP);
  if (ter?.maxH) {
    // 눕히기 전 꼭짓점 (ix, iy) → 눕힌 뒤 세계 (ix·STEP − HX, iy·STEP − HZ) · 눕히기 전 z 가 눕힌 뒤 y
    const pos = g.attributes.position;
    for (let iy = 0; iy <= NZ / STEP; iy++) for (let ix = 0; ix < GW; ix++) {
      const h = ter.vertexAt(ix, iy);
      if (h) pos.setZ(iy * GW + ix, h);
    }
    g.computeVertexNormals();
  }
  return g;
}

// 판을 눕혀 지도 자리에 (원점 HX, HZ 가 가운데가 아님)
export function placePlane(mesh, y = 0) {
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(NX / 2 - HX, y, NZ / 2 - HZ);
  return mesh;
}

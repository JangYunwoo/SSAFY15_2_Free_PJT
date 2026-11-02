import * as THREE from 'three';
import { gradientMap, soft } from '../../game/toon.js';

/**
 * 레이싱 맵을 동글서울 그림체로: 서킷 · 주변(건물 · 관람석 · 광고판 · 땅 · 나무)의 재질을 섬과 같은 3단 툰 재질로 바꾼다.
 * - 색은 섬 파스텔 쪽으로 (game/toon.js `soft`) · 무늬(map) · 정점색 · 투명 · 빛나는 색은 그대로 옮김
 * - 섬처럼 톤 매핑을 받지 않음 (`toneMapped: false`) — 차(PBR · ACES)는 바꾸지 않아 지금 모습 그대로
 * - 셰이더를 덧붙인 재질(땅 무늬 GroundShading · 건물 외벽 Buildings · 관중 Crowd)은 그 덧붙임을 그대로 가져감
 *   (거칠기 · 금속 조각은 툰 셰이더에 없어 저절로 빠짐)
 * - 같은 재질은 한 번만 바꿔 같이 씀 (그리기 순서 · 셰이더 수가 늘지 않게)
 */
const PBR = (m: THREE.Material): m is THREE.MeshStandardMaterial | THREE.MeshLambertMaterial | THREE.MeshPhongMaterial =>
  (m as THREE.MeshStandardMaterial).isMeshStandardMaterial || (m as THREE.MeshLambertMaterial).isMeshLambertMaterial || (m as THREE.MeshPhongMaterial).isMeshPhongMaterial;

/** 작은 둥근 몸(관중)용 부드러운 음영: 3단 대신 매끈하게 이어지는 그라데이션 (3단이면 작은 몸에서 띠가 각진 면처럼 보임). */
let SOFT: THREE.DataTexture | null = null;
function softGradient(): THREE.DataTexture {
  if (SOFT) return SOFT;
  SOFT = new THREE.DataTexture(new Uint8Array([120, 165, 210, 240, 255]), 5, 1, THREE.RedFormat);
  SOFT.minFilter = SOFT.magFilter = THREE.LinearFilter;
  SOFT.generateMipmaps = false;
  SOFT.needsUpdate = true;
  return SOFT;
}

export function islandMaterial(src: THREE.Material, cache: Map<THREE.Material, THREE.Material>): THREE.Material {
  if (!PBR(src)) {
    // 빛을 안 받는 재질(전광판 · 하늘 · 선)도 섬처럼 톤 매핑 없이
    if ((src as THREE.MeshBasicMaterial).isMeshBasicMaterial) src.toneMapped = false;
    return src;
  }
  const hit = cache.get(src);
  if (hit) return hit;
  const m = new THREE.MeshToonMaterial({
    gradientMap: src.userData.softToon ? softGradient() : gradientMap(),
    color: src.vertexColors ? src.color : soft(src.color),
    map: src.map, alphaMap: src.alphaMap, aoMap: (src as THREE.MeshStandardMaterial).aoMap ?? null,
    emissive: src.emissive, emissiveMap: src.emissiveMap, emissiveIntensity: src.emissiveIntensity,
    vertexColors: src.vertexColors, transparent: src.transparent, opacity: src.opacity, alphaTest: src.alphaTest,
    side: src.side, depthWrite: src.depthWrite, depthTest: src.depthTest,
    polygonOffset: src.polygonOffset, polygonOffsetFactor: src.polygonOffsetFactor, polygonOffsetUnits: src.polygonOffsetUnits,
    fog: src.fog, wireframe: src.wireframe,
  });
  m.toneMapped = false;
  m.name = src.name;
  m.userData = src.userData;
  if (src.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile) {
    m.onBeforeCompile = src.onBeforeCompile;
    const key = src.customProgramCacheKey();
    m.customProgramCacheKey = () => `island:${key}`;
  }
  cache.set(src, m);
  return m;
}

/**
 * root 아래 모든 메시를 섬 재질로 (userData.keepPbr 가 있는 것과 그 아래는 그대로).
 * 원래 재질은 만든 쪽(Track)이 정리하고, 새로 만든 섬 재질은 돌려준 dispose 로 정리.
 */
export function applyIslandStyle(root: THREE.Object3D): { dispose(): void } {
  const cache = new Map<THREE.Material, THREE.Material>();
  const visit = (o: THREE.Object3D): void => {
    if (o.userData.keepPbr) return;
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh && mesh.material) {
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map((x) => islandMaterial(x, cache)) : islandMaterial(mesh.material, cache);
    }
    for (const c of o.children) visit(c);
  };
  visit(root);
  return { dispose: () => { for (const m of cache.values()) m.dispose(); } };
}

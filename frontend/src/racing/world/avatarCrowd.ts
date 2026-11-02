import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SimplifyModifier } from 'three/examples/jsm/modifiers/SimplifyModifier.js';
import { Avatar, defaultLook } from '../../game/character.js';
import { part, type CrowdFigure } from './Crowd';
import type { NpcLookLite } from './npcFigure';

/**
 * 동글서울 그림체 레이스의 관중 = 섬 캐릭터(game/character.js Avatar) 그대로, 섬과 같은 키(1.7 m).
 * 주민마다 한 번 만들어 응원 자세(팔 · 고개)를 잡고 조각을 굽는다:
 *  - 몸: 단색 조각을 색마다 줄여(SimplifyModifier) 정점색 하나로 → 관중 재질(응원 들썩임) 한 번에 그림
 *  - 무늬 조각(사람 얼굴 그림 등): 원래 재질 그대로 (buildCrowd 가 같은 들썩임을 붙인 복제로 그림)
 *  - 멀리: 더 많이 줄인 몸 하나
 * 섬 캐릭터 모듈(캔버스 무늬)을 쓰므로 브라우저에서만 — RacingSession 이 동적 import 로 부른다 (헤드리스 레이스는 예전 관중).
 */

export const CROWD_HEIGHT = 1.7;

/** 주민 종류마다 다른 응원 자세 (팔 들기 · 한 팔 흔들기 · 박수 · 팔짱) — 같은 칸 관중이 다 똑같이 서 있지 않게. */
const POSES: ((j: Record<string, THREE.Object3D>) => void)[] = [
  (j) => { j.armL.rotation.z = -2.5; j.armR.rotation.z = 2.5; }, // 두 팔 번쩍
  (j) => { j.armR.rotation.z = 2.7; j.armL.rotation.x = -0.4; j.head.rotation.z = 0.12; }, // 한 팔 흔들기
  (j) => { j.armL.rotation.x = -1.2; j.armR.rotation.x = -1.2; j.armL.rotation.z = -0.35; j.armR.rotation.z = 0.35; }, // 박수 (팔 앞으로)
  (j) => { j.armL.rotation.z = -2.2; j.armR.rotation.z = 2.2; j.armL.rotation.x = -0.5; j.armR.rotation.x = -0.5; j.head.rotation.x = -0.15; }, // 만세 (앞으로)
  (j) => { j.armR.rotation.x = -2.6; j.head.rotation.y = -0.2; }, // 손들어 가리키기
  (j) => { j.armL.rotation.x = -0.9; j.armR.rotation.x = -0.9; j.armL.rotation.z = 0.5; j.armR.rotation.z = -0.5; }, // 팔짱
];

/** 주민 외형이 없을 때 (개발용 ?racing=): 섬 기본 주민 몇 종류. */
const FALLBACK: NpcLookLite[] = [
  { type: 'human', skin: '#f2c29b', hair: '#3b2416' },
  { type: 'bunny', fur: '#fff4ea', accent: '#ffc9d6' },
  { type: 'cat', fur: '#f4b16b', accent: '#fff1dc' },
  { type: 'bear', fur: '#a9724a', accent: '#f3d5b5' },
  { type: 'dog', fur: '#f0d2a8', accent: '#8a5a33' },
  { type: 'sheep', fur: '#f6efe2', accent: '#ffffff' },
];

const simplifier = new SimplifyModifier();

/** 같은 색 조각 묶음 → 이음매를 붙여(mergeVertices) ratio 만큼 남기고 그 색 정점색으로 (줄이기는 WASM 이라 비동기). */
async function bake(geos: THREE.BufferGeometry[], color: number, ratio: number): Promise<THREE.BufferGeometry> {
  let g = mergeVertices(mergeGeometries(geos)!, 1e-4);
  const n = g.attributes.position.count;
  if (n > 40) {
    const out = await simplifier.modify(g, Math.floor(n * (1 - ratio)));
    g.dispose();
    g = out;
  }
  for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k);
  g.computeVertexNormals();
  return part(g, color, 0);
}

/** 주민 하나 → 관중 한 종류. 앞 = -Z (관중 자리 방향), 발 = y 0. */
async function figure(look: NpcLookLite, pose: number): Promise<CrowdFigure> {
  const a = new Avatar({ ...defaultLook(), ...look }, { height: CROWD_HEIGHT }) as unknown as { root: THREE.Object3D; joints: Record<string, THREE.Object3D> };
  POSES[pose % POSES.length](a.joints);
  a.root.rotation.y = Math.PI; // 섬 캐릭터는 +Z 를 봄
  a.root.updateMatrixWorld(true);
  const plain = new Map<number, THREE.BufferGeometry[]>();
  const textured = new Map<THREE.Material, THREE.BufferGeometry[]>();
  a.root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !mesh.visible || mesh.userData.blobShadow) return; // 발밑 반투명 그림자는 빼고 (구우면 진한 원판)
    let world = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
    if (world.index) world = world.toNonIndexed();
    const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshToonMaterial;
    if (mat.map) {
      if (!textured.has(mat)) textured.set(mat, []);
      textured.get(mat)!.push(world);
      return;
    }
    for (const k of Object.keys(world.attributes)) if (k !== 'position') world.deleteAttribute(k);
    const c = mat.color.getHex();
    if (!plain.has(c)) plain.set(c, []);
    plain.get(c)!.push(world);
  });
  // 가까이: 조각 많은 섬 캐릭터(2~3만 삼각형)를 1/6 쯤으로 · 멀리: 1/60
  const body = await Promise.all([...plain.entries()].map(([c, gs]) => bake(gs.map((g) => g.clone()), c, 0.16)));
  const far = await Promise.all([...plain.entries()].map(([c, gs]) => bake(gs, c, 0.015)));
  const near: CrowdFigure['near'] = [{ geometry: mergeGeometries(body)! }];
  body.forEach((g) => g.dispose());
  for (const [mat, gs] of textured) near.push({ geometry: mergeGeometries(gs)!, texture: mat });
  const farGeo = mergeGeometries(far)!;
  far.forEach((g) => g.dispose());
  return { near, far: farGeo };
}

/** 관중 종류들 (주민 외형마다 하나, 최대 6). */
export function avatarCrowdFigures(looks: readonly NpcLookLite[]): Promise<CrowdFigure[]> {
  return Promise.all((looks.length ? looks : FALLBACK).slice(0, 6).map((l, i) => figure(l, i)));
}

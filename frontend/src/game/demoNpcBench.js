// ============================================================
//  발표 시연 NPC 벤치 (2026-11-22): 동작구 한강 낚시 자리 옆 길가 풀밭에 공원 벤치 하나
//   시연 NPC 현민 · 다영(서버 demo/DemoTrio.java)이 평소 이 벤치 두 자리에 앉아 있다 (anim 'bench' → others.benchSeatAt 이 이 자리 판 높이에 앉힘)
//   서버의 두 사람 평소 자리 = DEMO_NPC_BENCH_SEATS (DemoTrio.DEFS 의 home 과 같아야 함 · tests/demoNpcBench.test.js)
//  섬 소품 · 나무가 다 놓인 뒤(world.finishTrees 의 buildProps 다음) 놓는다 → 섬 다른 곳 무작위 배치는 그대로. 꽃만 둘레를 비움
// ============================================================
import * as THREE from 'three';
import { vcMat } from './city.js';
import { benchGeo, benchSpot } from './props.js';

/** 벤치 가운데 · 앞(+z)이 ry 쪽 = 길 쪽 */
// 11-22: 단풍나무(-21.5, 91.1)와 초록나무(-23.56, 88.37) 가운데 · 올림픽대로 가장자리에서 1.4m (예전 -24.5, 89.6 은 초록나무 뒤에 가려짐) · 그 구간 도로를 봄
export const DEMO_NPC_BENCH = Object.freeze({ x: -22.53, z: 89.74, ry: 2.54 });
/** 벤치 두 자리 [x, z] (props.benchSpot 의 seats): [0] 현민 · [1] 다영 */
export const DEMO_NPC_BENCH_SEATS = Object.freeze(benchSpot(DEMO_NPC_BENCH.x, DEMO_NPC_BENCH.z, DEMO_NPC_BENCH.ry).seats.map((s) => Object.freeze(s)));
const FLOWER_CLEAR = 1.3;

export function buildDemoNpcBench(world, b = DEMO_NPC_BENCH) {
  const mesh = new THREE.Mesh(benchGeo(), vcMat());
  mesh.position.set(b.x, world.groundY ? world.groundY(b.x, b.z) : 0, b.z);
  mesh.rotation.y = b.ry;
  mesh.castShadow = true; mesh.receiveShadow = true;
  mesh.userData.props = 'bench';
  world.scene?.add(mesh);
  // 공원 벤치와 같은 장식 충돌체 (가운데 + 긴 벤치 양 끝) · 앉기 자리 (사람도 E 로 앉을 수 있음)
  const c = Math.cos(b.ry), s = Math.sin(b.ry);
  world.addCollider?.({ type: 'c', x: b.x, z: b.z, r: 0.4, decor: true });
  for (const sx of [-0.62, 0.62]) world.addCollider?.({ type: 'c', x: b.x + sx * c, z: b.z - sx * s, r: 0.35, decor: true });
  world.interactables?.push(benchSpot(b.x, b.z, b.ry));
  (world.flowerClear ||= []).push({ x: b.x, z: b.z, r: FLOWER_CLEAR });
  return mesh;
}

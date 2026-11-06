// ============================================================
//  농장섬 밤 불빛 (2026-11-06): 섬이 밤에 너무 어두워서
//   길 · 광장 모서리 · 빌딩 마당 모서리 · 두 다리 끝 · 과수원 · 벌통 · 풍차 · 연못 · 닭장 · 양 목장 · 장식 밭 옆 가로등
//   (world.buildLamps 가 그림 · 밤에 등이 켜지고 땅에 빛이 고임 — buildLampMap)
//   광장 가판대 사이 꼬마전구 줄 (전구마다 작은 불빛)
//  자리: 길 · 문 앞 · 첫 튜토리얼 밭과 카메라 자리는 비우고, 소품 · 울타리와 겹치지 않게 (tests/farmIslandLights.test.js)
// ============================================================
import { Merger, vcMat } from './city.js';
import { FARM_ISLAND, FARM_PIER } from './farmIsland.js';
import { FARM_DECOR_PROPS } from './farmIslandDecor.js';

const CX = FARM_ISLAND.x, CZ = FARM_ISLAND.z;

// kind: basic = 구리색 가로등 (길 · 광장 · 마당) · garden = 하얀 정원 가로등 (풍차 · 연못 · 목장 · 밭 둘레)
export const FARM_NIGHT_LAMPS = Object.freeze([
  ['pier-w', CX - 2.4, FARM_PIER.shore + 4.3, 'basic'], ['pier-e', CX + 2.4, FARM_PIER.shore + 4.3, 'basic'],
  ['arch-w', CX - 2.4, CZ - 16.2, 'basic'], ['arch-e', CX + 2.4, CZ - 16.2, 'basic'],
  ['plaza-nw', CX - 6.4, CZ - 13.4, 'basic'], ['plaza-ne', CX + 7.2, CZ - 13.8, 'basic'], ['plaza-sw', CX - 6.6, CZ - 6.4, 'basic'],
  ['door-w', CX - 2.7, CZ - 2.2, 'basic'],
  ['yard-nw', CX - 7.3, CZ - 2.2, 'basic'], ['bridge-s', CX - 5.7, CZ + 14.9, 'basic'], ['yard-se', CX + 8.8, CZ + 12.8, 'basic'],
  ['bridge-w', CX - 14.4, CZ - 11.6, 'basic'], ['orchard', CX - 14.2, CZ + 9.4, 'garden'],
  ['river-mid', CX - 9.4, CZ + 6.5, 'garden'], ['hives', CX - 16.6, CZ - 4.4, 'garden'],
  ['windmill', CX - 12.4, CZ + 17.4, 'garden'], ['pond-w', CX - 2.6, CZ + 17.2, 'garden'], ['pond-e', CX + 6.6, CZ + 17.4, 'garden'],
  ['coop', CX + 11.6, CZ + 1.2, 'garden'], ['pen', CX + 10.6, CZ + 10.6, 'garden'],
  ['field-ne', CX + 21.2, CZ - 6.6, 'garden'], ['field-nw', CX + 14.6, CZ - 14.6, 'garden'], ['to-field', CX + 10.4, CZ - 12.4, 'basic'],
].map(([id, x, z, kind]) => Object.freeze({ id, x, z, kind })));
export const LAMP_R = 0.14; // 가로등 충돌 원 (world.buildLamps 와 같음)

// 광장 꼬마전구 줄: 서쪽 가판대 앞 오른쪽 기둥 꼭대기 → 동쪽 가판대 앞 왼쪽 기둥 꼭대기 (가운데가 처짐)
const STALL_POST = { side: 1.0, front: 0.7, top: 2.02 }; // 가판대 기둥 자리 (farmIslandDecor.stall: W/2 − 0.05 · D/2 + 0.25 · 기둥 높이)
export const FESTOON_SAG = 0.42;
export function festoonPoints(n = 15) {
  const [w, e] = FARM_DECOR_PROPS.filter((p) => p.kind === 'stall').sort((a, b) => a.x - b.x);
  const a = [w.x + STALL_POST.side, STALL_POST.top, w.z + STALL_POST.front], b = [e.x - STALL_POST.side, STALL_POST.top, e.z + STALL_POST.front];
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    return [a[0] + (b[0] - a[0]) * t, a[1] - FESTOON_SAG * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t];
  });
}
const BULBS = ['#ffe08a', '#ffb3c7', '#bff0d0', '#ffcf8a', '#c9d8ff'];

export function farmLightColliders() {
  return FARM_NIGHT_LAMPS.map((l) => ({ type: 'c', x: l.x, z: l.z, r: LAMP_R, decor: true }));
}

export function buildFarmIslandLights(world) {
  // 가로등: world.buildLamps 가 gardenLamps 를 그리면서 충돌 원 · 불빛을 붙임
  for (const l of FARM_NIGHT_LAMPS) (world.gardenLamps ||= []).push({ x: l.x, z: l.z, ry: 0, kind: l.kind });
  (world.viewClear ||= []).push(...FARM_NIGHT_LAMPS.map((l) => ({ x: l.x, z: l.z, r: 0.9 }))); // 흩뿌린 나무가 등에 겹치지 않게
  // 꼬마전구 줄: 처지는 전선(짧은 토막) + 전구 + 전구마다 작은 불빛
  const M = new Merger(), pts = festoonPoints();
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, ay, az] = pts[i], [bx, by, bz] = pts[i + 1], len = Math.hypot(bx - ax, by - ay, bz - az);
    M.box(len, 0.018, 0.018, '#3b3330', (ax + bx) / 2, (ay + by) / 2, (az + bz) / 2, 0, 0, Math.atan2(by - ay, bx - ax));
  }
  pts.slice(1, -1).forEach(([x, y, z], i) => {
    const c = BULBS[i % BULBS.length];
    M.box(0.03, 0.05, 0.03, '#3b3330', x, y - 0.04, z);
    M.sphere(0.055, c, x, y - 0.1, z, 1, 1.3, 1);
    (world.glowSpots ||= []).push([x, y - 0.1, z, 0.9, '#ffd59a', [x, z]]);
  });
  const mesh = M.build(vcMat()); mesh.name = 'farm-island-festoon'; mesh.castShadow = false;
  world.scene.add(mesh);
  return mesh;
}

import { NX, NZ, HX, HZ, T, WK, ZN, W, seokchonWaterAt, inLandFill, B63_STREAM_CUT } from './seoulMap.js';
import { footBridges } from './footBridges.js';
import { changpowonWaterAt } from './changpowonGarden.js';
import { botanicWaterAt } from './botanicPark.js';

// The ground texture, movement and minimap must all sample the same masks.
export function field(pred, rad = 1) {
  const raw = new Float32Array(NX * NZ);
  const tmp = new Float32Array(NX * NZ);
  const out = new Float32Array(NX * NZ);
  for (let k = 0; k < raw.length; k++) raw[k] = pred(k) ? 1 : 0;
  const n = rad * 2 + 1;
  for (let z = 0; z < NZ; z++) for (let x = 0; x < NX; x++) {
    let sum = 0;
    for (let d = -rad; d <= rad; d++) sum += raw[z * NX + Math.min(NX - 1, Math.max(0, x + d))];
    tmp[z * NX + x] = sum / n;
  }
  for (let z = 0; z < NZ; z++) for (let x = 0; x < NX; x++) {
    let sum = 0;
    for (let d = -rad; d <= rad; d++) sum += tmp[Math.min(NZ - 1, Math.max(0, z + d)) * NX + x];
    out[z * NX + x] = sum / n;
  }
  return out;
}

export function softField(pred) {
  const raw = new Float32Array(NX * NZ);
  const tmp = new Float32Array(NX * NZ);
  const out = new Float32Array(NX * NZ);
  for (let k = 0; k < raw.length; k++) raw[k] = pred(k) ? 1 : 0;
  const at = (a, x, z) => a[Math.min(NZ - 1, Math.max(0, z)) * NX + Math.min(NX - 1, Math.max(0, x))];
  for (let z = 0; z < NZ; z++) for (let x = 0; x < NX; x++) {
    tmp[z * NX + x] = (at(raw, x - 1, z) + 2 * raw[z * NX + x] + at(raw, x + 1, z)) / 4;
  }
  for (let z = 0; z < NZ; z++) for (let x = 0; x < NX; x++) {
    out[z * NX + x] = (at(tmp, x, z - 1) + 2 * tmp[z * NX + x] + at(tmp, x, z + 1)) / 4;
  }
  return out;
}

export function sample(f, fx, fz) {
  const x = Math.min(NX - 1.001, Math.max(0, fx - 0.5));
  const z = Math.min(NZ - 1.001, Math.max(0, fz - 0.5));
  const x0 = x | 0, z0 = z | 0, ax = x - x0, az = z - z0, k = z0 * NX + x0;
  return (f[k] * (1 - ax) + f[k + 1] * ax) * (1 - az)
    + (f[k + NX] * (1 - ax) + f[k + NX + 1] * ax) * az;
}

export function groundMasks(map) {
  return {
    land: field((k) => map.tile[k] !== T.WATER && map.tile[k] !== T.BRIDGE),
    stream: softField((k) => map.wk[k] === WK.STREAM && (map.tile[k] === T.WATER || map.tile[k] === T.BRIDGE)),
  };
}

export function visibleGround(land, stream, x, z) {
  if (x < -HX || x >= NX - HX || z < -HZ || z >= NZ - HZ) return false;
  return sample(land, x + HX, z + HZ) >= 0.5 && sample(stream, x + HX, z + HZ) <= 0.4;
}

// 왕십리역 남쪽 청계천 물 타일 위에 스무딩된 땅/모래 테두리가
// 긴 직선 흙길처럼 남았다. 선로 경로에 쓰는 타일은 바꾸지 않는다.
export function wangsimniStreamWater(x, z) {
  // 좌표는 넓히기 전 값을 W() 로 넓힘 (물길 폭은 그대로)
  const startX = W(35.5), endX = W(43.7);
  const closestX = Math.max(startX, Math.min(endX, x));
  const centerZ = W(0.4) - (closestX - startX) * 0.035;
  const ribbon = Math.hypot(x - closestX, z - centerZ) < 0.7;
  const mouth = ((x - W(42.7)) / 1.55) ** 2 + ((z - W(-0.08)) / 0.72) ** 2 < 1;
  return ribbon || mouth;
}

export const SMALL_BRIDGE_OVERHANG = 0.35;

export function smallBridgeDeck(map, x, z, overhang = SMALL_BRIDGE_OVERHANG) {
  const [tx, tz] = map.t(x, z);
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    const bx = tx + dx, bz = tz + dz;
    if (!map.inb(bx, bz)) continue;
    const k = map.i(bx, bz);
    if (map.tile[k] !== T.BRIDGE || map.bkind[k] !== 2) continue;
    const x0 = bx - HX, x1 = x0 + 1, z0 = bz - HZ, z1 = z0 + 1;
    const ox = Math.max(x0 - x, x - x1, 0);
    const oz = Math.max(z0 - z, z - z1, 0);
    // Only the player's edge may extend slightly past the original bridge mesh.
    if ((ox <= overhang && oz === 0) || (oz <= overhang && ox === 0)) return true;
  }
  return false;
}

// 한강 다리(bkind 1) 끝에 붙은 땅 칸. 땅 마스크가 다리 칸을 물처럼 세서 이 칸은 물가처럼 흐려지고
//  다리 끝 이음매에 대각선 틈이 생김(차 모서리가 걸림) → 다리 상판에 붙은 땅 칸은 칸 그대로 땅으로 봄
export function hanBridgeBank(map, x, z) {
  const [tx, tz] = map.t(x, z);
  if (!map.inb(tx, tz)) return false;
  const t = map.tile[map.i(tx, tz)];
  if (t === T.WATER || t === T.BRIDGE) return false;
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    const bx = tx + dx, bz = tz + dz;
    if (map.inb(bx, bz) && map.tile[map.i(bx, bz)] === T.BRIDGE && map.bkind[map.i(bx, bz)] === 1) return true;
  }
  return false;
}

// 지천 작은 다리 칸(bkind 2)에서 reach(m) 안쪽인지. 좁은 다리를 건너는 차 판정에 쓴다.
export function nearSmallBridge(map, x, z, reach) {
  const [tx, tz] = map.t(x, z), r = Math.ceil(reach);
  for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
    const bx = tx + dx, bz = tz + dz;
    if (!map.inb(bx, bz)) continue;
    const k = map.i(bx, bz);
    if (map.tile[k] !== T.BRIDGE || map.bkind[k] !== 2) continue;
    const x0 = bx - HX, z0 = bz - HZ;
    if (Math.hypot(Math.max(x0 - x, x - x0 - 1, 0), Math.max(z0 - z, z - z0 - 1, 0)) <= reach) return true;
  }
  return false;
}

export function visibleTerrain(map, land, stream, x, z) {
  if (x < -HX || x >= NX - HX || z < -HZ || z >= NZ - HZ) return false;
  if (wangsimniStreamWater(x, z)) return false;
  if (inLandFill(x, z) && map.wk[map.i(...map.t(x, z))] !== WK.STREAM) return true; // 파인 물가 메움 (seoulMap LAND_FILLS)
  const bw = botanicWaterAt(map, x, z); // 서울식물원 연못·물길: 곡선 물가
  if (bw !== null) return !bw;
  const cp = changpowonWaterAt(map, x, z); // 서울창포원 연못: 칸 계단 대신 물결 진 곡선 물가
  if (cp !== null) return !cp;
  const sk = seokchonWaterAt(x, z); // 석촌호수: 칸 계단 대신 타원 물가
  if (sk !== null) return !sk;
  const [tx, tz] = map.t(x, z);
  const k = map.i(tx, tz), tile = map.tile[k];
  // 이 둑은 강으로 잘라냈으므로 주변 잔디가 스무딩으로 다시 덮지 않게 한다.
  if (tile === T.WATER && map.wk[k] === WK.STREAM && x >= -28 && x < -24 && z >= 74 && z < 79
      && B63_STREAM_CUT.some(([left, top]) => x >= left && x < left + 1 && z >= top && z < top + 1)) return false;
  // 시설물 부지의 마른 타일은 해안선 블러에 깎이지 않게 그대로 그린다.
  if (tile !== T.WATER && tile !== T.BRIDGE && map.zone[k] === ZN.LANDMARK) return true;
  if (visibleGround(land, stream, x, z)) return true;
  // 창포원 다리 왼쪽 둑의 작은 홈만 둥글게 메운다. 물 칸이나 다른 해안선은 바꾸지 않는다.
  if (tile !== T.WATER && tile !== T.BRIDGE && x >= W(46) && x < W(47) && z >= W(-88) && z < W(-87)
    && Math.hypot((x - W(46.6)) / 0.5, (z - W(-87.55)) / 0.55) <= 1) return true;
  // Preserve the original bridge model: fill only the smoothed-out land bank beside it.
  return tile !== T.WATER && tile !== T.BRIDGE && (smallBridgeDeck(map, x, z) || hanBridgeBank(map, x, z));
}

export function walkableSurface(map, land, stream, x, z) {
  if (x < -HX || x >= NX - HX || z < -HZ || z >= NZ - HZ) return false;
  // 보행 다리: 강둑 → 강둑 곧은 띠 (footBridges.js · city.js 가 그리는 상판과 같은 띠) · 띠 끝은 둑 가장자리 흐린 땅까지 덮음
  const foot = map.bkind ? footBridges(map) : null;
  if (foot?.at(x, z)) return true;
  if (visibleTerrain(map, land, stream, x, z)) return true;
  if (map.tileAt(x, z) !== T.BRIDGE) return false;
  const [tx, tz] = map.t(x, z), k = map.i(tx, tz);
  if (map.bkind[k] === 2 && foot?.of[k] >= 0) return false; // 띠 밖 다리 칸 (칸대로면 계단꼴 모서리)
  // 한강 다리 칸: 기울어진 다리는 칸 일부만 상판이라 상판 띠 안만 (seoulMap.hanDeckAt · 다리 정보 없는 지도는 칸 그대로)
  return map.bkind[k] !== 1 || !map.hanDeckAt || !!map.hanDeckAt(x, z);
}

// 걷기·운전 땅 판정 (World.passable 이 충돌체 검사 앞에 그대로 씀 · 테스트도 같은 규칙)
//  vehicle 이면 강변도로(자동차 전용)도 지나감. World 는 섬을 다 지은 뒤 사람도 vehicle 로 넘겨 강변도로를 걷게 함
//  (false 는 섬을 짓는 동안 예전 배치를 지키는 용도). walkRects 는 부두처럼 물 위에 깐 판 (inside 가 있으면 상자 안에서도 그 모양 안만 · 세빛섬)
export function surfacePassable(map, land, stream, x, z, rad, vehicle, walkRects = [], roadBridgeDeckAt = null) {
  if (walkRects.some((w) => x > w.x0 && x < w.x1 && z > w.z0 && z < w.z1 && (!w.inside || w.inside(x, z)))) return true;
  if (!vehicle && map.carOnly(x, z)) return false;
  // 차도용 작은 다리는 곡선 상판으로 그리지만 지도 타일은 물로 남는다.
  // 그린 상판 범위와 같은 판정을 써야 63빌딩 앞 다리 가장자리에 투명 벽이 생기지 않는다.
  const onRoadBridgeDeck = (px, pz) => !!roadBridgeDeckAt?.(px, pz);
  if (!onRoadBridgeDeck(x, z) && !walkableSurface(map, land, stream, x, z)) return false;
  const [tx, tz] = map.t(x, z);
  for (const [dx, dz] of [[rad, 0], [-rad, 0], [0, rad], [0, -rad]]) {
    const sx = x + dx, sz = z + dz;
    const [stx, stz] = map.t(sx, sz);
    if (!vehicle && map.carOnly(sx, sz)) return false;
    // The center is on visible ground; don't let coastline blur reject its
    // radius sample while that sample is still inside the same terrain tile.
    if (!onRoadBridgeDeck(sx, sz)
      && !walkableSurface(map, land, stream, sx, sz)
      && !smallBridgeDeck(map, sx, sz)
      && (stx !== tx || stz !== tz)) return false;
  }
  return true;
}

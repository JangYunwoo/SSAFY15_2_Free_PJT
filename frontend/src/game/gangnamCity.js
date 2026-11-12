// ============================================================
//  강남 도심 (1차): 올림픽대로 남쪽 강남 블록을 도시처럼
//  - 바닥: 블록 안 빈 잔디 칸을 포장 칸(T.PLAZA)으로 · 그림은 회색 도심 바닥 (world.js 'city' · 보도블록 줄눈)
//  - 빌딩: 포장 칸 위 3칸 격자마다 사무 빌딩 한 채 (차도·랜드마크·선로 녹지 띠에서 띄움 · 높이·색은 자리마다 고정)
//  - paintDowntown 은 도로를 깐 뒤(seoulMap) · 빌딩 모양은 gangnamCityScene.js (나무·소품보다 먼저, 충돌체로 자리를 잡음)
// ============================================================
import { NX, NZ, HX, HZ, T, ZN, EX } from './mapConst.js';
import { overlapsMulticampusLot } from './multicampusSite.js';
import { stripNear, lotOnStrip } from './railStrip.js';
import { westOfTancheon } from '../data/tancheon.js';

export const DOWNTOWN_RECTS = Object.freeze([
  Object.freeze([36, 100, 74, 113]), // 강남구 · 서초구 북쪽 (올림픽대로 남쪽 ~ 강남역·코엑스 블록)
]);
const GRID = 3;        // 빌딩 자리 간격 (칸)
const ROAD_GAP = 1;    // 차도 칸에서 이만큼(칸) 떨어진 곳에만 빌딩
// 도심 안 가게(성형외과 · 가구점): 가게와 양옆 차도 사이 · 문 앞은 빌딩을 비움 → 차도에서 가게가 맨 앞줄로 보임
export const DOWNTOWN_SHOPS = Object.freeze(['clinic', 'furniture']);
const SHOP_SIDE_MAX = 8; // 양옆으로 차도를 찾는 최대 거리 (칸)
const SHOP_FRONT = 4;    // 문 앞(남쪽)으로 비우는 깊이 (칸)

export const inDowntownRect = (x, z) => DOWNTOWN_RECTS.some(([x0, x1, z0, z1]) => x >= x0 && x < x1 && z >= z0 && z < z1);

// 도로를 깐 지도에서 블록 안 빈 잔디 칸 → 포장 칸 (map.downtown 표시)
//  블록 안 원래 포장 칸(강남역·코엑스 같은 랜드마크 앞마당)은 바닥 그림만 같은 회색으로 (map.downtownFloor · 빌딩 자리는 아님)
//  선로 칸 · 차도 칸도 바닥 그림만 회색으로 채움 (칸은 그대로) → 곡선 차도 겉면(roadSurface.js)·선로 녹지 띠(railStrip.js)가
//  칸 네모를 다 덮지 않아도 그 사이가 잔디 얼룩 없이 보도블록으로 이어짐
export function paintDowntown(map) {
  const down = new Uint8Array(NX * NZ), floor = new Uint8Array(NX * NZ), rail = new Set(map.transport?.railTiles || []);
  for (let k = 0; k < NX * NZ; k++) {
    const x = (k % NX) + 0.5 - HX, z = ((k / NX) | 0) + 0.5 - HZ;
    // 사각형 범위가 탄천 건너편 공원까지 걸쳐도 도심 포장은 코엑스 쪽 강둑에서 끝낸다.
    if (!inDowntownRect(x, z) || !westOfTancheon(x,z) || map.gu[k] < 0) continue;
    if (map.tile[k] === T.PLAZA) { floor[k] = 1; continue; }
    if ((map.tile[k] === T.ROAD || map.roadClass?.[k]) && map.express[k] === EX.NONE) { floor[k] = 1; continue; }
    if (map.tile[k] !== T.GRASS || map.zone[k] !== ZN.NONE || map.roadClass?.[k] || map.express[k] !== EX.NONE || map.railReserve?.[k]) continue;
    if (rail.has(k)) { floor[k] = 1; continue; }
    down[k] = 1;
    map.tile[k] = T.PLAZA;
  }
  map.downtown = down;
  map.downtownFloor = floor;
  return down;
}

const rnd = (seed) => () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

// 빌딩 자리: 3칸 격자 가운데 · 둘레까지 다 도심 바닥 · 차도에서 ROAD_GAP 칸 떨어짐 · 선로 녹지 띠·연석에 안 걸침
//  shops: 앞을 비울 가게 부지 { x, z, hw, hd } (seoulMap LANDMARKS 중 DOWNTOWN_SHOPS)
export function downtownLots(map, shops = []) {
  const down = map.downtown;
  if (!down) return [];
  const out = [], track = stripNear(map.transport?.railSamples || []);
  const r = rnd(20261025);
  const at = (x, z) => { const [tx, tz] = map.t(x, z); return map.inb(tx, tz) ? map.i(tx, tz) : -1; };
  const isRoad = (x, z) => { const k = at(x, z); return k < 0 || !!map.roadClass?.[k] || map.express[k] !== EX.NONE; };
  const nearRoad = (x, z) => { for (let dz = -ROAD_GAP; dz <= ROAD_GAP; dz++) for (let dx = -ROAD_GAP; dx <= ROAD_GAP; dx++) if (isRoad(x + dx, z + dz)) return true; return false; };
  // 가게마다 비울 네모: 서·동은 가운데 줄에서 처음 만나는 차도까지 · 남(문 앞)은 SHOP_FRONT 칸
  const clear = shops.map((L) => {
    const reach = (sx) => { let n = 0; while (n < SHOP_SIDE_MAX && !isRoad(L.x + sx * (L.hw + n + 0.5), L.z)) n++; return n; };
    return { x0: L.x - L.hw - reach(-1), x1: L.x + L.hw + reach(1), z0: L.z - L.hd, z1: L.z + L.hd + SHOP_FRONT };
  });
  const blocksShop = (b) => clear.some((c) => b.x + b.w / 2 > c.x0 && b.x - b.w / 2 < c.x1 && b.z + b.d / 2 > c.z0 && b.z - b.d / 2 < c.z1);
  for (const [x0, x1, z0, z1] of DOWNTOWN_RECTS) {
    for (let z = z0 + GRID / 2; z < z1; z += GRID) for (let x = x0 + GRID / 2; x < x1; x += GRID) {
      const w = 1.4 + r() * 0.8, d = 1.4 + r() * 0.8, h = 2.4 + r() * 4.2, c = r(), cx = x + (r() - 0.5) * 0.3, cz = z + (r() - 0.5) * 0.3;
      let ok = true;
      for (let dz = -d / 2 - 0.5; dz <= d / 2 + 0.5 && ok; dz += 0.5) for (let dx = -w / 2 - 0.5; dx <= w / 2 + 0.5 && ok; dx += 0.5) { const k = at(cx + dx, cz + dz); if (k < 0 || !down[k]) ok = false; }
      if (!ok || nearRoad(cx, cz) || lotOnStrip(track, cx, cz, w, d)) continue;
      const lot = { x: cx, z: cz, w, d, h, c };
      if (!overlapsMulticampusLot(lot) && !blocksShop(lot)) out.push(lot);
    }
  }
  return out;
}

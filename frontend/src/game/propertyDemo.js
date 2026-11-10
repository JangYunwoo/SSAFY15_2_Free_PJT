// MVP 5 집 목록과 가구 배치 판정. 거래·소유권은 서버를 기준으로 한다.
import { ITEMS, shopItemsOf, soldAt } from '../data/catalog.js';
import { clashes, placedLayer, surfaceUnder, wallError } from './furnitureMount.js';
export const DEMO_PROPERTIES = [
  { id: 'sunny', name: '북촌 햇살집', price: 1200, description: '따뜻한 목재 바닥의 작은 집', icon: '🏡', floor: '#f3d3a6', wall: '#fff8ec', accent: '#ff8fa3' },
  { id: 'garden', name: '북촌 정원집', price: 1900, description: '민트색 벽과 밝은 바닥의 집', icon: '🏠', floor: '#d9d4b3', wall: '#eaffed', accent: '#7fcb98' },
];
// 집 꾸미기 가구 목록: 가구점에서 파는 가구 (shared/items.json · 보상 가구 제외) — 카드 그림은 furnitureImage
const card = ({ id, name, price, size, png }) => ({ id, name, price, size, png, icon: '🪑' });
export const DEMO_FURNITURE = shopItemsOf('furniture').map(card);
// 배치할 수 있는 가구: 가구점 가구 + 다른 가게에서 산 가구 (논현 홈데코 창문)
export const PLACEABLE_FURNITURE = [...DEMO_FURNITURE, ...soldAt('homedecor').map(card)];
export const DEMO_STARTER_PROPERTY = 'sunny';
// 출입 발판(폭 1.6, 깊이 0.8)과 폭은 같고 깊이는 2배인 문 앞 정사각형만 비워 둔다.
export const DOOR_CLEARANCE = { x0: -0.8, x1: 0.8, z0: 2.3, z1: 3.9 };
// interior.js 바닥(9.6 × 7.6)과 벽의 안쪽 면에 맞춘 실제 배치 경계.
export const FLOOR_LIMITS = { minX: -4.8, maxX: 4.8, minZ: -3.8, maxZ: 3.8 };
// 서버 V15 배치 좌표 제약도 만족하도록 중심점의 범위를 더 좁힌다.
export const SERVER_CENTER_LIMITS = { minX: -4.1, maxX: 4.1, minZ: -3.1, maxZ: 3.0 };
// centerLimits 는 넓힌 집이면 homeSites.homeRoom(단계, 층) — 가운데 범위에 더해 바닥 끝(floor) · 못 놓는 칸(blocks)까지 준다.
//  floor · blocks 가 없으면 1단계 방 (FLOOR_LIMITS · 옷장 · 문 앞)
const CLOSET = { x0: -4.25, x1: -2.75, z0: -3.6, z1: -2.7, why: '옷장과 겹쳐요' };
const BASE_BLOCKS = [CLOSET, { ...DOOR_CLEARANCE, why: '출입 통로를 막을 수 없어요' }];

const furniture = (id) => ITEMS[id]?.kind === 'furniture' ? ITEMS[id] : null;

export function placementBounds(itemId, rot, centerLimits = null) {
  const item = furniture(itemId);
  if (!item) return null;
  const [w, d] = item.size;
  const hw = (rot % 2 ? d : w) / 2;
  const hd = (rot % 2 ? w : d) / 2;
  const round = (value) => Math.round(value * 100) / 100;
  const floor = centerLimits?.floor || FLOOR_LIMITS;
  return { minX: Math.max(round(floor.minX + hw), centerLimits?.minX ?? -Infinity),
    maxX: Math.min(round(floor.maxX - hw), centerLimits?.maxX ?? Infinity),
    minZ: Math.max(round(floor.minZ + hd), centerLimits?.minZ ?? -Infinity),
    maxZ: Math.min(round(floor.maxZ - hd), centerLimits?.maxZ ?? Infinity) };
}

export function clampPlacementCenter(itemId, x, z, rot, centerLimits = null) {
  const bounds = placementBounds(itemId, rot, centerLimits);
  if (!bounds) return { x, z };
  return {
    x: Math.max(bounds.minX, Math.min(bounds.maxX, x)),
    z: Math.max(bounds.minZ, Math.min(bounds.maxZ, z)),
  };
}

// 집 내부 실제 크기 및 고정 옷장·출입구와 같은 기준으로 배치 가능 여부를 검사한다. shelf = 받침의 몇 번째 단에 올리는지 (선반장)
export function placementError(itemId, x, z, rot, layout = [], centerLimits = null, shelf = 0) {
  const item = furniture(itemId);
  if (!item) return '배치할 수 없는 가구예요';
  if (![x, z, rot].every(Number.isFinite) || !Number.isInteger(rot) || rot < 0 || rot > 3) return '배치 좌표가 올바르지 않아요';
  const [w, d] = item.size;
  const hw = (rot % 2 ? d : w) / 2;
  const hd = (rot % 2 ? w : d) / 2;
  const bounds = placementBounds(itemId, rot, centerLimits);
  const epsilon = 1e-8;
  if (x < bounds.minX - epsilon || x > bounds.maxX + epsilon ||
    z < bounds.minZ - epsilon || z > bounds.maxZ + epsilon) return '집 밖에는 놓을 수 없어요';
  const overlaps = (ax0, ax1, az0, az1, bx0, bx1, bz0, bz1) =>
    ax0 < bx1 - 0.05 && ax1 > bx0 + 0.05 && az0 < bz1 - 0.05 && az1 > bz0 + 0.05;
  const wall = wallError(item, x, z, rot, centerLimits?.floor || FLOOR_LIMITS); if (wall) return wall;
  for (const b of centerLimits?.blocks || BASE_BLOCKS) if (overlaps(x - hw, x + hw, z - hd, z + hd, b.x0, b.x1, b.z0, b.z1)) return b.why;
  // 층: 바닥 · 벽걸이 · 천장걸이 · 받침 위(소품이 테이블 칸 안에 다 들어감) — 서로 다른 층은 겹쳐도 됨 · 놓인 소품의 층도 새 가구까지 넣고 다시 봄
  const self = { itemId, x, z, rot, shelf }, layer = placedLayer(item, x, z, rot, layout, furniture, shelf);
  for (const placed of layout) {
    const other = furniture(placed.itemId);
    if (!other || !clashes(placedLayer(other, placed.x, placed.z, placed.rot, [...layout.filter((o) => o !== placed), self], furniture, placed.shelf), layer)) continue; // 러그는 러그끼리도 겹쳐도 됨
    const [ow, od] = other.size;
    const ohw = (placed.rot % 2 ? od : ow) / 2;
    const ohd = (placed.rot % 2 ? ow : od) / 2;
    if (overlaps(x - hw, x + hw, z - hd, z + hd,
      placed.x - ohw, placed.x + ohw, placed.z - ohd, placed.z + ohd)) return '다른 가구와 겹쳐요';
  }
  return null;
}

// 놓을 단: prefer 단에 놓을 수 있으면 그대로 · 아니면 빈 단 중 가장 낮은 단 (받침 위가 아니면 0) · 어디에도 못 놓으면 -1
export function fitShelf(itemId, x, z, rot, layout = [], centerLimits = null, prefer = 0) {
  const n = surfaceUnder(furniture(itemId), x, z, rot, layout, furniture)?.shelves || 1;
  for (const s of [Math.min(prefer || 0, n - 1), ...Array.from({ length: n }, (_, i) => i)]) {
    if (!placementError(itemId, x, z, rot, layout, centerLimits, s)) return s;
  }
  return -1;
}

// 빈자리 찾기 → { x, z, shelf } (shelf: 받침 위면 놓을 단)
export function findFreePlacement(itemId, x, z, rot, layout = [], centerLimits = null, shelf = 0) {
  const start = clampPlacementCenter(itemId, x, z, rot, centerLimits);
  const s0 = fitShelf(itemId, start.x, start.z, rot, layout, centerLimits, shelf);
  if (s0 >= 0) return { ...start, shelf: s0 };
  const bounds = placementBounds(itemId, rot, centerLimits);
  if (!bounds) return null;
  const candidates = [];
  for (let px = Math.ceil(bounds.minX * 4) / 4; px <= bounds.maxX; px += 0.25) {
    for (let pz = Math.ceil(bounds.minZ * 4) / 4; pz <= bounds.maxZ; pz += 0.25) {
      candidates.push({ x: px, z: pz, distance: (px - start.x) ** 2 + (pz - start.z) ** 2 });
    }
  }
  candidates.sort((a, b) => a.distance - b.distance);
  for (const candidate of candidates) {
    const s = fitShelf(itemId, candidate.x, candidate.z, rot, layout, centerLimits, shelf);
    if (s >= 0) return { x: candidate.x, z: candidate.z, shelf: s };
  }
  return null;
}

// 옮기기 → { x, z, shelf }: 막히는 쪽으로는 안 감 · 받침 위에서는 고른 단을 지키고, 그 단이 차면 빈 단으로
export function movePlacement(itemId, x, z, rot, dx, dz, layout = [], centerLimits = null, shelf = 0) {
  const x0 = x, z0 = z, steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dz)) / 0.05));
  const round = (value) => Math.round(value * 100) / 100;
  for (let i = 0; i < steps; i++) {
    const nextX = round(clampPlacementCenter(itemId, x + dx / steps, z, rot, centerLimits).x);
    let s = fitShelf(itemId, nextX, z, rot, layout, centerLimits, shelf);
    if (s >= 0) { x = nextX; shelf = s; }
    const nextZ = round(clampPlacementCenter(itemId, x, z + dz / steps, rot, centerLimits).z);
    s = fitShelf(itemId, x, nextZ, rot, layout, centerLimits, shelf);
    if (s >= 0) { z = nextZ; shelf = s; }
  }
  // 소품: 받침 가장자리에서 막히면 받침 위 · 밖의 첫 빈자리로 건너뜀 (조금씩 가면 반쯤 걸친 자리가 늘 받침과 겹쳐 못 지나감)
  const item = furniture(itemId);
  if (item?.tabletop) {
    const under = (px, pz) => !!surfaceUnder(item, px, pz, rot, layout, furniture);
    const hop = (ux, uz) => { // 막힌 쪽으로 0.05 씩 1.5 칸까지 · 받침에서 내려가거나 받침으로 올라갈 때만
      for (let k = 1; k <= 30; k++) {
        const c = clampPlacementCenter(itemId, round(x + ux * k * 0.05), round(z + uz * k * 0.05), rot, centerLimits);
        if (c.x === x && c.z === z) return null; // 방 끝
        const s = fitShelf(itemId, c.x, c.z, rot, layout, centerLimits, shelf);
        if (s >= 0) return under(x, z) || under(c.x, c.z) ? { x: c.x, z: c.z, shelf: s } : null;
      }
      return null;
    };
    const blocked = dx && x === x0 ? hop(Math.sign(dx), 0) : dz && z === z0 ? hop(0, Math.sign(dz)) : null;
    if (blocked) ({ x, z, shelf } = blocked);
  }
  return { x, z, shelf };
}

export class PropertyDemo {
  constructor(save, api) {
    this.save = save;
    this.api = api;
    this.state = { owned: [], layouts: {} };
    this.loaded = false;
  }

  snapshot() {
    const { owned, layouts } = this.state;
    return { coins: this.save.data.coins, owned: [...owned], inventory: { ...this.save.data.inventory },
      layouts: structuredClone(layouts), legacyHouse: this.save.data.house.map((item) => ({ ...item })),
      loaded: this.loaded, online: this.save.online };
  }
  owns(id) { return this.state.owned.includes(id); }
  layout(id) { return this.state.layouts[id]?.map((item) => ({ ...item })) || []; }
  placedCount(itemId) {
    return [...Object.values(this.state.layouts).flat(), ...this.save.data.house]
      .filter((entry) => entry.itemId === itemId).length;
  }
  available(itemId) { return (this.save.data.inventory[itemId] || 0) - this.placedCount(itemId); }
  apply(response) {
    this.save.fromServer(response.player);
    this.state = { owned: response.owned, layouts: response.layouts };
    this.loaded = true;
    return this.snapshot();
  }
  async refresh() {
    if (!this.save.online || !this.save.playerId) throw new Error('집 구매·배치는 서버에 연결되어 있어야 해요');
    return this.apply(await this.api.properties(this.save.playerId));
  }
  async buyProperty(id) {
    if (!this.loaded) await this.refresh();
    return this.apply(await this.api.buyProperty(this.save.playerId, id));
  }
  async buyFurniture(id) {
    if (!this.loaded) await this.refresh();
    return this.apply(await this.api.buyPropertyFurniture(this.save.playerId, id));
  }
  async saveLayout(id, layout) {
    if (!this.owns(id)) throw new Error('소유하지 않은 집이에요');
    if (!Array.isArray(layout) || layout.length > 20) throw new Error('가구는 집마다 최대 20개까지 놓을 수 있어요');
    for (let i = 0; i < layout.length; i++) {
      const entry = layout[i];
      const error = placementError(entry.itemId, entry.x, entry.z, entry.rot, layout.slice(0, i));
      if (error) throw new Error(error);
    }
    return this.apply(await this.api.savePropertyLayout(this.save.playerId, id, layout));
  }
}

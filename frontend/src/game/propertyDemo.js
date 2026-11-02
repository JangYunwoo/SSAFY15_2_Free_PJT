// MVP 5 집 목록과 가구 배치 판정. 거래·소유권은 서버를 기준으로 한다.
import { ITEMS, shopItemsOf } from '../data/catalog.js';
import { clashes, placedLayer, wallError } from './furnitureMount.js';
export const DEMO_PROPERTIES = [
  { id: 'sunny', name: '북촌 햇살집', price: 1200, description: '따뜻한 목재 바닥의 작은 집', icon: '🏡', floor: '#f3d3a6', wall: '#fff8ec', accent: '#ff8fa3' },
  { id: 'garden', name: '북촌 정원집', price: 1900, description: '민트색 벽과 밝은 바닥의 집', icon: '🏠', floor: '#d9d4b3', wall: '#eaffed', accent: '#7fcb98' },
];
// 집 꾸미기 가구 목록: 가구점에서 파는 가구 (shared/items.json · 보상 가구 제외) — 카드 그림은 furnitureImage
export const DEMO_FURNITURE = shopItemsOf('furniture').map(({ id, name, price, size, png }) => ({ id, name, price, size, png, icon: '🪑' }));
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

// 집 내부 실제 크기 및 고정 옷장·출입구와 같은 기준으로 배치 가능 여부를 검사한다.
export function placementError(itemId, x, z, rot, layout = [], centerLimits = null) {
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
  const self = { itemId, x, z, rot }, layer = placedLayer(item, x, z, rot, layout, furniture);
  for (const placed of layout) {
    const other = furniture(placed.itemId);
    if (!other || !clashes(placedLayer(other, placed.x, placed.z, placed.rot, [...layout.filter((o) => o !== placed), self], furniture), layer)) continue; // 러그는 러그끼리도 겹쳐도 됨
    const [ow, od] = other.size;
    const ohw = (placed.rot % 2 ? od : ow) / 2;
    const ohd = (placed.rot % 2 ? ow : od) / 2;
    if (overlaps(x - hw, x + hw, z - hd, z + hd,
      placed.x - ohw, placed.x + ohw, placed.z - ohd, placed.z + ohd)) return '다른 가구와 겹쳐요';
  }
  return null;
}

export function findFreePlacement(itemId, x, z, rot, layout = [], centerLimits = null) {
  const start = clampPlacementCenter(itemId, x, z, rot, centerLimits);
  if (!placementError(itemId, start.x, start.z, rot, layout, centerLimits)) return start;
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
    if (!placementError(itemId, candidate.x, candidate.z, rot, layout, centerLimits)) return { x: candidate.x, z: candidate.z };
  }
  return null;
}

export function movePlacement(itemId, x, z, rot, dx, dz, layout = [], centerLimits = null) {
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dz)) / 0.05));
  const round = (value) => Math.round(value * 100) / 100;
  for (let i = 0; i < steps; i++) {
    const nextX = round(clampPlacementCenter(itemId, x + dx / steps, z, rot, centerLimits).x);
    if (!placementError(itemId, nextX, z, rot, layout, centerLimits)) x = nextX;
    const nextZ = round(clampPlacementCenter(itemId, x, z + dz / steps, rot, centerLimits).z);
    if (!placementError(itemId, x, nextZ, rot, layout, centerLimits)) z = nextZ;
  }
  return { x, z };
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

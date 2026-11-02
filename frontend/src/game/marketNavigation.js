// ============================================================
//  노량진 수산시장 안 배치 · 걷기 판정 (실내 1유닛 = 1m)
//  - 한 층짜리 작은 홀 22 × 18m. 앞(+z) 가운데 입구로 들어오면 정면 끝에 생선 매입 코너가 보인다.
//  - 양옆 벽: 활어 수조 3개씩 · 가운데 통로 양옆: 얼음 진열대 · 뒤쪽 모서리: 회 손질대
//  - 모양(noryangjinInterior.js) · 손님 동선(marketNpcRoutes.js) · 안내 화살표(marketBuyerGuide.js) 가 모두 이 숫자를 쓴다.
// ============================================================

export const MARKET_HALF = Object.freeze({ x: 11, z: 9 }); // 벽 가운데까지
export const MARKET_WALL = Object.freeze({ height: 4.2, thick: 0.3, door: 2.6 }); // door: 입구 반폭
const IN_X = MARKET_HALF.x - MARKET_WALL.thick / 2, IN_Z = MARKET_HALF.z - MARKET_WALL.thick / 2; // 벽 안쪽 면

const box = (name, [x, y, z], [w, h, d]) => Object.freeze({ name, center: Object.freeze([x, y, z]), size: Object.freeze([w, h, d]) });

// 벽에 붙은 활어 수조 (왼쪽 · 오른쪽 벽에 3개씩)
const TANK_W = 1.9, TANK_L = 2.8, TANK_H = 1.5, TANK_Z = [-2.6, 1, 4.6];
const tanks = [-1, 1].flatMap((side) => TANK_Z.map((z, i) =>
  box(`fish-tank-${side < 0 ? 'left' : 'right'}-${i + 1}`, [side * (IN_X - TANK_W / 2), TANK_H / 2, z], [TANK_W, TANK_H, TANK_L])));

const data = Object.freeze({
  player_radius: 0.35,
  player_height: 1.8,
  spawn: Object.freeze([0, 0, 7.4]),
  exit: Object.freeze({ center: Object.freeze([0, 1, 8.5]), size: Object.freeze([MARKET_WALL.door * 2, 2, 0.6]) }),
  floor: Object.freeze({ min_xz: Object.freeze([-IN_X, -IN_Z]), max_xz: Object.freeze([IN_X, IN_Z]), height: 0 }),
  colliders: Object.freeze([
    box('back-wall', [0, MARKET_WALL.height / 2, -MARKET_HALF.z], [MARKET_HALF.x * 2 + 0.3, MARKET_WALL.height, MARKET_WALL.thick]),
    box('left-wall', [-MARKET_HALF.x, MARKET_WALL.height / 2, 0], [MARKET_WALL.thick, MARKET_WALL.height, MARKET_HALF.z * 2]),
    box('right-wall', [MARKET_HALF.x, MARKET_WALL.height / 2, 0], [MARKET_WALL.thick, MARKET_WALL.height, MARKET_HALF.z * 2]),
    ...[-1, 1].map((side) => box(`front-wall-${side < 0 ? 'left' : 'right'}`,
      [side * (MARKET_HALF.x + MARKET_WALL.door) / 2, MARKET_WALL.height / 2, MARKET_HALF.z],
      [MARKET_HALF.x - MARKET_WALL.door, MARKET_WALL.height, MARKET_WALL.thick])),
    // 정면 끝 매입 코너: 카운터 + 양옆 보관대 (매입상 뒤쪽은 들어가지 못함)
    box('buyer-counter', [0, 0.5, -5.4], [5, 1, 1.1]),
    box('buyer-ice-bin', [-3.1, 0.45, -7.15], [1.2, 0.9, 3.4]),
    box('buyer-crate-stack', [3.1, 0.6, -7.15], [1.2, 1.2, 3.4]),
    ...tanks,
    box('ice-display-left', [-4.8, 0.48, 1.4], [3.2, 0.96, 7.2]),
    box('ice-display-right', [4.8, 0.48, 1.4], [3.2, 0.96, 7.2]),
    box('fillet-table-left', [-7.4, 0.48, -7.3], [2.6, 0.96, 1.1]),
    box('fillet-table-right', [7.4, 0.48, -7.3], [2.6, 0.96, 1.1]),
  ]),
});

export const MARKET_NAVIGATION = data;
export const MARKET_BUYER_COUNTER = data.colliders.find(({ name }) => name === 'buyer-counter');
export const MARKET_FISH_TANKS = Object.freeze(data.colliders.filter(({ name }) => name.startsWith('fish-tank-')));
export const MARKET_ICE_DISPLAYS = Object.freeze(data.colliders.filter(({ name }) => name.startsWith('ice-display-')));
export const MARKET_FILLET_TABLES = Object.freeze(data.colliders.filter(({ name }) => name.startsWith('fillet-table-')));
// 매입상: 카운터 뒤에서 입구 쪽(+z)을 봄 · 말 걸기 자리는 카운터 바로 앞 (입구에서 곧장 걸어오면 닿음)
export const MARKET_BUYER = Object.freeze({ x: 0, z: -6.6, yaw: 0, spot: Object.freeze({ x: 0, z: -4.1, r: 1.6 }) });

export function isOnMarketFloor(x, z, radius = 0, floor = data.floor) {
  const { min_xz: [minX, minZ], max_xz: [maxX, maxZ] } = floor;
  return x - radius >= minX && x + radius <= maxX && z - radius >= minZ && z + radius <= maxZ;
}

export class MarketNavigation {
  constructor(nav = data) {
    this.data = nav;
    this.radius = nav.player_radius;
    this.colliders = nav.colliders;
  }

  heightAt() { return this.data.floor.height; }

  canWalk(x, z) {
    const r = this.radius;
    if (![x, z].every(Number.isFinite)) return false;
    if (!isOnMarketFloor(x, z, r, this.data.floor)) return false;
    return !this.colliders.some(({ center: [cx, , cz], size: [w, , d] }) =>
      x > cx - w / 2 - r && x < cx + w / 2 + r && z > cz - d / 2 - r && z < cz + d / 2 + r);
  }

  move(position, dx, dz) {
    if (![dx, dz].every(Number.isFinite)) return;
    // 작은 간격으로 검사해 느린 프레임에서도 수조와 진열대를 통과하지 않는다.
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.12));
    for (let i = 0; i < steps; i++) {
      const x = position.x + dx / steps;
      if (this.canWalk(x, position.z)) position.x = x;
      const z = position.z + dz / steps;
      if (this.canWalk(position.x, z)) position.z = z;
    }
    position.y = this.data.floor.height;
  }
}

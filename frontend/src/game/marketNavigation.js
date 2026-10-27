// 모델 제작 시 함께 내보낸 좌표를 그대로 사용한다. 실내는 1유닛 = 1m.
import data from '../../../assets/seoul-buildings/exports/noryangjin_market_interior.navigation.json' with { type: 'json' };

export const MARKET_NAVIGATION = data;
export const MARKET_BUYER_COUNTER = Object.freeze(data.colliders.find(({ name }) => name === 'buyer-counter'));
export const MARKET_AUCTION_CRATES = Object.freeze(data.colliders.filter(({ name }) => name.startsWith('auction-crate-')));

export function isOnMarketFloor(x, z, radius = 0, floor = data.floor) {
  const regions = floor.regions ?? [floor];
  const inside = (px, pz) => regions.some(({ min_xz: [minX, minZ], max_xz: [maxX, maxZ] }) =>
    px >= minX && px <= maxX && pz >= minZ && pz <= maxZ);
  if (!inside(x, z)) return false;
  // ㄱ자 접합부를 통과할 수 있어야 하므로 각 사각형을 따로 줄이지 않고 원 전체를 합집합에 검사한다.
  for (let i = 0; i < 16; i++) {
    const angle = i * Math.PI / 8;
    if (!inside(x + Math.cos(angle) * radius, z + Math.sin(angle) * radius)) return false;
  }
  return true;
}

export class MarketNavigation {
  constructor(nav = data) {
    this.data = nav;
    this.radius = nav.player_radius;
    this.colliders = nav.colliders.filter((c) => !['stair-footprint', 'mezzanine-slab'].includes(c.name));
  }

  heightAt(x, z, currentY = 0) {
    const { stair_ramp: ramp, balcony } = this.data, r = this.radius;
    if (x >= ramp.min_xz[0] + r && x <= ramp.max_xz[0] - r && z >= ramp.min_xz[1] && z <= ramp.max_xz[1]) {
      const t = (ramp.low_edge_z - z) / (ramp.low_edge_z - ramp.high_edge_z);
      return ramp.low_height + t * (ramp.high_height - ramp.low_height);
    }
    // 같은 x/z에 1층과 2층이 겹친다. 계단으로 올라온 경우에만 2층 바닥을 선택한다.
    if (currentY >= balcony.height - 0.2 && x >= balcony.min_xz[0] && x <= balcony.max_xz[0]
      && z >= balcony.min_xz[1] && z <= balcony.max_xz[1]) return balcony.height;
    return this.data.floor.height;
  }

  canWalk(x, z, currentY = 0) {
    const { player_height: height } = this.data, r = this.radius;
    if (![x, z, currentY].every(Number.isFinite)) return false;
    if (!isOnMarketFloor(x, z, r, this.data.floor)) return false;
    const y = this.heightAt(x, z, currentY);
    // 난간 옆에서 계단으로 순간 이동하거나 2층에서 바로 떨어지는 것을 막는다.
    if (Math.abs(y - currentY) > 0.2) return false;
    return !this.colliders.some(({ center: [cx, cy, cz], size: [w, h, d] }) =>
      y + height > cy - h / 2 + 0.05 && y < cy + h / 2 - 0.05
      && x > cx - w / 2 - r && x < cx + w / 2 + r
      && z > cz - d / 2 - r && z < cz + d / 2 + r);
  }

  move(position, dx, dz) {
    if (![dx, dz].every(Number.isFinite)) return;
    // 작은 간격으로 검사해 느린 프레임에서도 수조와 난간을 통과하지 않는다.
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.12));
    for (let i = 0; i < steps; i++) {
      const x = position.x + dx / steps;
      if (this.canWalk(x, position.z, position.y)) {
        position.x = x; position.y = this.heightAt(x, position.z, position.y);
      }
      const z = position.z + dz / steps;
      if (this.canWalk(position.x, z, position.y)) {
        position.z = z; position.y = this.heightAt(position.x, z, position.y);
      }
    }
  }
}

import { GANGWON_ISLAND } from './seoulMap.js';
import { CLUB, clubAt } from './gangwonClub.js';
import { GANGWON_SPAS, SPA_WATER_Y } from './gangwonSpa.js';
import { GANGWON_POOL, POOL_RY, POOL_WATER_Y } from './gangwonPool.js';
import { BEACH_ZONES } from './gangwonBeach.js';

const at = ({ x, z }, ry, lx, lz) => ({
  x: x + lx * Math.cos(ry) + lz * Math.sin(ry),
  z: z - lx * Math.sin(ry) + lz * Math.cos(ry),
});
const spot = (area, position, face, y = null) => ({ area, ...position, face, y });
const { x: ix, z: iz } = GANGWON_ISLAND;

// Coordinates in each attraction's own frame keep the crowd attached if the attraction moves.
export const GANGWON_CROWD_SPOTS = Object.freeze([
  ...[[-3, -2], [0, -2], [3, -1.8], [-2, 0.2], [1.2, 0.4], [-3, 2.2], [2.8, 2.1]]
    .map(([x, z]) => { const [wx, wz] = clubAt(x, z); return spot('club', { x: wx, z: wz }, CLUB.ry); }),
  spot('spa-west', { x: GANGWON_SPAS[0].x, z: GANGWON_SPAS[0].z }, 0, SPA_WATER_Y - 0.74),
  ...[[-0.75, 0.1], [0.75, 0.1]]
    .map(([x, z]) => spot('spa-east', { x: GANGWON_SPAS[1].x + x, z: GANGWON_SPAS[1].z + z }, 0, SPA_WATER_Y - 0.74)),
  ...[[-3, -2.35], [3, -2.35], [-4.1, 2.15], [0, 3.1], [4.1, 2.15]]
    .map(([x, z], i) => spot('bar', at(BEACH_ZONES.bar, Math.PI / 2, x, z), i < 2 ? Math.PI / 2 : -Math.PI / 2)),
  ...[[-4.5, 2.2], [-1.5, -0.8], [2.8, -0.8], [4.5, 2.2]]
    .map(([x, z]) => spot('pool', at(GANGWON_POOL, POOL_RY, x, GANGWON_POOL.water.dz + z), POOL_RY, POOL_WATER_Y - 0.74)),
]);

// Two short loops on either side of the casino entrance, inside the paved plaza.
export const GANGWON_CASINO_WALK_ROUTES = Object.freeze([
  [[-14, 5.5], [-12.5, 5.5], [-12.5, 12], [-14, 12]],
  [[-16, 8], [-14.5, 8], [-14.5, 14], [-16, 14]],
  [[12.5, 5.5], [14, 5.5], [14, 12], [12.5, 12]],
  [[14.5, 8], [16, 8], [16, 14], [14.5, 14]],
].map((points) => points.map(([dx, dz]) => ({ x: ix + dx, z: iz + dz }))));

export function stepCasinoWalker(walker, route, speed, dt, canWalk) {
  if (walker.wait > 0) return { ...walker, wait: Math.max(0, walker.wait - dt), moving: false };
  const goal = route[walker.target];
  const dx = goal.x - walker.x, dz = goal.z - walker.z, distance = Math.hypot(dx, dz);
  if (distance < 0.06) return { ...walker, target: (walker.target + 1) % route.length, wait: 0.7, moving: false };
  const step = Math.min(distance, speed * dt);
  const x = walker.x + dx / distance * step, z = walker.z + dz / distance * step;
  if (!canWalk(x, z, 0.35)) return { ...walker, target: (walker.target + 1) % route.length, wait: 0.7, moving: false };
  return { x, z, target: walker.target, wait: 0, moving: true, heading: Math.atan2(dx, dz) };
}

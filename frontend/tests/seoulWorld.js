// 실제 동글스울 지도 + 가짜 world (지도 땅 판정 surfacePassable + 선로 기둥 충돌) — 실제 Car.update 로 달려 보는 테스트가 씀
import { SeoulMap } from '../src/game/seoulMap.js';
import { groundMasks, surfacePassable } from '../src/game/terrainSurface.js';
import { railSupports } from '../src/game/railPlan.js';

let shared = null;
export function seoul() {
  if (shared) return shared;
  const map = new SeoulMap();
  const { land, stream } = groundMasks(map);
  const { colliders } = railSupports(map.transport.railSamples);
  const clear = (x, z, r) => colliders.every((c) => Math.abs(x - c.x) > c.r + r + 1 || Math.abs(z - c.z) > c.r + r + 1 || Math.hypot(x - c.x, z - c.z) >= c.r + r);
  const world = { map, scene: { add() {} }, interactables: [], canDrive: (x, z, r = 0.12) => surfacePassable(map, land, stream, x, z, r, true) && clear(x, z, r), clearOfColliders: clear, groundY: () => 0, canWalk: () => true };
  shared = { map, world };
  return shared;
}

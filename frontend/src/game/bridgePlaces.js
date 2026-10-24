import { NX, HX, HZ, T } from './mapConst.js';

// 이름표는 해당 다리의 실제 상판, 검색·길 안내는 북단 진입로에 연결한다.
export function bridgePlaces(map, groundY = () => 1.7) {
  return (map.bridgeInfo || []).map((bridge) => {
    const deck = bridge.tiles.filter((k) => map.tile[k] === T.BRIDGE && map.bkind[k] === 1);
    if (!deck.length) return null;
    const xs = deck.map((k) => k % NX + 0.5 - HX);
    const zs = deck.map((k) => Math.floor(k / NX) + 0.5 - HZ);
    const x = (Math.min(...xs) + Math.max(...xs)) / 2;
    const z = (Math.min(...zs) + Math.max(...zs)) / 2;
    const entry = bridge.nEnd;
    return {
      id: `bridge:${bridge.name}`, name: bridge.name,
      x: entry % NX + 0.5 - HX, z: Math.floor(entry / NX) + 0.5 - HZ,
      a: { x, z, y: groundY(x, z) + 0.65, hw: bridge.hw ?? (bridge.x1 - bridge.x0) / 2, hd: (Math.max(...zs) - Math.min(...zs) + 1) / 2 },
    };
  }).filter(Boolean);
}

import { onGangwonIsland } from './seoulMap.js';
import { onFarmIsland } from './farmIsland.js';

export function cabPlaces(world) {
  const out = [];
  for (const p of world.landmarkPins) out.push({ cat: '명소', name: p.name, x: p.x, z: p.z });
  for (const it of world.interactables) if (it.kind === 'minigame') out.push({ cat: '놀이', name: it.title || it.label, x: it.ret?.[0] ?? it.x, z: it.ret?.[1] ?? it.z });
  for (const s of world.stations || []) out.push({ cat: '지하철', name: `${s.name}역`, x: s.exit[0], z: s.exit[1] });
  for (const p of world.piers || []) out.push({ cat: '수상택시', name: `${p.name} 선착장`, x: p.land[0], z: p.land[1] });
  // 도로 택시의 순간 이동 목록에서만 섬(강원 아일랜드 · 농장섬)을 숨긴다. 수상택시 선착장과 운항은 유지한다.
  return out.filter((place) => !onGangwonIsland(place.x, place.z) && !onFarmIsland(place.x, place.z));
}

// ============================================================
//  섬 ↔ 본토 길 안내 계획 (순수 계산 — DOM/three 없음)
//  걸어서(차로) 물을 건널 수 없으니, 출발지와 목적지가 다른 땅(본토 · 농장섬 · 강원 아일랜드 · 노들섬)이면
//  ① 지금 땅의 선착장까지 걷기(차) 안내 → ② 수상택시를 타면 도착 선착장까지 배 위 안내 → ③ 내리면 목적지까지 걷기 안내.
//  piers: world.piers ({ id, name, x, z }) · islands: [{ id, contains(x, z) }] — id 는 그 섬 선착장 id 와 같다
// ============================================================

// 섬으로 가는 수상택시를 타는 본토 선착장 (농장섬 · 강원 아일랜드는 강동 선착장에서 간다). 없는 섬은 섬 선착장에서 가장 가까운 본토 선착장
export const ISLAND_GATEWAY = Object.freeze({ farm: 'gangdong', gangwon: 'gangdong' });
const AT_PIER = 5; // 섬 선착장 데크 위(섬 타원 바깥으로 살짝 나감)도 그 섬으로 본다

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** (x, z) 가 있는 섬 id · 본토면 null */
export function islandAt(p, islands = [], piers = []) {
  if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z)) return null;
  for (const island of islands) {
    if (island.contains(p.x, p.z)) return island.id;
    const pier = piers.find((q) => q.id === island.id);
    if (pier && dist(p, pier) <= AT_PIER) return island.id;
  }
  return null;
}

const isIslandPier = (pier, islands) => islands.some((i) => i.id === pier.id);
function nearestMainland(piers, islands, to) {
  let best = null, bd = Infinity;
  for (const p of piers) {
    if (isIslandPier(p, islands)) continue;
    const d = dist(p, to);
    if (d < bd) { bd = d; best = p; }
  }
  return best;
}

/** 본토에서 그 섬으로 가는 배를 타는 선착장 */
export function gatewayPier(piers, islands, islandId) {
  const id = ISLAND_GATEWAY[islandId];
  const fixed = id && piers.find((p) => p.id === id);
  if (fixed) return fixed;
  const islandPier = piers.find((p) => p.id === islandId);
  return islandPier ? nearestMainland(piers, islands, islandPier) : null;
}

/** 배를 타고 목적지로 갈 때 내릴 선착장: 섬 안 목적지면 그 섬 선착장 · 본토면 목적지에서 가장 가까운 본토 선착장 */
export function arrivalPier(piers, islands, to) {
  const island = islandAt(to, islands, piers);
  if (island) return piers.find((p) => p.id === island) || null;
  return nearestMainland(piers, islands, to);
}

/** 선착장 · 수상택시를 거쳐 갈지: F1 자동 운전은 바다 · 섬 · 모든 오브젝트를 무시하고 목적지까지 일직선 (carNavigation straightRoute) */
export function shouldPlanIslandRoute({ driving = false, f1 = false, automatic = false } = {}) {
  return !(driving && f1 && automatic);
}

/**
 * 물 건너 목적지 길 안내 계획 · 같은 땅이면 null (그냥 걷기/차 안내)
 * @returns {{ depart, arrive, from: string|null, to: string|null } | null}
 *   depart: 지금 땅에서 배를 탈 선착장 (먼저 걸어갈 곳) · arrive: 배에서 내릴 선착장
 */
export function planIslandRoute({ from, to, piers = [], islands = [] }) {
  const a = islandAt(from, islands, piers), b = islandAt(to, islands, piers);
  if (a === b) return null;
  const depart = a ? piers.find((p) => p.id === a) : gatewayPier(piers, islands, b);
  const arrive = arrivalPier(piers, islands, to);
  if (!depart || !arrive || depart.id === arrive.id) return null;
  return { depart, arrive, from: a, to: b };
}

/**
 * 바다 한가운데로 배를 타고 갈 때 먼저 걸어갈 선착장: 섬에 있으면 그 섬 선착장 · 본토면 목적지에서 가장 가까운 본토 선착장
 * (섬 선착장은 그 섬에서만 걸어서 닿는다)
 */
export function seaDeparturePier({ from, to, piers = [], islands = [] }) {
  const a = islandAt(from, islands, piers);
  if (a) return piers.find((p) => p.id === a) || null;
  return nearestMainland(piers, islands, to);
}

/** 선착장까지 가는 안내 토스트 뒤에 붙일 말 */
export function islandRouteNote(plan, automatic = false) {
  if (automatic) return `${plan.depart.name} 선착장까지 가서 수상택시를 타고 ${plan.arrive.name} 선착장까지 자동으로 가요`;
  return `먼저 ${plan.depart.name} 선착장까지 안내해요 · 수상택시를 타면 ${plan.arrive.name} 선착장까지 이어서 안내해요`;
}

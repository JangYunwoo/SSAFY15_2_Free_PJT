// ============================================================
//  ⛴ 수상택시 위 길 안내
//  걸어서 가던 목적지가 물 건너편이면(또는 농장섬 · 강원 아일랜드처럼 섬 선착장으로 가는 안내면) 배에 타는 순간
//  도착할 선착장까지 화면 방향 화살표 · 남은 거리 · 미니맵 표시로 이어서 안내하고, 내리면 최종 목적지까지 다시 걸어서 안내한다.
//  piers: world.piers ({ id, name, x, z, boatAt }) · place: 원래 목적지 { x, z, name } · hint: 정해 둔 도착 선착장 id
// ============================================================
export const BOAT_ARRIVE = 4;      // 도착 선착장 배 대는 곳에서 이 안이면 'E로 내려요'
const ACROSS_GAIN = 8;             // 다른 선착장이 목적지에 이만큼 이상 더 가까워야 물 건너편으로 봄
const AT_PIER = 3;                 // 목적지가 탄 선착장 바로 앞이면 (선착장까지 가는 안내) 최종 목적지 없음

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// 배를 탈 때 이어 갈 안내 { pier, final } | null — final: 내린 뒤 걸어서 갈 곳 (없으면 null)
export function boatLegFor({ piers = [], from = null, place = null, hint = null, final = undefined } = {}) {
  if (hint) {
    const pier = piers.find((p) => p.id === hint);
    if (!pier || pier.id === from?.id) return null;
    const rest = final !== undefined ? final : place && (!from || dist(place, from) > AT_PIER) && dist(place, pier) > AT_PIER ? place : null;
    return { pier, final: rest || null };
  }
  if (!place) return null;
  let pier = null, best = Infinity;
  for (const p of piers) {
    if (p.id === from?.id) continue;
    const d = dist(place, p);
    if (d < best) { best = d; pier = p; }
  }
  if (!pier || (from && dist(place, from) - best < ACROSS_GAIN)) return null;
  return { pier, final: dist(place, pier) > AT_PIER ? place : null };
}

const COMPASS = ['북', '북동', '동', '남동', '남', '남서', '서', '북서'];
// 지도 방위 (-z 북 · +x 동)
export function compassWord(from, to) {
  const deg = (Math.atan2(to.x - from.x, -(to.z - from.z)) * 180 / Math.PI + 360) % 360;
  return COMPASS[Math.round(deg / 45) % 8];
}

export function boardMessage(from, pier) {
  if (pier.sea) return `${compassWord(from, pier)}쪽 ${pier.name}까지 가세요.`;
  return `${compassWord(from, pier)}쪽 ${pier.name} 선착장으로 가세요. 도착하면 E로 내려요.`;
}

export const SEA_SPOT_NAME = '바다 위 선택한 위치';
/** 바다 한가운데 목적지를 선착장처럼 다루는 도착점 (배를 대지 않고 그 자리에 멈춤 · 내리지 않음) */
export const seaSpotPier = (spot) => ({ id: 'sea', name: spot.name || SEA_SPOT_NAME, x: spot.x, z: spot.z, boatAt: [spot.x, spot.z], sea: true });
/** 안내 · 지도에 보일 도착 이름 */
export const boatGoalName = (pier) => (pier.sea ? pier.name : `${pier.name} 선착장`);

export const boatGuideTarget = (pier) => ({ x: pier.boatAt?.[0] ?? pier.x, z: pier.boatAt?.[1] ?? pier.z });

// 배 안내 표시값 (WorldHud NavigationHud: angle 은 화면 기준 화살표 각도)
// progress: 물길(boatRoute.js)을 따라 남은 거리 · 다음 꺾는 곳 { remaining, next } — 없으면 일직선
export function boatGuideHud(boat, pier, camYaw, speed, progress = null) {
  const to = boatGuideTarget(pier);
  const direct = Math.hypot(to.x - boat.x, to.z - boat.z);
  const aim = progress?.next || to, dx = aim.x - boat.x, dz = aim.z - boat.z;
  const remain = progress ? Math.max(direct, progress.remaining) : direct;
  return {
    mode: 'boat', name: boatGoalName(pier), automatic: false, steps: Math.ceil(remain),
    secs: Math.max(1, Math.ceil(remain / Math.max(1, speed))), arrived: direct <= BOAT_ARRIVE,
    angle: Math.round((Math.atan2(dx, -dz) + camYaw) * 180 / Math.PI),
  };
}

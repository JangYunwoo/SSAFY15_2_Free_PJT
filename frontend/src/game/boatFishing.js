// 배낚시: 출항권 없이, 수상택시를 멈춘 채 선착장에서 떨어진 물 위면 누구나 배 위에서 낚시를 시작한다.
// 화면은 안내 · 시작만 정하고, 탑승 · 정박 속도 · 구역은 서버가 다시 검증한다 (FishingBoatService).

/** 화면에서 정박으로 보는 속도 (서버 기준 0.3 월드 단위/초보다 조금 낮게) */
export const BOAT_ANCHOR_SPEED = 0.25;

/**
 * 배 위 낚시 자리. 타고 있지 않거나 선착장 앞이면 null, 안 되면 { blocked: 이유 }.
 *  이유: 'moving'(배가 움직임) · 'noWater'(하천 · 다리 밑처럼 낚시 안 되는 물)
 * @param {{ riding, v, heading, nearPier, water }} s  water: fishingWaterAt 결과 ('sea' · 'han' · null)
 */
export function boatFishingSpot({ riding, v, heading, nearPier, water }) {
  if (!riding || nearPier) return null;
  const moving = Math.abs(v || 0) > BOAT_ANCHOR_SPEED;
  // 낚시 안 되는 물: 지나가는 동안은 조용히, 멈추면 알려 준다
  if (!water) return moving ? null : { blocked: 'noWater' };
  if (moving) return { blocked: 'moving' };
  return { dx: Math.sin(heading), dz: Math.cos(heading), water };
}

// 배낚시 자리: 수상택시 앞갑판 (선실은 배 가운데보다 뒤 z -0.75~0.25, 뱃머리 쪽 z 0.3~1.15 는 지붕이 없다).
//  b = taxi.update 결과 { x, z, y(선실 안 앉은 높이 = 배 - 0.3), heading }. 갑판 윗면은 배 + 0.24
export const BOAT_DECK_FORWARD = 0.72;
export const BOAT_DECK_RISE = 0.3 + 0.24;
export function boatFishingDeck(b) {
  return { x: b.x + Math.sin(b.heading) * BOAT_DECK_FORWARD, y: b.y + BOAT_DECK_RISE, z: b.z + Math.cos(b.heading) * BOAT_DECK_FORWARD };
}

// 다른 사람 화면의 수상택시 (others.js · 관리자 따라가기): 받은 몸 자리로 배 자리를 되짚는다.
//  앉아 갈 때: 몸 = 배 가운데 - 뱃머리 쪽 0.55 · 배 - 0.3 (engine taxi.riding) · 배낚시: 몸 = 앞갑판 (boatFishingDeck)
//  받은 y 는 0.25m 단위라 그대로 쓰면 배가 물 위로 뜨거나 잠김 → 물 위 높이(BOAT_WATER_Y)에 두고, 다리 밑에서 확 낮아질 때만 받은 높이
//  배낚시 중에는 배가 멈춰 있고 몸은 낚싯대 쪽을 봐서(yaw ≠ 뱃머리) 직전에 앉아 가던 배 자리(last)를 그대로 씀
export const BOAT_WATER_Y = -0.12; // watertaxi.js 배 높이 (출렁임 뺌)
const BOAT_SEAT_BACK = 0.55, BOAT_SEAT_DROP = 0.3, BOAT_SINK_SEEN = 0.4;
export function remoteBoatPose(s, fishing, last = null) {
  let x, z, heading, y;
  if (fishing) {
    const keep = last && Math.hypot(last.x + Math.sin(last.heading) * BOAT_DECK_FORWARD - s.x, last.z + Math.cos(last.heading) * BOAT_DECK_FORWARD - s.z) < 1.5;
    heading = keep ? last.heading : s.yaw;
    x = keep ? last.x : s.x - Math.sin(heading) * BOAT_DECK_FORWARD;
    z = keep ? last.z : s.z - Math.cos(heading) * BOAT_DECK_FORWARD;
    y = s.y - BOAT_DECK_RISE + BOAT_SEAT_DROP;
  } else {
    heading = s.yaw;
    x = s.x + Math.sin(heading) * BOAT_SEAT_BACK;
    z = s.z + Math.cos(heading) * BOAT_SEAT_BACK;
    y = s.y + BOAT_SEAT_DROP;
  }
  const boatY = y < BOAT_WATER_Y - BOAT_SINK_SEEN ? y : BOAT_WATER_Y;
  return { x, z, heading, y: boatY, riderY: boatY - BOAT_SEAT_DROP + (fishing ? BOAT_DECK_RISE : 0) };
}

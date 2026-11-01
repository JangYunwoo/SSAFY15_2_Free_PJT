// ============================================================
//  길 안내 공통 모양 · 도착 원 (docs/1101todo리스트.md #4 · #10)
//  - 바닥 화살표는 메인 미션 · NPC 길 안내 · 차 · 배 모두 같은 모양: 무지개색이 돌고 약 1초마다 밝기가 깜빡인다
//    (빛을 받지 않는 재질 + 노을 보정 끔 → 노을 · 밤 · 붉은 벽돌 위에서도 보임)
//  - 도착 = 바닥에 보이는 큰 원 안에 들어온 순간. 원 그림과 도착 판정이 같은 반경(guideArriveRadius)을 쓴다
// ============================================================

/** 기본 도착 원 반경 (칸): 걷기 · 차 (차는 멈추는 거리까지 넉넉히) */
export const GUIDE_ARRIVE_RADIUS = Object.freeze({ walk: 2.4, car: 6 });
/** 밝기 펄스(깜빡임) 한 번 · 무지개 한 바퀴 (초) */
export const GUIDE_BLINK_SECONDS = 1;
export const GUIDE_HUE_SECONDS = 3;

/** t(초) 에서의 화살표 색 · 밝기: { hue 0..1, lightness, opacity } */
export function guideArrowLook(t) {
  const hue = (((t / GUIDE_HUE_SECONDS) % 1) + 1) % 1;
  const pulse = 0.5 + 0.5 * Math.cos((t * Math.PI * 2) / GUIDE_BLINK_SECONDS); // 1 → 0 → 1 (1초)
  return { hue, lightness: 0.5 + 0.14 * pulse, opacity: 0.5 + 0.5 * pulse };
}

/** 이 안내의 도착 원 반경: 체크포인트처럼 정해진 반경(r)이 있으면 그것, 없으면 걷기/차 기본값 (차는 기본값보다 작아지지 않음) */
export function guideArriveRadius(mode, radius) {
  const base = mode === 'car' ? GUIDE_ARRIVE_RADIUS.car : GUIDE_ARRIVE_RADIUS.walk;
  if (!(Number.isFinite(radius) && radius > 0)) return base;
  return mode === 'car' ? Math.max(radius, base) : radius;
}

export function insideGuideCircle(center, radius, pos) {
  return !!center && !!pos && Math.hypot(pos.x - center.x, pos.z - center.z) <= radius;
}

/** 화살표는 원 테두리까지만: 경로가 처음 원에 들어가는 점에서 자른다 (원 안은 원이 대신 보여 줌) */
export function trimPathToCircle(path, center, radius) {
  if (!path?.length || !center || !(radius > 0)) return path;
  const inside = (p) => Math.hypot(p.x - center.x, p.z - center.z) <= radius;
  if (inside(path[0])) return [path[0]];
  const out = [path[0]];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i];
    if (!inside(b)) { out.push(b); continue; }
    // a(밖) → b(안): 원과 만나는 점 (이분법 · 충분히 정확)
    let lo = 0, hi = 1;
    for (let k = 0; k < 20; k++) {
      const mid = (lo + hi) / 2;
      if (inside({ x: a.x + (b.x - a.x) * mid, z: a.z + (b.z - a.z) * mid })) hi = mid; else lo = mid;
    }
    out.push({ x: a.x + (b.x - a.x) * lo, z: a.z + (b.z - a.z) * lo });
    break;
  }
  return out;
}

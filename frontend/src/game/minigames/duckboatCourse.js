import { RULES, L, HW } from './duckboatPedal.js';
import { rng } from '../rng.js';

// ============================================================
//  오리배 코스 모양 · 물살 · 유람선 · 떠다니는 통나무 · 아이템 뽑기 (순수 계산 — 화면과 서버 DuckboatRace.java 가 같은 식)
//   레이스 계산은 "코스 좌표" 로 함: z = 출발(0) → 결승(-L), x = 물길 가운데에서 옆으로 얼마나
//   화면은 x 에 centerX(z) 를 더해서 굽은 물길 위에 그림 (계산은 곧은 물길 그대로 → 서버와 맞추기 쉬움)
// ============================================================
const C = RULES.course, CUR = RULES.currents, SHIP = RULES.cruise, LOOT = RULES.loot, ITEMS = RULES.items;
export const ITEM_NAMES = LOOT.names; // b.item = 이 목록 번호 + 1 (0 = 없음)
export const itemCode = (name) => ITEM_NAMES.indexOf(name) + 1;

// 물길 가운데 x (s = 출발에서 간 거리): 굽이 여러 개를 더하고 sin(π s/L) 를 곱해 출발·결승에선 곧게
export function centerX(z) {
  const s = -z;
  if (s <= 0 || s >= L) return 0;
  let x = 0;
  for (const [n, a] of C.bends) x += a * Math.sin(Math.PI * n * s / L);
  return x * Math.sin(Math.PI * s / L);
}
// 물길 기울기 (화면에서 배 방향) · 굽은 정도 (가운데 차분, 1m 간격)
export const courseSlope = (z) => (centerX(z - 0.5) - centerX(z + 0.5));
export const curvature = (z) => centerX(z - 1) - 2 * centerX(z) + centerX(z + 1);
// 굽은 곳에서 바깥으로 밀림 (빠를수록 더): 곧게 가는 배는 물길이 휘는 만큼 바깥으로 — 방향키로 안쪽을 잡아야 함
export const driftSpeed = (z, v) => -C.drift * curvature(z) * v * v;

// 물살 구간 · 유람선: 시드로 정함 (잔잔한 쪽 · 유람선 출발 시각 · 방향)
export function courseLayout(seed) {
  const r = rng((seed ^ 0x68e31da4) >>> 0);
  const currents = CUR.map((c) => ({ z0: -L * c.from, z1: -L * c.to, push: c.push, calm: c.calm, side: r() < 0.5 ? -1 : 1 }));
  const ships = SHIP.at.map((f) => ({ z: -L * f, phase: r() * SHIP.period, dir: r() < 0.5 ? -1 : 1 }));
  return { currents, ships };
}
// 이 자리의 물살 (+ = 뒤로 밀림 · 거슬러 오르기, − = 앞으로 밀어 줌): 잔잔한 쪽(side) 가장자리는 calm 배만큼만
export function currentAt(currents, x, z) {
  for (const c of currents) {
    if (z > c.z0 || z < c.z1) continue;
    const w = Math.min(1, Math.max(0, (1 - c.side * x / HW) / 2)); // 잔잔한 쪽 0 → 반대쪽 1
    return c.push * (c.calm + (1 - c.calm) * w);
  }
  return 0;
}
export function currentZone(currents, z) {
  for (let k = 0; k < currents.length; k++) if (z <= currents[k].z0 && z >= currents[k].z1) return k;
  return -1;
}
// 유람선 가운데 x (코스 좌표 · 물길 밖에서 들어와 가로질러 나감) — 시각 t 만 있으면 어디서나 같음
export function shipX(ship, t) {
  const span = HW + SHIP.halfLength + SHIP.wakeLength;
  const k = (t + ship.phase) % SHIP.period;
  return ship.dir * (-span + k * SHIP.speed);
}
// 통나무는 좌우로 둥실둥실 (부표 · 물살 · 상자는 제자리)
export function itemX(it, t) {
  if (it.look !== 'log') return it.x;
  const x = it.x + Math.sin(t * ITEMS.logRate + it.z) * ITEMS.logDrift;
  const lim = HW - ITEMS.xMargin;
  return Math.min(lim, Math.max(-lim, x));
}
// 아이템 뽑기: 앞선 배는 방해 아이템, 뒤처진 배는 로켓 · 비둘기가 잘 나옴 (ahead = 내 앞에 있는 배 수)
export function rollItem(roll, ahead, boats) {
  const w = ahead === 0 ? LOOT.front : ahead >= Math.ceil(boats / 2) ? LOOT.back : LOOT.mid;
  let sum = 0;
  for (const x of w) sum += x;
  let pick = roll * sum;
  for (let k = 0; k < w.length; k++) { pick -= w[k]; if (pick < 0) return k + 1; }
  return w.length;
}

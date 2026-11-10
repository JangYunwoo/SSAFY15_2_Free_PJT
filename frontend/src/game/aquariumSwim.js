// 집 수족관: 수조 크기 · 물고기 나누기 · 헤엄 경로 · 멀리 있을 때 줄이기 (순수 계산 — three 없이 시험)
//  서버는 "어느 집 수족관에 어떤 물고기가 있는지"만 기억한다. 헤엄치는 자리는 여기서 시간으로 정해 모두 같은 모습.

// 가구 id → 칸 수 · 넣을 수 있는 최대 물고기 길이(cm, Infinity = 제한 없음) · 물 공간(수조 안쪽, 가구 바닥 가운데 기준 · m).
//  서버 AquariumRules 와 같은 표 · 같은 나누기 순서 (tests/boatAquarium.test.js 가 확인)
export const AQUARIUMS = {
  aquarium_small: { capacity: 3, maxCm: 40, name: '작은 수족관', inner: { w: 0.78, h: 0.42, d: 0.5, y0: 0.62 } },
  aquarium_medium: { capacity: 6, maxCm: 100, name: '중간 수족관', inner: { w: 1.7, h: 0.5, d: 0.56, y0: 0.6 } },
  aquarium_large: { capacity: 10, maxCm: Infinity, name: '큰 수족관', inner: { w: 2.62, h: 0.58, d: 0.6, y0: 0.58 } },
};
export const isAquarium = (itemId) => !!AQUARIUMS[itemId];
export const aquariumCapacity = (itemIds) => itemIds.reduce((n, id) => n + (AQUARIUMS[id]?.capacity || 0), 0);

// 물고기가 차지하는 칸: [길이 cm 이하, 칸] · 그보다 크면 BIGGEST_SLOTS
export const SLOT_STEPS = [[30, 1], [80, 2], [150, 4]];
export const BIGGEST_SLOTS = 6;
const lenOf = (f) => Number(f?.lengthCm) || 0;
export function fishSlots(lengthCm) {
  for (const [cm, n] of SLOT_STEPS) if (lengthCm <= cm) return n;
  return BIGGEST_SLOTS;
}
export const usedSlots = (fish) => (fish || []).reduce((n, f) => n + fishSlots(lenOf(f)), 0);
const maxCmOf = (id) => AQUARIUMS[id]?.maxCm ?? 0;

/** 이 길이 물고기가 들어갈 수 있는 가장 작은 수족관 id */
export function smallestTankFor(lengthCm) {
  return Object.entries(AQUARIUMS).filter(([, a]) => lengthCm <= a.maxCm).sort((a, b) => a[1].maxCm - b[1].maxCm)[0]?.[0] || 'aquarium_large';
}

/**
 * 물고기를 수족관에 나눔 (서버 AquariumRules.pack 과 같음): 큰 물고기부터, 들어갈 수 있는 가장 작은 수족관 → 남는 칸이 적은 수족관 → 배치 순서.
 *  → fish 와 같은 순서의 수족관 번호 배열, 다 못 넣으면 null
 */
export function packFish(tankItemIds, fish) {
  const room = tankItemIds.map((id) => AQUARIUMS[id]?.capacity || 0);
  const list = fish || [];
  const order = list.map((_, i) => i).sort((a, b) => (lenOf(list[b]) - lenOf(list[a]))
    || (String(list[a].id) < String(list[b].id) ? -1 : String(list[a].id) > String(list[b].id) ? 1 : 0));
  const at = new Array(list.length);
  for (const i of order) {
    const len = lenOf(list[i]), need = fishSlots(len);
    let best = -1;
    for (let t = 0; t < room.length; t++) {
      if (len > maxCmOf(tankItemIds[t]) || room[t] < need) continue;
      if (best < 0) { best = t; continue; }
      const a = maxCmOf(tankItemIds[t]), b = maxCmOf(tankItemIds[best]);
      if (a < b || (a === b && room[t] < room[best])) best = t;
    }
    if (best < 0) return null;
    room[best] -= need;
    at[i] = best;
  }
  return at;
}

/** 수족관 안 물고기에 이 물고기를 더 넣을 수 있나: 'ok' · 'tooBig'(더 큰 수족관 필요) · 'full'(자리 없음) · 'none'(수족관 없음) */
export function canAddFish(tankItemIds, fish, add) {
  if (!tankItemIds.length) return 'none';
  if (lenOf(add) > Math.max(...tankItemIds.map(maxCmOf))) return 'tooBig';
  return packFish(tankItemIds, [...(fish || []), add]) ? 'ok' : 'full';
}

/**
 * 집에 놓인 수족관(배치 순서)마다 들어갈 물고기 → [[물고기…], …].
 *  보통은 packFish 대로. 못 나누면 (예전 데이터 등) 칸을 차례로 채우고, 넘치는 물고기는 버리지 않고 마지막 수족관에
 */
export function assignFish(tankItemIds, fish) {
  const out = tankItemIds.map(() => []);
  if (!out.length) return out;
  const list = fish || [];
  const at = packFish(tankItemIds, list);
  if (at) { list.forEach((f, i) => out[at[i]].push(f)); return out; }
  let t = 0;
  const used = out.map(() => 0);
  for (const f of list) {
    const need = fishSlots(lenOf(f));
    while (t < out.length - 1 && used[t] + need > (AQUARIUMS[tankItemIds[t]]?.capacity || 0)) t++;
    out[t].push(f);
    used[t] += need;
  }
  return out;
}

// 물고기 하나마다 다른 경로 (id 글자로 만든 씨앗)
export function seedOf(id) {
  let h = 2166136261;
  for (const ch of String(id ?? '')) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h / 4294967296;
}

/**
 * 수조 안 물고기 몸 길이 (m): 모든 수족관이 같은 비율(FISH_SCALE)이라 큰 물고기는 크게, 작은 물고기는 작게 보인다
 *  (큰 수족관 폭 2.62m 에 흑새치 350cm 가 1.75m 로 들어가는 비율). 너무 작으면 FISH_MIN_M, 수조보다 크면(예전 데이터) 폭 70% 로 자름
 */
export const FISH_SCALE = 0.5;
export const FISH_MIN_M = 0.06;
export function fishLength(lengthCm, inner) {
  const real = (Number(lengthCm) || 20) / 100 * FISH_SCALE;
  return Math.max(FISH_MIN_M, Math.min(inner.w * 0.7, real));
}

/**
 * t 초에 물고기가 있을 자리 { x, y, z, heading } — 수조 안쪽(몸 길이 반만큼 여유를 둔 상자) 밖으로 절대 나가지 않음.
 *  리사주 곡선이라 늘 부드럽게 오가고 벽에서 되돌아 옴. heading: 머리(+X) 방향 회전 (y 축)
 */
export function swimPose(seed, t, inner, length = 0.2) {
  const mx = Math.max(0, inner.w / 2 - length * 0.6), mz = Math.max(0, inner.d / 2 - length * 0.35);
  const my = Math.max(0, inner.h / 2 - length * 0.3);
  const sp = 0.18 + seed * 0.14, ph = seed * 6.283;
  const fx = (a) => Math.sin(a * sp + ph);
  const x = mx * fx(t), z = mz * Math.sin(t * sp * 1.7 + ph * 2.3);
  const y = inner.y0 + inner.h / 2 + my * 0.7 * Math.sin(t * sp * 0.9 + ph * 3.1);
  // 다음 순간 자리 쪽을 봄
  const dt = 0.05;
  const nx = mx * fx(t + dt), nz = mz * Math.sin((t + dt) * sp * 1.7 + ph * 2.3);
  const heading = Math.atan2(-(nz - z), nx - x || 1e-6);
  return { x, y, z, heading };
}

/** 카메라(또는 플레이어)와 떨어진 거리로 보기 수준: full(매 프레임) · slow(4프레임에 한 번) · hidden(물고기 숨김) */
export const AQUARIUM_LOD = { slow: 9, hidden: 18 };
export function aquariumLod(distance) {
  if (!Number.isFinite(distance)) return 'full';
  if (distance > AQUARIUM_LOD.hidden) return 'hidden';
  if (distance > AQUARIUM_LOD.slow) return 'slow';
  return 'full';
}

// 등급(S+ · S · A · B · C) → 반짝임 색 (높은 등급만)
export const GRADE_GLOW = { 'S+': '#ffd23f', S: '#d58cff', A: '#7fc4ff' };

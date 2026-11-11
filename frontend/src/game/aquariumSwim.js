// 집 수족관: 수조 크기 · 물고기 나누기 · 헤엄 경로 · 멀리 있을 때 줄이기 (순수 계산 — three 없이 시험)
//  서버는 "어느 집 수족관에 어떤 물고기가 있는지"만 기억한다. 헤엄치는 자리는 여기서 시간으로 정해 모두 같은 모습.

// 가구 id → 칸 수 · 넣을 수 있는 최대 물고기 길이(cm, Infinity = 제한 없음) · 물 공간(수조 안쪽, 가구 바닥 가운데 기준 · m).
//  서버 AquariumRules 와 같은 표 · 같은 나누기 순서 (tests/boatAquarium.test.js 가 확인)
export const AQUARIUMS = {
  aquarium_small: { capacity: 3, maxCm: 40, name: '작은 수족관', inner: { w: 0.78, h: 0.42, d: 0.5, y0: 0.62 } },
  aquarium_medium: { capacity: 6, maxCm: 100, name: '중간 수족관', inner: { w: 1.7, h: 0.5, d: 0.56, y0: 0.6 } },
  aquarium_large: { capacity: 10, maxCm: Infinity, name: '큰 수족관', inner: { w: 2.62, h: 0.95, d: 0.6, y0: 0.5 } }, // 큰 물고기(새치 · 참치)가 줄지 않게 높게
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
export const FISH_POWER = 0.7;
export const FISH_MIN_M = 0.06;
export const SAND_M = 0.05; // 바닥 모래 두께 (물고기는 그 위에서만)

// 체형(서버 fish_species.shape)별 사는 모습: 헤엄(swim) · 바닥을 기어다님(bottom: 게 · 새우 · 문어) · 바닥에 누움(lie: 넙치 · 가자미)
const BOTTOM_SHAPES = new Set(['crab', 'shrimp', 'octopus']);
const LYING_SHAPES = new Set(['flat']);
export function fishHabit(shape) {
  if (BOTTOM_SHAPES.has(shape)) return 'bottom';
  if (LYING_SHAPES.has(shape)) return 'lie';
  return 'swim';
}

/**
 * 물고기 크기 (m): 실제 길이 × FISH_SCALE 를 따르되 수조를 뚫지 않게 줄임.
 *  dims = 모형의 길이 1 당 크기 {x: 1(머리→꼬리), y: 높이, z: 폭} (누운 물고기는 누운 뒤 크기). 개복치처럼 몸이 높으면 높이로 줄어듦.
 *  바닥 생물은 돌아도 벽에 닿지 않게 길이 · 폭 중 큰 쪽을 수조 깊이에 맞춤.
 *  → { length, height, width }
 */
export function fishSize(lengthCm, inner, dims = { x: 1, y: 0.5, z: 0.3 }, habit = 'swim') {
  // 100cm = FISH_SCALE(m). 작은 물고기도 보이게 0.7 제곱으로 (길수록 크게는 그대로: 8cm 9cm · 40cm 26cm · 100cm 50cm · 320cm 113cm)
  const real = FISH_SCALE * Math.pow((Number(lengthCm) || 20) / 100, FISH_POWER);
  const x = dims.x || 1, y = Math.max(dims.y || 0, 1e-6), z = Math.max(dims.z || 0, 1e-6);
  const limits = [real, inner.w * 0.7 / x, (inner.h - SAND_M) * 0.85 / y, inner.d * 0.9 / z];
  if (habit !== 'swim') limits.push(Math.min(inner.w, inner.d) * 0.9 / Math.max(x, z));
  const s = Math.max(FISH_MIN_M, Math.min(...limits));
  return { length: s * x, height: s * y, width: s * z };
}

/** 몸 길이만 (예전 호출용) */
export const fishLength = (lengthCm, inner) => fishSize(lengthCm, inner).length;

/**
 * 헤엄치는 물고기: t 초의 자리 { x, y, z, heading } — 머리 · 꼬리 · 등 · 배가 수조 밖으로 절대 나가지 않음.
 *  리사주 곡선이라 늘 부드럽게 오가고 벽에서 되돌아 옴. heading: 머리(+X) 방향 회전 (y 축).
 *  수조 깊이보다 긴 물고기는 앞뒤 벽에 닿지 않을 만큼만 비스듬히 돈다.
 */
export function swimPose(seed, t, inner, length = 0.2, height = length * 0.5, lane = null) {
  const half = length / 2;
  const mx = Math.max(0, inner.w / 2 - length * 0.6), mz = Math.max(0, inner.d / 2 - length * 0.35);
  const water = inner.h - SAND_M, bottom = inner.y0 + SAND_M;
  // 높이 범위: 몸이 물 안에 들어가는 곳. 여러 마리면 마리마다 다른 층(lane)을 써서 서로 덜 겹침
  let lo = bottom + height / 2, hi = inner.y0 + inner.h - height / 2;
  if (hi < lo) lo = hi = bottom + water / 2;
  if (lane && lane.n > 1) {
    const step = water / lane.n, c = bottom + step * (lane.i + 0.5);
    const center = Math.max(lo, Math.min(hi, c));
    const r = Math.max(0, step / 2 - height / 4);
    lo = Math.max(lo, center - r); hi = Math.min(hi, center + r);
  }
  const sp = 0.18 + seed * 0.14, ph = seed * 6.283;
  const at = (a) => ({ x: mx * Math.sin(a * sp + ph), z: mz * Math.sin(a * sp * 1.7 + ph * 2.3) });
  const { x, z } = at(t);
  const y = (lo + hi) / 2 + (hi - lo) / 2 * 0.7 * Math.sin(t * sp * 0.9 + ph * 3.1);
  // Small fish have room to turn in an oval instead of reversing instantly.
  // Reserve their full diagonal radius so even a sideways turn stays inside.
  const radius = Math.hypot(length, length * 0.5) * 0.55;
  if (radius < inner.d * 0.35) {
    const rx = Math.max(0, inner.w / 2 - radius);
    const rz = Math.max(0.01, inner.d / 2 - radius) * 0.7;
    const direction = seed < 0.5 ? 1 : -1;
    const angle = ph + direction * (t * sp + 0.12 * Math.sin(t * sp * 0.7 + ph));
    return {
      x: rx * Math.cos(angle), y, z: rz * Math.sin(angle),
      heading: Math.atan2(-direction * rz * Math.cos(angle), -direction * rx * Math.sin(angle)),
    };
  }
  // 다음 순간 자리 쪽을 봄 · 앞뒤 벽까지 남은 만큼만 기울임
  const n = at(t + 0.05);
  const dx = n.x - x, dz = n.z - z;
  const room = Math.max(0, inner.d / 2 - Math.abs(z));
  const maxOff = half > 0 ? Math.asin(Math.min(1, room / half)) : Math.PI / 2;
  const off = Math.max(-maxOff, Math.min(maxOff, Math.atan2(-dz, Math.abs(dx) || 1e-6)));
  const heading = dx >= 0 ? off : Math.PI - off;
  return { x, y, z, heading };
}

/**
 * 바닥 생물 · 누운 물고기: 모래 위에서 천천히 돌아다님 (누운 물고기는 더 느림). 어느 쪽을 봐도 벽에 닿지 않게 몸 반지름만큼 여유.
 */
export function crawlPose(seed, t, inner, size, habit = 'bottom') {
  const r = Math.max(size.length, size.width) / 2;
  const mx = Math.max(0, inner.w / 2 - r), mz = Math.max(0, inner.d / 2 - r);
  const sp = (habit === 'lie' ? 0.025 : 0.06) + seed * 0.04, ph = seed * 6.283;
  const at = (a) => ({ x: mx * Math.sin(a * sp + ph), z: mz * Math.sin(a * sp * 1.3 + ph * 2.1) });
  const { x, z } = at(t), n = at(t + 0.2);
  const heading = Math.atan2(-(n.z - z), (n.x - x) || 1e-6);
  return { x, y: inner.y0 + SAND_M + size.height / 2, z, heading };
}

/** 체형에 맞는 자리. lane = {i, n}: 헤엄치는 물고기 중 몇 번째인지 (크기 순으로 아래층부터) */
export function fishPose(seed, t, inner, size, habit = 'swim', lane = null) {
  return habit === 'swim' ? swimPose(seed, t, inner, size.length, size.height, lane) : crawlPose(seed, t, inner, size, habit);
}

/** 한 수조의 헤엄치는 물고기에 층 나누기: 큰 물고기부터 아래층 → [{i, n} | null] (바닥 생물은 null) */
export function swimLanes(fish) {
  const swimmers = fish.map((f, k) => ({ k, h: f.size.height, id: String(f.id) })).filter((_, k) => fish[k].habit === 'swim')
    .sort((a, b) => (b.h - a.h) || (a.id < b.id ? -1 : 1));
  const out = fish.map(() => null);
  swimmers.forEach((s, i) => { out[s.k] = { i, n: swimmers.length }; });
  return out;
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

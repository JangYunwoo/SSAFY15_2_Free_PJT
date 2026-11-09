// 집 수족관: 수조 크기 · 물고기 나누기 · 헤엄 경로 · 멀리 있을 때 줄이기 (순수 계산 — three 없이 시험)
//  서버는 "어느 집 수족관에 어떤 물고기가 있는지"만 기억한다. 헤엄치는 자리는 여기서 시간으로 정해 모두 같은 모습.

// 가구 id → 수용량 · 물 공간(수조 안쪽, 가구 바닥 가운데 기준 · m). 서버 AquariumRules 와 수용량이 같아야 함
export const AQUARIUMS = {
  aquarium_small: { capacity: 3, inner: { w: 0.78, h: 0.42, d: 0.5, y0: 0.62 } },
  aquarium_medium: { capacity: 6, inner: { w: 1.7, h: 0.5, d: 0.56, y0: 0.6 } },
  aquarium_large: { capacity: 10, inner: { w: 2.62, h: 0.58, d: 0.6, y0: 0.58 } },
};
export const isAquarium = (itemId) => !!AQUARIUMS[itemId];
export const aquariumCapacity = (itemIds) => itemIds.reduce((n, id) => n + (AQUARIUMS[id]?.capacity || 0), 0);

/** 집에 놓인 수족관(배치 순서)에 물고기를 차례로 채움 → [[물고기…], …] (수족관마다) · 넘치는 물고기는 버리지 않고 마지막 수족관에 */
export function assignFish(tankItemIds, fish) {
  const out = tankItemIds.map(() => []);
  if (!out.length) return out;
  let t = 0;
  for (const f of fish || []) {
    while (t < out.length - 1 && out[t].length >= (AQUARIUMS[tankItemIds[t]]?.capacity || 0)) t++;
    out[t].push(f);
  }
  return out;
}

// 물고기 하나마다 다른 경로 (id 글자로 만든 씨앗)
export function seedOf(id) {
  let h = 2166136261;
  for (const ch of String(id ?? '')) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h / 4294967296;
}

/** 수조 안에 들어가는 물고기 몸 길이 (m): 실제 크기(cm)를 따르되 수조 폭 40% · 높이를 넘지 않게, 너무 작지도 않게 */
export function fishLength(lengthCm, inner) {
  const real = (Number(lengthCm) || 20) / 100 * 0.6; // 실제 크기를 수조에 맞게 줄임
  const max = Math.min(inner.w * 0.4, inner.d * 1.2, inner.h * 1.4);
  return Math.max(0.1, Math.min(max, real));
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

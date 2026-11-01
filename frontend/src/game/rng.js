// 결정적 난수 (매번 같은 맵이 생성되도록)
export function rng(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 자리(칸 좌표 · 순번)마다 따로 정해지는 난수: 한 곳을 고쳐도 다른 자리의 나무·꽃이 밀리지 않음
//  (난수 하나를 섬 전체가 이어 쓰면 앞 칸에서 한 번 덜 뽑는 순간 뒤 칸이 전부 바뀜)
export function spotRng(seed, a, b = 0) {
  let h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(a | 0, 0x27d4eb2f) ^ Math.imul(b | 0, 0x165667b1);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return rng(h ^ (h >>> 16));
}

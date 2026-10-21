// ============================================================
//  차선 그리기 (순수 데이터 — DOM/three 없이 동작, node --test 로 검사)
//  땅 그림(1칸 = P px)의 차도 픽셀에서 바깥까지 거리를 재서
//  - 거리가 가장 큰 줄(도로 가운데) = 노란 중앙선
//  - 4차선(큰길) 칸에서는 가장자리와 가운데 사이 = 흰 점선 차선
//  교차로·길 끝처럼 가운데 거리가 보통 도로 폭과 다른 곳은 선을 긋지 않음
// ============================================================

export const LANE_COLORS = { center: [242, 193, 78], lane: [244, 241, 234] };

// 차도 픽셀 → 바깥(차도 아닌 픽셀)까지 거리 (3-4 챔퍼, 단위 px × 3)
export function edgeDistance(road, W, H) {
  const INF = 0xffff, d = new Uint16Array(W * H);
  for (let i = 0; i < d.length; i++) d[i] = road[i] ? INF : 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x; if (!d[i]) continue;
    let v = d[i];
    v = Math.min(v, x > 0 ? d[i - 1] + 3 : 3, y > 0 ? d[i - W] + 3 : 3);
    v = Math.min(v, x > 0 && y > 0 ? d[i - W - 1] + 4 : 4, x < W - 1 && y > 0 ? d[i - W + 1] + 4 : 4);
    d[i] = v;
  }
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
    const i = y * W + x; if (!d[i]) continue;
    let v = d[i];
    v = Math.min(v, x < W - 1 ? d[i + 1] + 3 : 3, y < H - 1 ? d[i + W] + 3 : 3);
    v = Math.min(v, x < W - 1 && y < H - 1 ? d[i + W + 1] + 4 : 4, x > 0 && y < H - 1 ? d[i + W - 1] + 4 : 4);
    d[i] = v;
  }
  return d;
}

// rgba: 땅 그림 픽셀 (Uint8ClampedArray) · road: 차도 픽셀 1 · lanesAt(px, py): 그 픽셀 칸의 차선 수 (2 또는 4)
// P: 1칸 px. 반환: 칠한 픽셀 수 { center, lane }
// dashLanes: false 면 큰길 차선을 끊지 않고 이어서 칠함 (점선은 그리는 쪽에서 선을 따라 끊음)
export function paintRoadMarkings(rgba, W, H, P, road, lanesAt, { dashLanes = true } = {}) {
  const d = edgeDistance(road, W, H), px = (v) => v / 3;
  // 반폭(px) 기대값: 2차선은 1칸, 4차선은 2칸 (땅 그림 경계가 칸 경계보다 살짝 바깥이라 여유를 둠)
  const band = { 2: [0.75 * P, 1.6 * P], 4: [1.75 * P, 2.75 * P] };
  const put = (i, c) => { const o = i * 4; rgba[o] = c[0]; rgba[o + 1] = c[1]; rgba[o + 2] = c[2]; rgba[o + 3] = 255; };
  const count = { center: 0, lane: 0 };
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x, v = d[i];
    if (!v) continue;
    const lanes = lanesAt(x, y);
    if (!band[lanes]) continue;
    const r = px(v), [lo, hi] = band[lanes];
    // 가운데: 둘레 8칸 중 더 먼 픽셀이 없음 (도로 가운데 줄) · 보통 도로 폭일 때만
    if (r >= lo && r <= hi) {
      let ridge = true;
      for (let dy = -1; dy <= 1 && ridge; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && d[i + dy * W + dx] > v) { ridge = false; break; }
      if (ridge) { put(i, LANE_COLORS.center); count.center++; continue; }
    }
    // 4차선 흰 점선: 가장자리에서 1칸(차선 하나) 들어온 줄, 반폭이 4차선만큼 되는 곳에서만
    if (lanes === 4 && Math.abs(r - (P + 0.5)) <= 0.5 && hasFar(d, W, H, x, y, 3 * 1.75 * P, Math.ceil(1.6 * P))) {
      if (!dashLanes || ((x + y) >> 3) & 1) { put(i, LANE_COLORS.lane); count.lane++; }
    }
  }
  return count;
}

// (x, y) 에서 반경 R px 안에 거리값이 min 이상인 픽셀이 있는지 (4차선 한가운데가 가까이 있음)
function hasFar(d, W, H, x, y, min, R) {
  for (let dy = -R; dy <= R; dy += 2) for (let dx = -R; dx <= R; dx += 2) {
    const X = x + dx, Y = y + dy;
    if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
    if (d[Y * W + X] >= min) return true;
  }
  return false;
}

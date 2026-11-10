// ============================================================
//  차도 중심선 곡선화 + 거리장 굽기 (순수 데이터 — DOM/three 없이 동작, node --test 로 검사)
//   1) 곡선화: roads.json 꺾은선의 사이 꼭짓점마다 원호로 모서리를 둥글림 (양 끝 앵커는 그대로)
//      - 원호 반경은 R_MAX 까지 크게 → 완만한 꺾임은 넓게 휘는 커브
//      - 꼭짓점에서 원호 가운데까지 거리(모서리를 깎는 양)는 DEV_MAX 이하 → 직각 교차로·급커브 모서리가 과하게 깎이지 않음
//      - 원호가 이웃 선분의 절반을 넘지 않음 → 짧은 지그재그가 서로 먹지 않음
//      곧은 구간은 단순화(RDP)에서 이미 한 선분이라 진짜 직선으로 남음
//   2) 굽기: 픽셀(1칸 = P px)마다 가장 가까운 차도 경계까지 거리 + 그 길 중심선에서 떨어진 거리·점선 경계까지 거리·차선 종류
//      여러 길의 합집합이라 교차로·합류는 저절로 하나의 둥근 판이 됨 · 교차로 원 안에서는 차선을 끊음 (junctions)
//      교차로에 닿는 끝은 정지선 자리에서 차선을 끝냄 (laneStops) · 연결로·짧은 조각은 차선 없음
// ============================================================
import { NX, HX, HZ, T, EX } from './mapConst.js';

// 전용 포장이 있는 부지는 공통 앞마당 텍스처에서 제외한다. 실제 차도는 중심선으로 따로 굽는다.
export function roadApronTiles(map, coveredSite) {
  const { x, z, hw, hd } = coveredSite;
  const covered = new Set();
  map.each(x - hw, x + hw - 0.01, z - hd, z + hd - 0.01, (k) => covered.add(k));
  const tiles = [];
  for (let k = 0; k < map.tile.length; k++) {
    if (map.tile[k] === T.ROAD && map.express[k] === EX.NONE && !map.roadClass[k] && !covered.has(k)) tiles.push(k);
  }
  return tiles;
}

export const CURVE = { R_MAX: 6, DEV_MAX: 0.3, ARC_STEP: 0.5 };
const SAG = 0.03; // 원호를 꺾은선으로 나눌 때 현이 안쪽으로 들어가는 최대 깊이 (칸)

// 꺾은선(세계 좌표) → 모서리를 원호로 둥글린 꺾은선
export function smoothPoints(points, { R_MAX, DEV_MAX, ARC_STEP } = CURVE) {
  if (points.length < 3) return points.map((p) => p.slice());
  const out = [points[0].slice()];
  for (let i = 1; i < points.length - 1; i++) {
    const [ax, az] = points[i - 1], [bx, bz] = points[i], [cx, cz] = points[i + 1];
    const l1 = Math.hypot(bx - ax, bz - az), l2 = Math.hypot(cx - bx, cz - bz);
    if (l1 < 1e-6 || l2 < 1e-6) continue;
    const u1 = [(bx - ax) / l1, (bz - az) / l1], u2 = [(cx - bx) / l2, (cz - bz) / l2];
    const cos = Math.max(-1, Math.min(1, u1[0] * u2[0] + u1[1] * u2[1])), turn = Math.acos(cos);
    if (turn < 1e-3) { out.push([bx, bz]); continue; }
    const half = turn / 2, tanH = Math.tan(half), sec = 1 / Math.cos(half);
    // 반경: 크게 휘되, 모서리를 깎는 양(r·(sec-1))과 이웃 선분 절반(접점까지 r·tan)을 넘지 않게
    let r = R_MAX;
    if (sec - 1 > 1e-9) r = Math.min(r, DEV_MAX / (sec - 1));
    r = Math.min(r, (0.5 * Math.min(l1, l2)) / tanH);
    const t = r * tanH;
    const p1 = [bx - u1[0] * t, bz - u1[1] * t], p2 = [bx + u2[0] * t, bz + u2[1] * t];
    // 원호 가운데: 꼭짓점에서 안쪽 이등분선 방향
    const side = u1[0] * u2[1] - u1[1] * u2[0] > 0 ? 1 : -1; // 왼쪽(+)으로 꺾이면 원 가운데는 진행 방향 왼쪽
    const n1 = [-u1[1] * side, u1[0] * side], ox = p1[0] + n1[0] * r, oz = p1[1] + n1[1] * r;
    // 마디 수: 길이 ARC_STEP 마다 + 현이 원호 안쪽으로 SAG 넘게 들어가지 않게 (모서리가 DEV_MAX 보다 더 깎이지 않게)
    const a0 = Math.atan2(p1[1] - oz, p1[0] - ox), sagSteps = r > SAG ? Math.ceil(turn / (2 * Math.acos(1 - SAG / r))) : 1;
    const steps = Math.max(1, Math.ceil((turn * r) / ARC_STEP), sagSteps);
    out.push(p1);
    for (let s = 1; s < steps; s++) { const a = a0 + side * turn * (s / steps); out.push([ox + Math.cos(a) * r, oz + Math.sin(a) * r]); }
    out.push(p2);
  }
  out.push(points[points.length - 1].slice());
  return out;
}

// roads.json 도로마다 곡선(curve)과 누적 길이(arc) 를 붙임
export function smoothRoads(roads) {
  return roads.map((r) => {
    const curve = smoothPoints(r.points), arc = [r.kind === 'bridge' ? curve[0][1] : 0]; // 다리(남북 직선)는 점선 위치를 세계 z 로 → 상판 점선과 맞물림
    for (let i = 1; i < curve.length; i++) arc.push(arc[i - 1] + Math.hypot(curve[i][0] - curve[i - 1][0], curve[i][1] - curve[i - 1][1]));
    return { ...r, curve, arc };
  });
}

// 차선 모양 (칸): 점선 길이·빈 길이 · 큰길 차선 자리 (가운데에서) · 차선 종류
export const DASH = 1.0, GAP = 0.75;
export const LANE_OFFSET = 0.975;                // 큰길(4차선) 흰 점선: 가운데에서 이만큼 (반폭 1.95 의 절반)
export const LINE_HW = 0.06;                     // 흰 차선 반폭
export const YELLOW = [0.045, 0.125];            // 노란 겹실선: 가운데에서 이 사이
// 한강 다리 상판(city.js)과 땅 위 차도가 같은 차선을 쓰도록 공유 (다리는 세계 z 로 점선 위치를 잼)
export const LANE_CODE = { none: 0, two: 1, four: 2 };
export const laneCode = (road) => (road.kind === 'narrow' ? LANE_CODE.none : road.lanes >= 4 ? LANE_CODE.four : LANE_CODE.two);
const PERIOD = DASH + GAP;
export const MIN_LANE_LEN = 6;  // 이보다 짧은 조각·연결로에는 차선(중앙선·점선)을 안 그림
export const MIN_LANE_RUN = 3;  // 양 끝 정지선 사이가 이보다 짧으면 차선을 안 그림 (교차로 사이 짧은 차선 파편)
export const STOP_PAD = 0.4;    // 교차로에 닿는 끝: 노드에서 (만나는 길 중 가장 넓은 반폭 + STOP_PAD) 앞에서 차선을 끝냄 (정지선 자리)
// 도로마다 양 끝의 정지선 거리 [처음, 끝] (0 = 끊지 않음: 막다른 끝 · 곧게 이어지는 끝)
//  교차로에 닿는 끝: 앵커에 셋 이상 · 둘이 35° 넘게 꺾여 만남 · 끝이 다른 길 옆구리(그 길 반폭 안)에 붙음
export function laneStops(roads) {
  const ends = new Map(), endOf = (r, first) => {
    const pts = r.curve, p = first ? pts[0] : pts[pts.length - 1], q = first ? pts[1] : pts[pts.length - 2], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    return { r, first, p, dir: [(q[0] - p[0]) / l, (q[1] - p[1]) / l] };
  };
  for (const r of roads) for (const first of [true, false]) { const a = first ? r.from : r.to; if (!ends.has(a)) ends.set(a, []); ends.get(a).push(endOf(r, first)); }
  const stops = new Map(roads.map((r) => [r, [0, 0]]));
  const set = (e, hw) => { stops.get(e.r)[e.first ? 0 : 1] = Math.max(stops.get(e.r)[e.first ? 0 : 1], hw + STOP_PAD); };
  for (const list of ends.values()) {
    const big = Math.max(...list.map((x) => x.r.halfWidth));
    const turned = list.length === 2 && -(list[0].dir[0] * list[1].dir[0] + list[0].dir[1] * list[1].dir[1]) < Math.cos((35 * Math.PI) / 180);
    if (list.length >= 3 || turned) for (const e of list) set(e, big);
  }
  for (const r of roads) for (const first of [true, false]) {
    const e = endOf(r, first), name = first ? r.from : r.to;
    for (const o of roads) {
      if (o === r || o.from === name || o.to === name) continue;
      for (let i = 0; i < o.curve.length - 1; i++) {
        const [ax, az] = o.curve[i], [bx, bz] = o.curve[i + 1], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
        if (Math.abs(e.p[0] - ax) > 12 && Math.abs(e.p[0] - bx) > 12) continue;
        const u = Math.max(0, Math.min(1, ((e.p[0] - ax) * dx + (e.p[1] - az) * dz) / l2));
        if (Math.hypot(e.p[0] - ax - dx * u, e.p[1] - az - dz * u) < o.halfWidth + 0.1) { set(e, Math.max(o.halfWidth, r.halfWidth)); break; }
      }
    }
  }
  return roads.map((r) => (r.kind === 'bridge' ? [0, 0] : stops.get(r)));
}
// 선을 따라 잰 길이 s → 가장 가까운 점선 경계까지 거리 (칸, 점선 안쪽 +). 경계 근처에서 직선이라 보간해도 끝이 반듯함
export const dashDist = (s) => { const p = ((s % PERIOD) + PERIOD) % PERIOD; return p < DASH ? Math.min(p, DASH - p) : -Math.min(p - DASH, PERIOD - p); };

// 굽기: W×H 픽셀 (1칸 = P px) 마다 가장 가까운 차도(경계까지 거리 기준) 하나의 값을 담음
//  e: 차도 경계까지 거리 (칸, 안쪽 음수, 차도에서 margin 칸 넘게 먼 곳은 margin)
//  c: 그 도로 중심선에서 떨어진 거리 (칸, 진행 방향 왼쪽 +) · dash: 점선 경계까지 거리 · lane: 차선 종류 (LANE_CODE)
//  seam: 이웃 픽셀과 가장 가까운 도로가 달라 c 가 크게 뛰는 곳 (보간하면 가짜 선이 생기므로 차선을 끊음)
//  셰이더는 경계 근처(연석·안티에일리어싱)만 거리가 필요해서 margin 은 작게 · 긴 선분은 짧게 쪼개 감싸는 네모를 줄임 (굽는 시간)
//  extraTiles: 판정 길(roadClass)은 아니지만 차도로 칠해진 칸 (랜드마크 앞마당 등) → 칸 네모 그대로 차도, 차선 없음
export function bakeRoads(roads, W, H, P, { margin = 0.6, extraTiles = [], piece = 2 } = {}) {
  const N = W * H, e = new Float32Array(N).fill(margin), c = new Float32Array(N), dash = new Float32Array(N), lane = new Uint8Array(N), id = new Int32Array(N).fill(-1);
  const real = roads.filter((r) => !r.taper), realStops = laneStops(real), circles = junctions(real); // 깔때기(그리기만)는 교차로 원·정지선 계산에서 뺌
  const stops = roads.map((r) => (r.taper ? [0, 0] : realStops[real.indexOf(r)]));
  roads.forEach((road, ri) => {
    const hw = road.halfWidth, pts = road.curve.map(([x, z]) => [(x + HX) * P, (z + HZ) * P]), flat = road.caps === 'flat';
    const a0 = road.arc[0], total = road.arc[road.arc.length - 1] - a0, [stopA, stopB] = stops[ri];
    const last = pts.length - 2, R = (hw + margin) * P, code = road.kind === 'connector' || total < MIN_LANE_LEN || total - stopA - stopB < MIN_LANE_RUN ? LANE_CODE.none : laneCode(road);
    // 점선은 정지선(처음 끝)에서 새로 시작 · 끝 정지선 앞에 반 칸 미만으로 남는 점선 조각은 지움 (다리는 상판과 맞추려고 세계 z 그대로)
    const phase = road.kind === 'bridge' ? 0 : a0 + stopA, usable = total - stopB;
    // 몸통이 교차로 원(T자·X자)을 지나는 구간 [s0, s1]: 그 구간은 차선 없음, 걸친 점선은 통째로 지움
    const cuts = [];
    if (road.kind !== 'bridge') {
      let inside = false, sIn = 0, sLast = 0;
      for (let i = 0; i < road.curve.length - 1; i++) {
        const [ax, az] = road.curve[i], [bx, bz] = road.curve[i + 1], l = road.arc[i + 1] - road.arc[i], n = Math.max(1, Math.ceil(l / 0.25));
        for (let j = 0; j <= n; j++) {
          const x = ax + ((bx - ax) * j) / n, z = az + ((bz - az) * j) / n, s = road.arc[i] + (l * j) / n;
          const hit = circles.some(([cx, cz, r]) => Math.hypot(x - cx, z - cz) <= r);
          if (hit && !inside) { inside = true; sIn = s; } else if (!hit && inside) { inside = false; cuts.push([sIn, sLast]); }
          if (hit) sLast = s;
        }
      }
      if (inside) cuts.push([sIn, road.arc[road.arc.length - 1]]);
    }
    const cutAt = (s) => cuts.some(([p, q]) => s >= p && s <= q);
    const dashAt = (s) => {
      const d = dashDist(s - phase);
      if (d <= 0 || road.kind === 'bridge') return d;
      const start = stopA + Math.floor((s - phase) / PERIOD) * PERIOD;
      if (cuts.some(([p, q]) => a0 + start <= q && a0 + start + DASH >= p)) return -GAP / 2; // 교차로 원에 걸친 점선은 통째로
      return usable - start < DASH / 2 ? -GAP / 2 : d;
    };
    for (let i = 0; i <= last; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1], cutA = flat && i === 0, cutB = flat && i === last;
      const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz, len = Math.sqrt(l2), s0 = road.arc[i], sl = road.arc[i + 1] - s0;
      const n = Math.max(1, Math.ceil(len / (piece * P)));
      for (let j = 0; j < n; j++) { // 선분 조각마다 감싸는 네모 (거리는 늘 원래 선분 전체에 대해 잼)
        const px0 = ax + (dx * j) / n, pz0 = az + (dz * j) / n, px1 = ax + (dx * (j + 1)) / n, pz1 = az + (dz * (j + 1)) / n;
        const x0 = Math.max(0, Math.floor(Math.min(px0, px1) - R)), x1 = Math.min(W - 1, Math.ceil(Math.max(px0, px1) + R));
        const y0 = Math.max(0, Math.floor(Math.min(pz0, pz1) - R)), y1 = Math.min(H - 1, Math.ceil(Math.max(pz0, pz1) + R));
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
          const k = y * W + x, lim = (e[k] + hw) * P; // 이보다 가까울 때만 고침 (제곱으로 먼저 비교해 제곱근을 아낌)
          if (lim <= 0) continue;
          const qx = x + 0.5 - ax, qz = y + 0.5 - az;
          let u = l2 ? (qx * dx + qz * dz) / l2 : 0;
          if ((cutA && u < 0) || (cutB && u > 1)) continue;
          u = u < 0 ? 0 : u > 1 ? 1 : u;
          const rx = qx - dx * u, rz = qz - dz * u, d2 = rx * rx + rz * rz;
          if (d2 >= lim * lim) continue;
          e[k] = Math.sqrt(d2) / P - hw;
          c[k] = len ? (dx * qz - dz * qx) / len / P : 0;
          const s = s0 + u * sl, rel = s - a0;
          dash[k] = dashAt(s);
          lane[k] = rel < stopA || total - rel < stopB || cutAt(s) ? LANE_CODE.none : code; // 정지선 안(교차로 쪽)·교차로 원 구간은 차선 없음
          id[k] = ri;
        }
      }
    }
  });
  for (const k of extraTiles) { // 칸 네모까지 거리 (안쪽 음수)
    const tx = k % NX, tz = (k / NX) | 0, R = margin * P;
    const x0 = Math.max(0, Math.floor(tx * P - R)), x1 = Math.min(W - 1, Math.ceil((tx + 1) * P + R));
    const y0 = Math.max(0, Math.floor(tz * P - R)), y1 = Math.min(H - 1, Math.ceil((tz + 1) * P + R));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = (x + 0.5) / P, pz = (y + 0.5) / P;
      const dx = Math.abs(px - (tx + 0.5)) - 0.5, dz = Math.abs(pz - (tz + 0.5)) - 0.5;
      const d = Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) + Math.min(Math.max(dx, dz), 0), i = y * W + x;
      if (d < e[i]) { e[i] = d; lane[i] = LANE_CODE.none; id[i] = -2; }
    }
  }
  // 경계 이음매: 오른쪽·아래 이웃과 도로가 다르고 (c 가 0.2칸 넘게 뛰거나 차선 종류가 다름) → 양쪽 픽셀 모두
  const seam = new Uint8Array(N);
  const cut = (a, b) => id[a] !== id[b] && id[a] !== -1 && id[b] !== -1 && (Math.abs(c[a] - c[b]) > 0.2 || lane[a] !== lane[b]);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const k = y * W + x;
    if (x + 1 < W && cut(k, k + 1)) seam[k] = seam[k + 1] = 1;
    if (y + 1 < H && cut(k, k + W)) seam[k] = seam[k + W] = 1;
  }
  return { e, c, dash, lane, seam };
}

// 교차로: 차선을 끊을 원 [x, z, r] (세계 좌표, 칸)
//  - 세 길 이상이 만나는 앵커 · 두 길이 크게 꺾여 만나는 앵커 (35° 넘게)
//  - 한 길의 끝이 다른 길 옆구리에 붙는 곳 (T자 길) · 두 길의 몸통이 엇갈리는 곳 (X자 길)
//  반경 = 만나는 길 중 가장 넓은 반폭 + 여유 (차선이 다른 길 안으로 들어가지 않고 그 앞에서 끊김)
// 한강 다리 끝 깔때기 (그리기만): 다리 끝에 길이 하나만 이어지면 그 길을 따라 TAPER_LEN 칸 동안 다리 폭에서 길 폭으로 천천히 좁아지는 조각을 덧그림
//  4차선 다리 끝에서 2차선 길로 바로 줄어 모서리가 계단처럼 튀어나오던 것 · 차선은 안 그림 (connector) · 판정 칸·노드는 그대로
export const TAPER_LEN = 3, TAPER_STEPS = 6;
export function bridgeTapers(curves) {
  const out = [], near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.05;
  for (const b of curves) if (b.kind === 'bridge') for (const E of [b.curve[0], b.curve[b.curve.length - 1]]) {
    const attached = curves.filter((r) => r !== b && r.kind !== 'bridge' && (near(r.curve[0], E) || near(r.curve[r.curve.length - 1], E)));
    if (attached.length !== 1) continue;
    const r = attached[0], pts = near(r.curve[0], E) ? r.curve : [...r.curve].reverse();
    const at = (s) => { let acc = 0; for (let i = 1; i < pts.length; i++) { const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); if (acc + l >= s) { const u = (s - acc) / (l || 1); return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * u, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * u]; } acc += l; } return pts[pts.length - 1]; };
    for (let i = 0; i < TAPER_STEPS; i++) {
      const s0 = (TAPER_LEN * i) / TAPER_STEPS, s1 = (TAPER_LEN * (i + 1)) / TAPER_STEPS, u = (i + 0.5) / TAPER_STEPS;
      const p = at(s0), q = at(s1), hw = b.halfWidth + (r.halfWidth - b.halfWidth) * u;
      out.push({ kind: 'connector', taper: true, name: '다리 끝 깔때기', halfWidth: hw, lanes: 2, curve: [p, q], arc: [0, Math.hypot(q[0] - p[0], q[1] - p[1])] });
    }
  }
  return out;
}

// T 자 끝 (넓은 길 하나가 좁은 길 둘이 곧게 지나가는 곳에서 끝남 · 성수대교 북단): 넓은 길 그림을 (반폭 차)만큼 덜 그려
//  둥근 끝이 지나가는 길 바깥으로 불룩 나오지 않게 · 그리기만 (판정 칸·노드는 그대로)
export function trimTEnds(curves) {
  const key = ([x, z]) => `${Math.round(x * 1000) / 1000},${Math.round(z * 1000) / 1000}`, at = new Map();
  for (const r of curves) for (const first of [true, false]) {
    const pts = r.curve, p = first ? pts[0] : pts[pts.length - 1], q = first ? pts[1] : pts[pts.length - 2], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    const k = key(p); if (!at.has(k)) at.set(k, []); at.get(k).push({ r, first, dir: [(q[0] - p[0]) / l, (q[1] - p[1]) / l] });
  }
  for (const list of at.values()) {
    if (list.length !== 3) continue;
    const big = Math.max(...list.map((e) => e.r.halfWidth)), wide = list.filter((e) => e.r.halfWidth >= big - 0.01), narrow = list.filter((e) => e.r.halfWidth < big - 0.01);
    if (wide.length !== 1 || narrow.length !== 2 || -(narrow[0].dir[0] * narrow[1].dir[0] + narrow[0].dir[1] * narrow[1].dir[1]) <= 0.7) continue;
    const { r, first } = wide[0], cut = big - Math.max(...narrow.map((e) => e.r.halfWidth)), pts = r.curve;
    let rest = cut;
    while (rest > 0 && pts.length > 2) {
      const [a, b] = first ? [pts[0], pts[1]] : [pts[pts.length - 1], pts[pts.length - 2]], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (l > rest) { const p = [a[0] + ((b[0] - a[0]) * rest) / l, a[1] + ((b[1] - a[1]) * rest) / l]; if (first) { pts[0] = p; r.arc && (r.arc[0] += rest); } else { pts[pts.length - 1] = p; r.arc && (r.arc[r.arc.length - 1] -= rest); } break; }
      if (first) { pts.shift(); r.arc?.shift(); } else { pts.pop(); r.arc?.pop(); }
      rest -= l;
    }
  }
  return curves;
}

export function junctions(roads, pad = 0.35) {
  const ends = new Map(); // 앵커 → [{ road, p, dir }]
  const endOf = (r, first) => {
    const pts = r.curve, p = first ? pts[0] : pts[pts.length - 1], q = first ? pts[1] : pts[pts.length - 2];
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    return { road: r, p, dir: [(q[0] - p[0]) / l, (q[1] - p[1]) / l] }; // 앵커에서 길 안쪽으로
  };
  for (const r of roads) for (const [a, first] of [[r.from, true], [r.to, false]]) {
    if (!ends.has(a)) ends.set(a, []);
    ends.get(a).push(endOf(r, first));
  }
  const out = [];
  for (const list of ends.values()) {
    const big = Math.max(...list.map((x) => x.road.halfWidth));
    const [x, z] = list[0].p;
    // 넓은 길 하나가 좁은 길 둘이 곧게 지나가는 곳에서 끝나는 T 자(성수대교 북단 = 4차선 다리 끝 + 2차선 강변북로): 원을 지나가는 길 폭으로
    //  (넓은 길 폭의 원이면 지나가는 길 바깥으로 불룩 튀어나옴 · 넓은 길은 지나가는 길 가운데까지 와서 끝남)
    const narrow = list.filter((e) => e.road.halfWidth < big - 0.01);
    if (list.length === 3 && narrow.length === 2 && -(narrow[0].dir[0] * narrow[1].dir[0] + narrow[0].dir[1] * narrow[1].dir[1]) > 0.7) out.push([...narrow[0].p, Math.max(...narrow.map((e) => e.road.halfWidth)) + pad]);
    else if (list.length >= 3) out.push([x, z, big + pad]);
    else if (list.length === 2) {
      const [a, b] = list, cos = -(a.dir[0] * b.dir[0] + a.dir[1] * b.dir[1]); // 이어지는 방향이면 1
      if (cos < Math.cos((35 * Math.PI) / 180)) out.push([x, z, big + pad]);
    }
  }
  // T자 길: 끝점이 다른 길 중심선 가까이 (그 길 반폭 안)에 있고 그 길의 양 끝은 아님
  //  선분을 4칸 격자에 나눠 담아 끝점 근처 칸만 봄
  const G = 4, grid = new Map(), cell = (x, z) => `${Math.floor(x / G)},${Math.floor(z / G)}`;
  roads.forEach((o, oi) => {
    for (let i = 0; i < o.curve.length - 1; i++) {
      const [ax, az] = o.curve[i], [bx, bz] = o.curve[i + 1], r = o.halfWidth + 0.1;
      for (let gx = Math.floor((Math.min(ax, bx) - r) / G); gx <= Math.floor((Math.max(ax, bx) + r) / G); gx++)
        for (let gz = Math.floor((Math.min(az, bz) - r) / G); gz <= Math.floor((Math.max(az, bz) + r) / G); gz++) {
          const k = `${gx},${gz}`; if (!grid.has(k)) grid.set(k, []); grid.get(k).push([oi, i]);
        }
    }
  });
  // 몸통끼리 엇갈리는 곳 (X자 교차로: 두 길 다 끝이 아님) — 같은 격자 칸에 든 다른 길 선분끼리 교차점
  const seen = new Set();
  for (const list of grid.values()) for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) {
    const [ri, i] = list[a], [oj, j] = list[b];
    if (ri === oj) continue;
    const key = ri < oj ? `${ri}:${i}:${oj}:${j}` : `${oj}:${j}:${ri}:${i}`;
    if (seen.has(key)) continue; seen.add(key);
    const r = roads[ri], o = roads[oj], [ax, az] = r.curve[i], [bx, bz] = r.curve[i + 1], [cx, cz] = o.curve[j], [dx, dz] = o.curve[j + 1];
    const ux = bx - ax, uz = bz - az, vx = dx - cx, vz = dz - cz, den = ux * vz - uz * vx;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((cx - ax) * vz - (cz - az) * vx) / den, u = ((cx - ax) * uz - (cz - az) * ux) / den;
    if (t < 0 || t > 1 || u < 0 || u > 1) continue;
    const x = ax + ux * t, z = az + uz * t;
    if (out.some(([px, pz]) => Math.hypot(px - x, pz - z) < 1)) continue; // 끝점 교차로와 같은 자리
    out.push([x, z, Math.max(r.halfWidth, o.halfWidth) + pad]);
  }
  for (const r of roads) for (const first of [true, false]) {
    const { p } = endOf(r, first), name = first ? r.from : r.to;
    for (const [oi, i] of grid.get(cell(p[0], p[1])) || []) {
      const o = roads[oi];
      if (o === r || o.from === name || o.to === name) continue;
      const [ax, az] = o.curve[i], [bx, bz] = o.curve[i + 1], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
      const u = Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - az) * dz) / l2));
      if (Math.hypot(p[0] - ax - dx * u, p[1] - az - dz * u) < o.halfWidth + 0.1) { out.push([p[0], p[1], Math.max(o.halfWidth, r.halfWidth) + pad]); break; }
    }
  }
  return out;
}

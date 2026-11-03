// ============================================================
//  한강 다리 상판 구간·높이와 교각 줄 (순수 데이터 — three 없이, node --test 로 검사)
//  - 상판: 다리(bridgeInfo)마다 기울어진 틀(가운데·길이 방향 u·옆 방향 v) · 모든 줄이 함께 물 위인 구간 → 한 다리로 같은 곡률·단차
//  - 교각: 다리마다 줄 몇 개만 (수상택시가 줄 사이로 여유 있게 지나가게) · 모든 다리 같은 규칙
//      줄 수 = clamp(floor(상판 밑 강 폭 / PIER_PITCH) - 1, PIER_ROWS_MIN (짧은 다리는 1), PIER_ROWS_MAX), 강 폭을 고르게 나눈 자리
//      PIER_PITCH = 빈 폭 + 받침 지름 → 고르게 나누면 줄 사이 빈 폭이 늘 PIER_CLEAR 이상
//      줄 사이 빈 물 폭 >= PIER_CLEAR · 강가에서 첫 줄까지 >= PIER_BANK_GAP (tests/bridgePiers.test.js)
//  - 한 줄 = 상판 양끝 아래 굵은 둥근 기둥 2개 + 머리 보 · 물에 닿는 받침 반지름 PIER_R 가 배 충돌 범위
// ============================================================
import { NX, NZ, HX, HZ, T, WK } from './mapConst.js';

export const BRIDGE_H = 1.7, BRIDGE_RAMP = 3;
export const PIER_CLEAR = 8, PIER_BANK_GAP = 4; // 줄 사이 빈 물 폭 · 강가에서 첫 줄 (칸)
export const PIER_R = 0.6, PIER_COL_R = 0.5;     // 물에 닿는 받침 반지름(배 충돌) · 기둥 반지름
export const PIER_PITCH = PIER_CLEAR + 2 * PIER_R, PIER_ROWS_MIN = 2, PIER_ROWS_MAX = 4;
// 강 폭이 짧은 다리(빈 폭 3칸 몫이 안 되는 · 천호대교)는 줄 하나 → 강가에서 첫 줄까지·줄 사이 빈 폭 규칙을 그대로 지킴
export const pierRowsMin = (len) => (len < 3 * PIER_PITCH ? 1 : PIER_ROWS_MIN);

const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
// 상판 높이: 구간 [z0, z1] 양 끝 BRIDGE_RAMP(짧은 다리는 길이의 20%) 비탈
export const deckHeight = (z0, z1, z) => BRIDGE_H * smooth(0, Math.min(BRIDGE_RAMP, (z1 - z0) * 0.2), Math.min(z - z0, z1 - z));

// 상판: 한강 다리(map.bridgeInfo)마다 기울어진 틀 그대로 · decks [{ name, cx, cz, ux, uz, vx, vz, hw, s0, s1, sA, sB, x0..z1 }]
//  s = 다리 길이 방향(북 → 남) · a = 옆 방향 · 곡면 구간 s0..s1 (모든 줄이 물 위) 밖은 땅 높이의 진입로
//  높이 구간 h0..h1: 보통 s0..s1 · 한강공원에 닿는 끝은 공원 위 고가까지 (seoulMap.hanBridges) → 높이·그리기는 이 구간으로
//  cut: 진입로 끝 { lo(a), hi(a) } (approachCut — 강둑을 따라 비스듬히)
//  heightAt(k, x, z): 그 칸(한강 다리 칸)에서 걷는 높이 · deckOf: 칸 → 다리 번호 (없으면 -1)
export const alongOf = (d, x, z) => (x - d.cx) * d.ux + (z - d.cz) * d.uz;
export const acrossOf = (d, x, z) => (x - d.cx) * d.vx + (z - d.cz) * d.vz;
export const deckPoint = (d, s, a = 0) => [d.cx + d.ux * s + d.vx * a, d.cz + d.uz * s + d.vz * a];
export function bridgeDeckSpans(map) {
  const isB = (tx, tz) => tx >= 0 && tz >= 0 && tx < NX && tz < NZ && map.tile[tz * NX + tx] === T.BRIDGE && map.bkind[tz * NX + tx] === 1;
  const onDeck = new Uint8Array(NX * NZ), deckOf = new Int16Array(NX * NZ).fill(-1), decks = [];
  (map.bridgeInfo || []).forEach((b, n) => {
    const d = { name: b.name, cx: b.cx, cz: b.cz, ux: b.ux, uz: b.uz, vx: b.vx, vz: b.vz, hw: b.hw, s0: b.s0, s1: b.s1, h0: b.h0 ?? b.s0, h1: b.h1 ?? b.s1, sA: b.sA, sB: b.sB, lines: b.lines, x0: b.x0, x1: b.x1, z0: b.z0, z1: b.z1 };
    decks.push(d);
    const wet = [];
    for (const k of b.tiles) {
      if (map.tile[k] !== T.BRIDGE || map.bkind[k] !== 1) continue;
      deckOf[k] = n;
      const x = (k % NX) - HX, z = ((k / NX) | 0) - HZ, s = alongOf(d, x + 0.5, z + 0.5);
      if (s >= d.s0 && s <= d.s1) onDeck[k] = 1;
      for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
        const px = x + (i + 0.5) / 4, pz = z + (j + 0.5) / 4, a = acrossOf(d, px, pz);
        if (Math.abs(a) <= d.hw) wet.push([alongOf(d, px, pz), a]);
      }
    }
    d.cut = approachCut(d, wet); // 진입로 끝 (그리기 · city.js)
  });
  const heightAt = (k, x, z) => { const n = deckOf[k]; if (n < 0) return 0; const d = decks[n]; return deckHeight(d.h0, d.h1, alongOf(d, x, z)); };
  return { onDeck, decks, isB, deckOf, heightAt };
}

// 한강공원 고가 진입로 (땅 위 상판 · h0 < s0 · h1 > s1): 밑은 땅 · 위는 상판 (city.js 가 world.viaductY · levelY 로 씀 · 테스트도 같은 규칙)
//  levelY(x, z, y): 지금 높이 y 에 가까운 층 · 비탈 낮은 곳(VIADUCT_STEP 아래)은 늘 상판 → 땅에서 비탈로 올라타 그대로 상판을 따라감
export const VIADUCT_STEP = 0.6;
export function viaductLevels(decks, groundY) {
  const elevated = decks.filter((d) => d.h0 < d.s0 - 0.01 || d.h1 > d.s1 + 0.01);
  const viaductY = (x, z) => {
    for (const d of elevated) {
      if (Math.abs(acrossOf(d, x, z)) > d.hw) continue;
      const s = alongOf(d, x, z);
      if ((s >= d.h0 - 0.25 && s < d.s0) || (s > d.s1 && s <= d.h1 + 0.25)) return deckHeight(d.h0, d.h1, s);
    }
    return null;
  };
  const levelY = (x, z, y) => {
    const g = groundY(x, z), v = elevated.length ? viaductY(x, z) : null;
    if (v === null || v <= g) return g;
    return v <= VIADUCT_STEP || y > (g + v) / 2 ? v : g;
  };
  return { elevated, viaductY, levelY };
}

// 진입로 끝: 강둑을 따라 비스듬히 자름 (다리가 강둑에 비스듬하면 sA·sB 네모 끝의 한쪽 모서리가 땅 위로 몇 칸 튀어나옴)
//  줄마다 강둑 자리(lines 의 sN·sS)를 옆 방향 a 에 대한 직선 하나로 맞추고, 모든 줄의 강둑보다 APPROACH_OUT 칸 바깥으로 민 선
//  wet: 다리 칸(물 위) 안 점 [s, a] — 진입로 밑 물(바로 앞 지천 등)도 상판이 덮게 선을 그만큼 더 밀어냄
//  → { lo(a), hi(a) }: 옆 a 에서 그리는 상판의 북·남 끝 (sA..sB 안) · 그 너머 땅은 땅 위 차도가 이어짐
//    bankN(a)·bankS(a): 그 옆 자리 강둑 띠 [s 작은 쪽, 큰 쪽] (북쪽은 [땅, 강] · 남쪽은 [강, 땅])
export const APPROACH_OUT = 1.5;
export function approachCut(d, wet = []) {
  const L = d.lines || [];
  if (L.length < 2) return { lo: () => (d.h0 < d.s0 - 0.01 ? d.h0 - 0.25 : d.sA), hi: () => (d.h1 > d.s1 + 0.01 ? d.h1 + 0.25 : d.sB), bankN: () => [d.s0, d.s0], bankS: () => [d.s1, d.s1] };
  const ma = L.reduce((t, l) => t + l.a, 0) / L.length, va = L.reduce((t, l) => t + (l.a - ma) ** 2, 0);
  const slope = (key) => { const ms = L.reduce((t, l) => t + l[key], 0) / L.length; return L.reduce((t, l) => t + (l.a - ma) * (l[key] - ms), 0) / va; };
  const kN = slope('sN'), kS = slope('sS');
  const cN = Math.min(...L.map((l) => l.sN - kN * l.a - APPROACH_OUT), ...wet.map(([s, a]) => s - kN * a - 0.25));
  const cS = Math.max(...L.map((l) => l.sS - kS * l.a + APPROACH_OUT), ...wet.map(([s, a]) => s - kS * a + 0.25));
  // 강둑 띠: 맞춘 강둑 선의 가장 땅 쪽 ~ 가운데 (교대 옹벽 자리 · 가장 강 쪽까지 가면 강둑이 들쭉날쭉한 다리에서 옹벽이 물 위로 삐져나옴)
  const mean = (v) => v.reduce((t, x) => t + x, 0) / v.length;
  const offN = L.map((l) => l.sN - kN * l.a), offS = L.map((l) => l.sS - kS * l.a);
  return {
    // 고가 진입로(h0 < s0 · h1 > s1)는 비탈이 땅에 닿는 곳까지 곧게 (강둑 따라 비스듬히 자르지 않음)
    lo: (a) => Math.max(d.sA, d.h0 < d.s0 - 0.01 ? d.h0 - 0.25 : cN + kN * a), hi: (a) => Math.min(d.sB, d.h1 > d.s1 + 0.01 ? d.h1 + 0.25 : cS + kS * a),
    bankN: (a) => [Math.min(...offN) + kN * a, mean(offN) + kN * a], bankS: (a) => [mean(offS) + kS * a, Math.max(...offS) + kS * a],
  };
}

// 교각 줄: 다리마다 { ...상판, water: [w0, w1], rows: [s…] } · 상판 밑 강(한강 물·한강 다리 칸) 구간을 가운데 줄에서 잼 (s = 길이 방향)
export function bridgePierRows(map, decks = bridgeDeckSpans(map).decks) {
  return decks.map((d) => {
    let w0 = null, w1 = null;
    for (let s = d.s0; s <= d.s1; s += 0.25) {
      const [tx, tz] = map.t(...deckPoint(d, s));
      if (!map.inb(tx, tz)) continue;
      const k = map.i(tx, tz), t = map.tile[k];
      if ((t === T.WATER || t === T.BRIDGE) && map.wk[k] === WK.HAN && deckHeight(d.s0, d.s1, s) > 0.5) { if (w0 === null) w0 = s; w1 = s + 0.25; }
    }
    if (w0 === null) return { ...d, water: null, rows: [] };
    const len = w1 - w0, n = Math.max(pierRowsMin(len), Math.min(PIER_ROWS_MAX, Math.floor(len / PIER_PITCH) - 1));
    const rows = Array.from({ length: n }, (_, i) => w0 + ((i + 1) * len) / (n + 1));
    return { ...d, water: [w0, w1], rows };
  });
}

// 교각 기둥 자리 (배 충돌·그리기 공용): 줄마다 상판 양끝 안쪽에 하나씩 { x, z, r, s, a }
export const pierColumns = (row) => row.rows.flatMap((s) => [-row.hw + 0.6, row.hw - 0.6].map((a) => { const [x, z] = deckPoint(row, s, a); return { x, z, r: PIER_R, s, a }; }));

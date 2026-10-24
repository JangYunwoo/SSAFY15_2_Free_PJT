// ============================================================
//  한강 다리 상판 구간·높이와 교각 줄 (순수 데이터 — three 없이, node --test 로 검사)
//  - 상판: 다리(bridgeInfo)마다 기울어진 틀(가운데·길이 방향 u·옆 방향 v) · 모든 줄이 함께 물 위인 구간 → 한 다리로 같은 곡률·단차
//  - 교각: 다리마다 줄 몇 개만 (수상택시가 줄 사이로 여유 있게 지나가게) · 모든 다리 같은 규칙
//      줄 수 = clamp(floor(상판 밑 강 폭 / PIER_PITCH) - 1, PIER_ROWS_MIN, PIER_ROWS_MAX), 강 폭을 고르게 나눈 자리
//      PIER_PITCH = 빈 폭 + 받침 지름 → 고르게 나누면 줄 사이 빈 폭이 늘 PIER_CLEAR 이상
//      줄 사이 빈 물 폭 >= PIER_CLEAR · 강가에서 첫 줄까지 >= PIER_BANK_GAP (tests/bridgePiers.test.js)
//  - 한 줄 = 상판 양끝 아래 굵은 둥근 기둥 2개 + 머리 보 · 물에 닿는 받침 반지름 PIER_R 가 배 충돌 범위
// ============================================================
import { NX, NZ, HX, HZ, T, WK } from './mapConst.js';

export const BRIDGE_H = 1.7, BRIDGE_RAMP = 3;
export const PIER_CLEAR = 8, PIER_BANK_GAP = 4; // 줄 사이 빈 물 폭 · 강가에서 첫 줄 (칸)
export const PIER_R = 0.6, PIER_COL_R = 0.5;     // 물에 닿는 받침 반지름(배 충돌) · 기둥 반지름
export const PIER_PITCH = PIER_CLEAR + 2 * PIER_R, PIER_ROWS_MIN = 2, PIER_ROWS_MAX = 4;

const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
// 상판 높이: 구간 [z0, z1] 양 끝 BRIDGE_RAMP(짧은 다리는 길이의 20%) 비탈
export const deckHeight = (z0, z1, z) => BRIDGE_H * smooth(0, Math.min(BRIDGE_RAMP, (z1 - z0) * 0.2), Math.min(z - z0, z1 - z));

// 상판: 한강 다리(map.bridgeInfo)마다 기울어진 틀 그대로 · decks [{ name, cx, cz, ux, uz, vx, vz, hw, s0, s1, sA, sB, x0..z1 }]
//  s = 다리 길이 방향(북 → 남) · a = 옆 방향 · 곡면 구간 s0..s1 (모든 줄이 물 위) 밖은 땅 높이의 진입로
//  heightAt(k, x, z): 그 칸(한강 다리 칸)에서 걷는 높이 · deckOf: 칸 → 다리 번호 (없으면 -1)
export const alongOf = (d, x, z) => (x - d.cx) * d.ux + (z - d.cz) * d.uz;
export const acrossOf = (d, x, z) => (x - d.cx) * d.vx + (z - d.cz) * d.vz;
export const deckPoint = (d, s, a = 0) => [d.cx + d.ux * s + d.vx * a, d.cz + d.uz * s + d.vz * a];
export function bridgeDeckSpans(map) {
  const isB = (tx, tz) => tx >= 0 && tz >= 0 && tx < NX && tz < NZ && map.tile[tz * NX + tx] === T.BRIDGE && map.bkind[tz * NX + tx] === 1;
  const onDeck = new Uint8Array(NX * NZ), deckOf = new Int16Array(NX * NZ).fill(-1), decks = [];
  (map.bridgeInfo || []).forEach((b, n) => {
    const d = { name: b.name, cx: b.cx, cz: b.cz, ux: b.ux, uz: b.uz, vx: b.vx, vz: b.vz, hw: b.hw, s0: b.s0, s1: b.s1, sA: b.sA, sB: b.sB, x0: b.x0, x1: b.x1, z0: b.z0, z1: b.z1 };
    decks.push(d);
    for (const k of b.tiles) {
      if (map.tile[k] !== T.BRIDGE || map.bkind[k] !== 1) continue;
      deckOf[k] = n;
      const s = alongOf(d, (k % NX) + 0.5 - HX, ((k / NX) | 0) + 0.5 - HZ);
      if (s >= d.s0 && s <= d.s1) onDeck[k] = 1;
    }
  });
  const heightAt = (k, x, z) => { const n = deckOf[k]; if (n < 0) return 0; const d = decks[n]; return deckHeight(d.s0, d.s1, alongOf(d, x, z)); };
  return { onDeck, decks, isB, deckOf, heightAt };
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
    const len = w1 - w0, n = Math.max(PIER_ROWS_MIN, Math.min(PIER_ROWS_MAX, Math.floor(len / PIER_PITCH) - 1));
    const rows = Array.from({ length: n }, (_, i) => w0 + ((i + 1) * len) / (n + 1));
    return { ...d, water: [w0, w1], rows };
  });
}

// 교각 기둥 자리 (배 충돌·그리기 공용): 줄마다 상판 양끝 안쪽에 하나씩 { x, z, r, s, a }
export const pierColumns = (row) => row.rows.flatMap((s) => [-row.hw + 0.6, row.hw - 0.6].map((a) => { const [x, z] = deckPoint(row, s, a); return { x, z, r: PIER_R, s, a }; }));

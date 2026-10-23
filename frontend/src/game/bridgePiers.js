// ============================================================
//  한강 다리 상판 구간·높이와 교각 줄 (순수 데이터 — three 없이, node --test 로 검사)
//  - 상판: 다리(bridgeInfo)마다 세로줄별 다리 칸 구간을 겹치는 것끼리 묶어 모든 줄이 함께 겹치는 범위 → 한 다리로 같은 곡률·단차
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

// 상판 구간: span0/span1 (칸마다 그 칸이 속한 상판 구간 z, 월드 좌표) · onDeck (곡면 구간 칸) · decks [{ name, x0, x1, z0, z1 }]
//  더 길게 뻗은 줄의 끝 칸은 onDeck 아님 (땅 높이의 진입로)
export function bridgeDeckSpans(map) {
  const isB = (tx, tz) => tx >= 0 && tz >= 0 && tx < NX && tz < NZ && map.tile[tz * NX + tx] === T.BRIDGE && map.bkind[tz * NX + tx] === 1;
  const span0 = new Float32Array(NX * NZ), span1 = new Float32Array(NX * NZ), onDeck = new Uint8Array(NX * NZ), decks = [];
  const runsOf = (tx) => {
    const out = [];
    for (let tz = 0; tz < NZ; tz++) {
      if (!isB(tx, tz) || isB(tx, tz - 1)) continue;
      let e = tz; while (isB(tx, e + 1)) e++;
      out.push([tz, e + 1]);
    }
    return out;
  };
  const setRun = (tx, a, b, s0, s1) => { for (let j = a; j < b; j++) { span0[j * NX + tx] = s0 - HZ; span1[j * NX + tx] = s1 - HZ; } };
  const grouped = new Set();
  for (const b of map.bridgeInfo || []) {
    const txL = Math.floor(b.x0 + HX), wN = Math.round(b.x1 - b.x0), cols = [];
    for (let tx = txL; tx < txL + wN; tx++) if (tx >= 0 && tx < NX) { cols.push(tx); grouped.add(tx); }
    const runs = cols.flatMap((tx) => runsOf(tx).map(([a, e]) => ({ tx, a, e }))).sort((p, q) => p.a - q.a);
    let group = [], reach = -1;
    const flush = () => {
      const lo = Math.max(...group.map((r) => r.a)), hi = Math.min(...group.map((r) => r.e));
      for (const r of group) { setRun(r.tx, r.a, r.e, lo, hi); for (let j = Math.max(r.a, lo); j < Math.min(r.e, hi); j++) onDeck[j * NX + r.tx] = 1; }
      if (hi > lo) decks.push({ name: b.name, x0: txL - HX, x1: txL + wN - HX, z0: lo - HZ, z1: hi - HZ });
      group = [];
    };
    for (const r of runs) {
      if (group.length && r.a >= reach) flush();
      group.push(r); reach = group.length === 1 ? r.e : Math.max(reach, r.e);
    }
    if (group.length) flush();
  }
  for (let tx = 0; tx < NX; tx++) if (!grouped.has(tx)) for (const [a, e] of runsOf(tx)) setRun(tx, a, e, a, e);
  return { span0, span1, onDeck, decks, isB };
}

// 교각 줄: 다리마다 { name, x0, x1, water: [w0, w1], rows: [z…] } · 상판 밑 강(한강 물·한강 다리 칸) 구간을 가운데 줄에서 잼
export function bridgePierRows(map, decks = bridgeDeckSpans(map).decks) {
  return decks.map((d) => {
    const cx = (d.x0 + d.x1) / 2;
    let w0 = null, w1 = null;
    for (let z = d.z0; z <= d.z1; z += 0.25) {
      const [tx, tz] = map.t(cx, z);
      if (!map.inb(tx, tz)) continue;
      const k = map.i(tx, tz), t = map.tile[k];
      if ((t === T.WATER || t === T.BRIDGE) && map.wk[k] === WK.HAN && deckHeight(d.z0, d.z1, z) > 0.5) { if (w0 === null) w0 = z; w1 = z + 0.25; }
    }
    if (w0 === null) return { ...d, water: null, rows: [] };
    const len = w1 - w0, n = Math.max(PIER_ROWS_MIN, Math.min(PIER_ROWS_MAX, Math.floor(len / PIER_PITCH) - 1));
    const rows = Array.from({ length: n }, (_, i) => w0 + ((i + 1) * len) / (n + 1));
    return { ...d, water: [w0, w1], rows };
  });
}

// 교각 기둥 자리 (배 충돌·그리기 공용): 줄마다 상판 양끝 안쪽에 하나씩 { x, z, r }
export const pierColumns = (row) => row.rows.flatMap((z) => [row.x0 + 0.6, row.x1 - 0.6].map((x) => ({ x, z, r: PIER_R })));

// 물 위에 떠 있는 판(세빛섬)과 보행 다리를 배가 못 지나가게 덮는 둥근 범위 { x, z, r } (교각과 같은 판정 · boatSail.pierHit)
//  l: 랜드마크 (x, z, hw, hd) · walk: 보행 다리 { x, z0, z1, hw } (월드 좌표, z0 = 판 남쪽 끝 → z1 = 강둑 앞)
export function floatingBoatBlocks(l, walk) {
  const out = [], step = (l.hw * 2 - 1.2) / 4;
  for (let i = 0; i <= 4; i++) for (const z of [l.z - l.hd + 0.6, l.z + l.hd - 0.6]) out.push({ x: l.x - l.hw + 0.6 + step * i, z, r: 0.85 });
  for (let z = walk.z0 + 0.3; z <= walk.z1; z += 0.6) out.push({ x: walk.x, z, r: walk.hw });
  return out;
}

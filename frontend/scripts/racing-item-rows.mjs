// ============================================================
//  아케이드 아이템 상자 줄 표 (화면 없이): 맵 · 클래스마다 예상 랩 · 줄 수 · 줄 사이 예상 시간 · 한 줄 상자 수.
//  실행: node scripts/racing-item-rows.mjs [--maps id,id] [--check]
//   --check: 예상 랩을 AI 실측 랩(shared/racing-tracks/ailaps.json + 아래 카트 맵 실측)과 비교 (ITEM_ROWS.pace 맞출 때)
//  조절값은 src/racing/race/ArcadeItems.ts ITEM_ROWS 한 곳.
// ============================================================
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { boxesPerRow, ITEM_ROWS, lapProfile, rowDistances } from '../src/racing/race/ArcadeItems.ts';

const root = resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const TRACKS = join(root, '../shared/racing-tracks');
const maps = JSON.parse(readFileSync(join(TRACKS, 'maps.json'), 'utf8'));
const BODY = { silver: 'kart', gold: 'gt4', platinum: 'gt3', diamond: 'f1' };
const course = (id) => JSON.parse(readFileSync(join(TRACKS, `${id}.json`), 'utf8'));
// Track.ts 처럼 2.5m 간격으로 다시 찍은 중심선 (닫힌 곡선)
function centerline(id) {
  const pts = course(id).points;
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length];
    const len = Math.hypot(bx - ax, bz - az), steps = Math.max(1, Math.round(len / 2.5));
    for (let k = 0; k < steps; k++) out.push({ x: ax + ((bx - ax) * k) / steps, z: az + ((bz - az) * k) / steps });
  }
  return out;
}

if (args.includes('--check')) {
  const ai = JSON.parse(readFileSync(join(TRACKS, 'ailaps.json'), 'utf8')).tiers;
  // 카트 맵을 다른 클래스로 (headlessRace AI 3랩 중 2 · 3랩 평균, 2026-10-29)
  const kartMaps = { gt4: { 'seoul-isl-kart-yongsan': 27.0, 'seoul-isl-kart-nowon': 24.2 }, gt3: { 'seoul-isl-kart-yongsan': 25.2, 'seoul-isl-kart-gangnam': 25.2 }, f1: { 'seoul-isl-kart-yongsan': 21.8, 'seoul-isl-kart-gwangjin': 18.9 } };
  for (const [tier, body] of Object.entries(BODY)) {
    const refs = { ...Object.fromEntries(Object.entries(ai[tier] ?? {}).filter(([id]) => (maps.offer[tier] ?? []).includes(id)).map(([id, r]) => [id, r.lap])), ...(kartMaps[body] ?? {}) };
    for (const [id, lap] of Object.entries(refs)) {
      const est = lapProfile(centerline(id), ITEM_ROWS.pace[body]).lap;
      console.log(`${body.padEnd(5)} ${id.padEnd(28)} 예상 ${est.toFixed(1)}s · 실측 ${lap.toFixed(1)}s · ${(est / lap).toFixed(2)}`);
    }
  }
} else {
  const only = opt('maps', null)?.split(',');
  for (const [tier, body] of Object.entries(BODY)) {
    for (const id of [...(maps.offer[tier] ?? []), ...(maps.casual?.[tier] ?? [])]) {
      if (only && !only.includes(id)) continue;
      const pts = centerline(id), p = lapProfile(pts, ITEM_ROWS.pace[body]), rows = rowDistances(pts, ITEM_ROWS.pace[body]);
      const ts = rows.map((d) => p.time[pts.findIndex((_, i) => i === pts.length - 1 || p.s[i + 1] > d)]);
      const gaps = ts.map((t, i) => (i + 1 < ts.length ? ts[i + 1] : ts[0] + p.lap) - t);
      console.log(JSON.stringify({ body, map: id, km: +(p.total / 1000).toFixed(2), lap: +p.lap.toFixed(1), rows: rows.length, boxes: boxesPerRow(course(id).roadWidth / 2),
        before: Math.floor((p.total - 2) / 10), at: rows.map((d) => Math.round(d)), gaps: gaps.map((g) => +g.toFixed(1)) }));
    }
  }
}

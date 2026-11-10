// 서버용 물 지도 · 선착장 좌표 굽기 → shared/water-mask.json
//   node scripts/bake-water-mask.mjs          (파일 쓰기)
//   node scripts/bake-water-mask.mjs --check  (지금 지도와 다르면 실패)
// 서버(FishingWaterMask)는 지도 생성 코드를 못 돌리므로, 클라이언트 지도에서 칸마다 물 종류를 뽑아 둔다.
//   s = 바다(외해) · h = 한강 · r = 지천 · b = 다리 밑(배는 지나감, 낚시는 안 됨) · . = 땅/메운 물가
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SeoulMap, T, WK, NX, NZ, HX, HZ, inLandFill, GANGWON_PIER, NODEUL_PIER } from '../src/game/seoulMap.js';
import { FARM_PIER } from '../src/game/farmIsland.js';
import { islandPierLayout } from '../src/game/islandPier.js';
import { PIER_DEFS } from '../src/game/pierDefs.js';
import { findPierSpot, pierPoints, pierRouteTiles } from '../src/game/pierSites.js';

export const OUT = fileURLToPath(new URL('../../shared/water-mask.json', import.meta.url));
const r2 = (v) => Math.round(v * 100) / 100;
const pt = ([x, z]) => [r2(x), r2(z)];

export function bakeWaterMask(m = new SeoulMap()) {
  const rows = [];
  for (let tz = 0; tz < NZ; tz++) {
    let row = '', prev = null, n = 0;
    for (let tx = 0; tx < NX; tx++) {
      const k = m.i(tx, tz), t = m.tile[k];
      let c = '.';
      if ((t === T.WATER || t === T.BRIDGE) && !inLandFill(tx + 0.5 - HX, tz + 0.5 - HZ)) {
        if (t === T.BRIDGE) c = 'b';
        else c = m.wk[k] === WK.OUT ? 's' : m.wk[k] === WK.HAN ? 'h' : 'r';
      }
      if (c === prev) { n++; continue; }
      if (prev !== null) row += n + prev;
      prev = c; n = 1;
    }
    row += n + prev;
    rows.push(row);
  }
  const routeK = pierRouteTiles(m);
  const piers = [];
  for (const P of PIER_DEFS) {
    const spot = findPierSpot(m, P, routeK);
    if (!spot) continue;
    const p = pierPoints(spot);
    piers.push({ id: P.id, name: P.name, stand: pt(p.stand), boatAt: pt(p.boatAt), land: pt(p.land) });
  }
  for (const P of [GANGWON_PIER, FARM_PIER, NODEUL_PIER]) {
    const L = islandPierLayout(P);
    piers.push({ id: P.id, name: P.name, stand: pt(L.stand), boatAt: pt(L.boatAt), land: pt(L.land) });
  }
  return { version: 1, nx: NX, nz: NZ, hx: HX, hz: HZ, legend: 's=sea h=han r=stream b=bridge .=land', piers, rows };
}

export const serialize = (doc) => JSON.stringify(doc, null, 0) + '\n';

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const text = serialize(bakeWaterMask());
  if (process.argv.includes('--check')) {
    const now = readFileSync(OUT, 'utf8');
    if (now !== text) { console.error('shared/water-mask.json 이 지금 지도와 달라요. node scripts/bake-water-mask.mjs 로 다시 구워 주세요.'); process.exit(1); }
    console.log('water-mask ok');
  } else {
    writeFileSync(OUT, text);
    console.log(`wrote ${OUT} (${text.length} bytes)`);
  }
}

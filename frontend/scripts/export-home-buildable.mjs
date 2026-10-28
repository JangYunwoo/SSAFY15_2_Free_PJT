// ============================================================
//  배치형 단독주택: "지을 수 있는 칸" 지도를 서버용 JSON 으로 (서버 HomeBuildableMask 가 같은 칸 지도로 다시 확인)
//  실행: node scripts/export-home-buildable.mjs   → ../shared/home-buildable.json
//  지도(도로 · 랜드마크 · 매물 부지 · 주거 단지)가 바뀌면 다시 만들어야 함 — tests/homeSites.test.js 가 이 파일 = 지금 지도인지 검사
// ============================================================
import fs from 'node:fs';
import { SeoulMap } from '../src/game/seoulMap.js';
import { buildableMask, encodeMask } from '../src/game/homeSites.js';

const out = new URL('../../shared/home-buildable.json', import.meta.url);
const json = encodeMask(buildableMask(new SeoulMap()));
fs.writeFileSync(out, JSON.stringify(json) + '\n');
console.log('wrote', out.pathname, `${json.nx}x${json.nz}`, `${(fs.statSync(out).size / 1024).toFixed(0)}KB`);

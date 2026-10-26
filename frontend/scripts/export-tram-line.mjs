// ============================================================
//  2호선 트램 노선 값을 서버용 JSON 으로 (서버 IslandTram 이 열차를 움직이고, 화면은 받은 자리를 그림)
//  실행: node scripts/export-tram-line.mjs   → ../shared/tram-line.json
//  tests/tramSim.test.js 가 이 파일 = 지금 지도 · 규칙 숫자인지 검사
// ============================================================
import fs from 'node:fs';
import { SeoulMap } from '../src/game/seoulMap.js';
import { tramLine } from '../src/game/tramLine.js';

const out = new URL('../../shared/tram-line.json', import.meta.url);
fs.writeFileSync(out, JSON.stringify(tramLine(new SeoulMap()), null, 2) + '\n');
console.log('wrote', out.pathname);

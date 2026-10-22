// 차종 옆면 꾸미기 영역 · 마스크 해시를 shared 계약 파일로 쓴다 (로드맵 7단계)
//  node scripts/build-chassis-sides.mjs          → shared/vehicle-customization/templates/chassis-sides.v1.json
//  node scripts/build-chassis-sides.mjs --check  → 커밋된 파일이 지금 코드 결과와 같은지 (다르면 exit 1)
//  같이 만드는 fixtures/chassis-fit-cases.v1.json: 프런트 decalFit 결과 — 백엔드 ChassisFitTest 가 같은 답인지 본다
import { readFileSync, writeFileSync } from 'node:fs';
import { chassisSidesDocument } from '../src/vehicle/chassisSides.js';
import { chassisFitCases } from '../src/vehicle/decalFit.js';

const FILES = [
  [new URL('../../shared/vehicle-customization/templates/chassis-sides.v1.json', import.meta.url), await chassisSidesDocument()],
  [new URL('../../shared/vehicle-customization/fixtures/chassis-fit-cases.v1.json', import.meta.url), chassisFitCases()],
];
let bad = false;
for (const [url, value] of FILES) {
  const text = `${JSON.stringify(value, null, 2)}\n`, name = url.pathname.split('/').pop();
  if (process.argv.includes('--check')) {
    let have = '';
    try { have = readFileSync(url, 'utf8').replace(/\r\n/g, '\n'); } catch { /* 없음 */ }
    if (have !== text) { console.error(`${name} 이 코드 결과와 달라요. node scripts/build-chassis-sides.mjs 로 다시 만드세요`); bad = true; } else console.log(`${name} OK`);
  } else {
    writeFileSync(url, text);
    console.log(`wrote ${name}`);
  }
}
if (bad) process.exit(1);

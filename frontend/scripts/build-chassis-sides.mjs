// 차종 · 실제 차 모델 옆면 꾸미기 영역 · 마스크 해시를 shared 계약 파일로 쓴다 (로드맵 7단계)
//  node scripts/build-chassis-sides.mjs          → shared/vehicle-customization/templates/chassis-sides.v1.json · v2.json
//  node scripts/build-chassis-sides.mjs --check  → 커밋된 파일이 지금 코드 결과와 같은지 (다르면 exit 1)
//  v1 = 차종 박스 영역 (예전 절차형 차체) · v2 = v1 + 실제 차 모델 영역 (public/models/vehicles/*.glb 를 브라우저와 같은 GLTFLoader 로 읽음)
//  같이 만드는 fixtures/chassis-fit-cases.v1.json · v2.json: 프런트 decalFit 결과 — 백엔드 ChassisFitTest · worker 가 같은 답인지 본다
import { readFileSync, writeFileSync } from 'node:fs';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { chassisSidesDocument, chassisSidesDocumentV2 } from '../src/vehicle/chassisSides.js';
import { chassisFitCases, chassisFitCasesV2 } from '../src/vehicle/decalFit.js';
import { REAL_CAR_MODELS, registerRealCar } from '../src/game/realCars.js';

const shared = (path) => new URL(`../../shared/vehicle-customization/${path}`, import.meta.url);
const parse = (file) => {
  const buf = readFileSync(new URL(`../public/${file}`, import.meta.url));
  return new Promise((resolve, reject) => new GLTFLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '', (g) => resolve(g.scene), reject));
};
const pretty = (value) => `${JSON.stringify(value, null, 2)}\n`;
// v2: 숫자 배열(runs 행 · 색 · 좌표)은 한 줄로 (행마다 숫자 한 줄씩이면 수 MB)
const compact = (value) => pretty(value).replace(/\[\s*(-?[\d.]+(?:,\s*-?[\d.]+)*)\s*\]/g, (_, nums) => `[${nums.replace(/\s+/g, '')}]`);

// v1 은 모델을 받기 전에 (박스 영역만)
const FILES = [
  [shared('templates/chassis-sides.v1.json'), pretty(await chassisSidesDocument())],
  [shared('fixtures/chassis-fit-cases.v1.json'), pretty(chassisFitCases())],
];
for (const [key, { file }] of Object.entries(REAL_CAR_MODELS)) registerRealCar(key, await parse(file));
FILES.push([shared('templates/chassis-sides.v2.json'), compact(await chassisSidesDocumentV2())], [shared('fixtures/chassis-fit-cases.v2.json'), compact(chassisFitCasesV2())]);

let bad = false;
for (const [url, text] of FILES) {
  const name = url.pathname.split('/').pop();
  if (process.argv.includes('--check')) {
    let have = '';
    try { have = readFileSync(url, 'utf8').replace(/\r\n/g, '\n'); } catch { /* 없음 */ }
    if (have !== text) { console.error(`${name} 이 코드 결과와 달라요. node scripts/build-chassis-sides.mjs 로 다시 만드세요`); bad = true; } else console.log(`${name} OK`);
  } else {
    writeFileSync(url, text);
    console.log(`wrote ${name} (${Math.round(text.length / 1024)} KB)`);
  }
}
if (bad) process.exit(1);

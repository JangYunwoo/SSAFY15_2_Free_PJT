// ============================================================
//  차량 꾸미기 합성 golden 해시 기록 (npm run golden:record)
//  - shared/.../fixtures/composite-cases.v1.json 의 probe(Python 독립 구현 값)를 전부 통과해야만 기록한다
//  - 기록 대상은 frontend/tests/fixtures/vehicle-golden-hashes.json (shared/ 계약 파일은 건드리지 않음)
//  - 해시가 바뀌면 합성 결과가 바뀐 것: 의도한 변경일 때만 다시 기록한다
// ============================================================
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { loadTemplate } from '../src/vehicle/template.js';
import { composite, rawRgbaSha256 } from '../src/vehicle/compositor.js';

const SHARED = new URL('../../shared/vehicle-customization/', import.meta.url);
const OUT = new URL('../tests/fixtures/vehicle-golden-hashes.json', import.meta.url);
const loadBytes = async (url) => new Uint8Array(await readFile(fileURLToPath(url)));

const template = await loadTemplate({ loadBytes });
const fixture = JSON.parse(await readFile(new URL('fixtures/composite-cases.v1.json', SHARED), 'utf8'));
const cases = {};
let failed = 0;
for (const c of fixture.cases) {
  const hashes = {};
  for (const side of template.manifest.supportedSides) {
    const rgba = composite(template, c.customization, side);
    for (const p of c.probes.filter((x) => x.side === side)) {
      const o = (p.py * template.size.width + p.px) * 4, got = [...rgba.subarray(o, o + 4)];
      if (got.join() !== p.rgba.join()) { failed++; console.error(`${c.name} ${side} (${p.px},${p.py}) ${got} ≠ ${p.rgba}`); }
    }
    hashes[side] = await rawRgbaSha256(rgba);
  }
  cases[c.name] = hashes;
}
if (failed) {
  console.error(`probe ${failed}개가 틀려서 기록하지 않았어요`);
  process.exit(1);
}
const doc = {
  kind: 'VehicleCompositeGoldenHashes',
  description: 'frontend compositor 가 composite-cases.v1.json probe 를 모두 통과한 뒤 기록한 1024x512 raw RGBA SHA-256. npm run golden:record 로만 바꾼다',
  template: { code: template.manifest.templateCode, version: template.manifest.templateVersion },
  cases,
};
await writeFile(OUT, `${JSON.stringify(doc, null, 2)}\n`);
console.log(`기록했어요: ${Object.keys(cases).length}개 케이스 → ${fileURLToPath(OUT)}`);

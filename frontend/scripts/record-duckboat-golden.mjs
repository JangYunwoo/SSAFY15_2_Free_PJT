// ============================================================
//  오리배 레이스 골든 기록: 같은 seed·같은 입력이면 화면(duckboatRace.js)과 서버(DuckboatMatch.java)가 같은 결과인지
//  실행: node scripts/record-duckboat-golden.mjs  → backend/src/test/resources/duckboat-race-golden.json
//  규칙(shared/duckboat-race.json)이나 duckboatRace.js 를 바꾸면 다시 기록하고, 서버 쪽도 같이 고쳐서 두 테스트를 다 통과시킴
// ============================================================
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { goldenScenarios, runScenario } from '../tests/duckboatGolden.js';

const out = fileURLToPath(new URL('../../backend/src/test/resources/duckboat-race-golden.json', import.meta.url));
const data = { version: 1, scenarios: goldenScenarios().map((sc) => ({ ...sc, expect: runScenario(sc) })) };
writeFileSync(out, JSON.stringify(data, null, 1) + '\n');
console.log(`wrote ${out} (${data.scenarios.length} scenarios)`);

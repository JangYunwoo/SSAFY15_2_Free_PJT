import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SIX_NPCS, SIX_CODES } from '../src/game/sixNpcs.js';
import { nearLandmark } from '../src/game/seoulMap.js';

// 4번 작업 3단계: 6인방 화면 정의는 서버 데이터(people · world.json spots · voices.json)와 짝이 맞아야 한다
const backend = (path) => JSON.parse(readFileSync(new URL(`../../backend/src/main/resources/npc/${path}`, import.meta.url), 'utf8'));

test('6인방: 서버 주민 파일과 code · 이름이 같고, 집 지점은 world.json spots 와 같은 자리', () => {
  assert.deepEqual(SIX_CODES, ['seohyun', 'yujin', 'dohyun', 'woojoo', 'seoa', 'jinuk', 'gunner', 'actor']); // + 설계 ai-npc-world S4 자유 주민 둘
  const world = backend('world.json');
  for (const def of SIX_NPCS) {
    const person = backend(`people/${def.code}.json`);
    assert.equal(def.name, person.name, def.code);
    assert.equal(def.home, person.home, `${def.code} 집`);
    assert.deepEqual(world.spots[def.home]?.near, def.near, `${def.code} 집 지점`);
    const [x, z] = nearLandmark(...def.near);
    assert.ok(Number.isFinite(x) && Number.isFinite(z), `${def.code} 랜드마크`);
  }
});

test('6인방: 대화 문구 · 줄 서기 문구 · 생김새가 다 있고 이름표 색이 서로 다름', () => {
  for (const def of SIX_NPCS) {
    for (const k of ['guest', 'busy', 'resting', 'missed', 'stuck']) assert.ok(def[k], `${def.code} ${k}`);
    assert.ok(def.lines.length && def.fallback.length, def.code);
    assert.match(def.queue(2), /2번째/);
    assert.ok(def.look && def.look.type === 'human', def.code);
  }
  assert.equal(new Set(SIX_NPCS.map((d) => d.tag)).size, SIX_NPCS.length);
});

test('6인방: 브라우저 높낮이는 voices.json (남자는 남자 목소리가 없을 때 값)', () => {
  const voices = backend('voices.json').voices;
  for (const def of SIX_NPCS) {
    const b = voices[def.code].browser;
    assert.equal(def.pitch, b.pitchIfNoMatch ?? b.pitch, def.code);
  }
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HELLO_SKIP, SKIP_WHEN_IDLE } from '../core/island-skip.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

test('hello 의 skip 은 낚시 단계 중계 · 먼 주민 대강 자리 · (기다리거나 탈 때만) 열차 자리', () => {
  assert.deepEqual([...HELLO_SKIP], ['fishing', 'roster', 'tram']);
  assert.deepEqual(Object.keys(SKIP_WHEN_IDLE), ['tram']);
  assert.ok(Object.isFrozen(HELLO_SKIP));
});

test('실행기 hello 는 skip 을 함께 보낸다', () => {
  const runner = readFileSync(join(ROOT, 'runner.mjs'), 'utf8');
  const hello = runner.split(/\r?\n/).find((line) => line.includes("t: 'hello'"));
  assert.ok(hello, 'hello 줄이 있어야 한다');
  assert.match(hello, /skip: HELLO_SKIP/);
  assert.match(hello, /v: ISLAND_WIRE_VERSION/);
  assert.match(runner, /import \{ HELLO_SKIP \} from '\.\/core\/island-skip\.mjs'/);
});

test('실행기 코드는 skip 한 섬 메시지를 읽지 않는다 (열차 자리는 tram.mjs 만) — 읽기 시작하면 skip 에서 빼야 한다', () => {
  const files = [...readdirSync(ROOT).filter((f) => f.endsWith('.mjs')).map((f) => join(ROOT, f)),
    ...readdirSync(join(ROOT, 'core')).filter((f) => f.endsWith('.mjs')).map((f) => join(ROOT, 'core', f))];
  // 섬 메시지 m.t / msg.t 비교만 본다 (할 일 종류 switch 의 case 'fishing' 은 다른 것)
  for (const type of HELLO_SKIP) {
    const pattern = new RegExp(String.raw`\b(m|msg|message)\.t\s*===?\s*['"]` + type + `['"]`);
    assert.ok(pattern.test(`if (m.t === '${type}') {}`), 'pattern self-check');
    const readers = files.filter((f) => pattern.test(readFileSync(f, 'utf8'))).map((f) => f.slice(ROOT.length + 1).split('\\').join('/'));
    // 조건부(SKIP_WHEN_IDLE): 서버가 그때는 계속 보내므로, 그때만 쓰는 모듈 하나만 읽어야 한다
    assert.deepEqual(readers, SKIP_WHEN_IDLE[type] ? [`${type}.mjs`] : [], type);
  }
});

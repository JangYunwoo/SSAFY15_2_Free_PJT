import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HELLO_SKIP } from '../core/island-skip.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

test('hello 에서 받지 않겠다고 알리는 사건은 낚시 단계 중계 하나뿐이다', () => {
  assert.deepEqual([...HELLO_SKIP], ['fishing']);
  assert.ok(Object.isFrozen(HELLO_SKIP));
});

test('실행기 hello 는 skip 을 함께 보낸다', () => {
  const runner = readFileSync(join(ROOT, 'runner.mjs'), 'utf8');
  const hello = runner.split(/\r?\n/).find((line) => line.includes("t: 'hello'"));
  assert.ok(hello, 'hello 줄이 있어야 한다');
  assert.match(hello, /skip: HELLO_SKIP/);
  assert.match(runner, /import \{ HELLO_SKIP \} from '\.\/core\/island-skip\.mjs'/);
});

test('실행기 코드는 받은 섬 메시지 중 낚시 단계 중계(t:fishing)를 읽지 않는다 — 읽기 시작하면 skip 에서 빼야 한다', () => {
  const files = [...readdirSync(ROOT).filter((f) => f.endsWith('.mjs')).map((f) => join(ROOT, f)),
    ...readdirSync(join(ROOT, 'core')).filter((f) => f.endsWith('.mjs')).map((f) => join(ROOT, 'core', f))];
  // 섬 메시지 m.t / msg.t 비교만 본다 (할 일 종류 switch 의 case 'fishing' 은 다른 것)
  const readers = files.filter((f) => /\b(m|msg|message)\.t\s*===?\s*['"]fishing['"]/.test(readFileSync(f, 'utf8')));
  assert.deepEqual(readers, []);
});

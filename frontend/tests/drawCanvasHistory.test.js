import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../src/components/DrawCanvas.jsx', import.meta.url), 'utf8');

test('그림판은 획 단위 뒤로 가기와 앞으로 가기 버튼을 제공한다', () => {
  assert.match(source, /past\.current\.push\(strokes\.current\)/);
  assert.match(source, /future\.current\.push\(strokes\.current\)/);
  assert.match(source, />↶ 뒤로 가기<\/button>/);
  assert.match(source, />↷ 앞으로 가기<\/button>/);
});

test('그림판은 표준 실행 취소와 다시 실행 단축키를 제공한다', () => {
  assert.match(source, /e\.ctrlKey \|\| e\.metaKey/);
  assert.match(source, /key === 'z' && !e\.shiftKey/);
  assert.match(source, /key === 'y' \|\| \(key === 'z' && e\.shiftKey\)/);
  assert.match(source, /title="Ctrl\+Z"/);
  assert.match(source, /title="Ctrl\+Y · Ctrl\+Shift\+Z"/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// 4번 추가할일: 대화창의 "나 …" (내가 방금 한 말)은 게임 화면 위에서도 읽히게 진하고 불투명하게, 모바일에서도
const css = readFileSync(new URL('../src/styles/style.css', import.meta.url), 'utf8');
const dialog = readFileSync(new URL('../src/components/Dialog.jsx', import.meta.url), 'utf8');

function rule(selector, source = css) {
  const at = source.indexOf(`${selector} {`);
  assert.ok(at >= 0, `${selector} 규칙이 있어야 한다`);
  return source.slice(at, source.indexOf('}', at));
}

test('내가 한 말 줄: 배경이 있는 말풍선 · 굵은 글씨 · 흐리게 하지 않음', () => {
  const r = rule('#dialogTalk .heard');
  assert.match(r, /background:\s*var\(--panel\)/);
  assert.match(r, /font-weight:\s*700/);
  assert.match(r, /opacity:\s*1\b/);
  assert.doesNotMatch(r, /opacity:\s*\.\d/);
  assert.match(r, /color:\s*#2d251d/);
});

test('"나" 표시는 색 배지 · 모바일 폭에서도 줄이 화면 밖으로 안 나감', () => {
  assert.match(rule('#dialogTalk .heard b'), /background:/);
  const mobile = css.slice(css.indexOf('@media (max-width: 760px) { #dialogTalk .heard'));
  assert.ok(mobile.startsWith('@media (max-width: 760px) { #dialogTalk .heard'), '모바일 규칙');
  assert.match(mobile.slice(0, 200), /max-width:\s*calc\(100% - 8px\)/);
});

test('대화창은 내가 한 말을 "나" 와 함께 보여 준다', () => {
  assert.match(dialog, /className="heard"><b>\{t\('dialogMe'\)\}<\/b>\{dialog\.heard\}/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { prefs } from '../src/game/prefs.js';
import { CHAT_FONT_SIZE, CHAT_FONT_SIZES, chatFontSize, chatFontScale, setChatFontSize, applyChatFontSize } from '../src/game/chatFontSize.js';

test('채팅 글씨 크기: 기본은 보통, 고르면 prefs 에 저장되고 배율이 커진다', () => {
  prefs.replace({});
  assert.equal(chatFontSize(), 'normal');
  assert.equal(chatFontScale(), 1);
  assert.equal(setChatFontSize('large'), 'large');
  assert.equal(prefs.get(CHAT_FONT_SIZE), 'large');
  assert.equal(chatFontScale(), 1.25);
  assert.equal(setChatFontSize('xlarge'), 'xlarge');
  assert.equal(chatFontScale(), 1.5);
  assert.equal(setChatFontSize('normal'), 'normal');
  assert.equal(prefs.get(CHAT_FONT_SIZE), undefined);
});

test('채팅 글씨 크기: 모르는 값은 무시하고 보통으로 본다', () => {
  prefs.replace({ [CHAT_FONT_SIZE]: 'huge' });
  assert.equal(chatFontSize(), 'normal');
  assert.equal(setChatFontSize('giant'), 'normal');
  prefs.replace({});
});

test('채팅 글씨 크기: CSS 변수 --chat-font-scale 로 화면에 반영', () => {
  const set = {};
  const root = { style: { setProperty: (k, v) => { set[k] = v; } } };
  prefs.replace({ [CHAT_FONT_SIZE]: 'xlarge' });
  applyChatFontSize(root);
  assert.equal(set['--chat-font-scale'], '1.5');
  prefs.replace({});
  applyChatFontSize(root);
  assert.equal(set['--chat-font-scale'], '1');
  assert.deepEqual(CHAT_FONT_SIZES.map((s) => s.id), ['normal', 'large', 'xlarge']);
});

test('채팅창 CSS 는 글씨 배율을 쓰고 화면 폭을 넘지 않는다', () => {
  const css = readFileSync(new URL('../src/styles/style.css', import.meta.url), 'utf8');
  assert.match(css, /#chatBox \.chat-log li \{ font-size: calc\(15px \* var\(--cs\)\)/);
  assert.match(css, /#chatBox \.chat-input input \{ font-size: calc\(16px \* var\(--cs\)\)/);
  assert.match(css, /#chatBox \{ --cs: var\(--chat-font-scale, 1\); width: min\(calc\(380px \* var\(--cs\)\), calc\(100vw - 40px\)\); \}/);
});

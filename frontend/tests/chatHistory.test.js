import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { IslandNet, CHAT_KEEP } from '../src/game/net.js';
import { ui } from '../src/game/ui.js';
import { nearBottom, CHAT_STICK_PX } from '../src/game/chatScroll.js';
import ko from '../src/i18n/locales/ko.js';

const island = readFileSync(new URL('../../backend/src/main/java/com/ssafy/seoulisland/island/Island.java', import.meta.url), 'utf8');
const chatBox = readFileSync(new URL('../src/components/ChatBox.jsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/styles/style.css', import.meta.url), 'utf8');

const net = () => {
  const n = new IslandNet({ hello: () => ({}), pose: () => null, on: {} });
  n.me = 'mMe';
  return n;
};
const msg = (i) => ({ t: 'chat', id: 'mA', name: 'A', text: `줄 ${i}`, at: 1000 + i });

test('열린 채팅 기록은 서버 최근 공개 채팅과 같은 30줄', () => {
  assert.equal(CHAT_KEEP, 30);
  assert.equal(Number(island.match(/CHAT_KEEP = (\d+);/)[1]), CHAT_KEEP);
});

test('31번째 말이 오면 가장 오래된 줄이 빠지고 순서는 오래된 → 최신', () => {
  const n = net();
  for (let i = 1; i <= 31; i += 1) n.receive(msg(i));
  const texts = ui.get().chat.map((c) => c.text);
  assert.equal(texts.length, 30);
  assert.equal(texts[0], '줄 2');
  assert.equal(texts.at(-1), '줄 31');
  assert.equal(new Set(ui.get().chat.map((c) => c.key)).size, 30, 'React key 겹침 없음');
});

test('재접속 welcome 은 서버 기록으로 바꾸고 old 로 표시 (닫힌 HUD 에 다시 뜨지 않음)', () => {
  const n = net();
  n.receive(msg(1));
  n.receive({ t: 'welcome', you: 'mMe', now: Date.now(), players: [], chat: Array.from({ length: 30 }, (_, i) => ({ id: 'mB', name: 'B', text: `기록 ${i}`, at: 5000 + i })) });
  const chat = ui.get().chat;
  assert.equal(chat.length, 30);
  assert.ok(chat.every((c) => c.old));
  assert.equal(chat[0].text, '기록 0');
  n.stopClock();
});

test('welcome 기록이 30줄보다 많아도 최신 30줄만 복원하고 다음 새 말도 같은 한도를 지킨다', () => {
  const n = net();
  n.receive({ t: 'welcome', you: 'mMe', now: Date.now(), players: [], chat: Array.from({ length: 45 }, (_, i) => ({ id: 'mB', name: 'B', text: `기록 ${i}`, at: 5000 + i })) });
  n.stopClock();
  assert.equal(ui.get().chat.length, 30);
  assert.equal(ui.get().chat[0].text, '기록 15');
  assert.equal(ui.get().chat.at(-1).text, '기록 44');
  assert.ok(ui.get().chat.every((line) => line.old));
  n.receive({ ...msg(46), at: 9046 }); // 서버 시각 순으로 정렬하므로 기록보다 늦은 시각
  assert.equal(ui.get().chat.length, 30);
  assert.equal(ui.get().chat[0].text, '기록 16');
  assert.equal(ui.get().chat.at(-1).text, '줄 46');
  assert.equal(ui.get().chat.at(-1).old, false);
});

test('아래 근처일 때만 새 말을 따라간다', () => {
  assert.equal(nearBottom({ scrollHeight: 1000, scrollTop: 800, clientHeight: 200 }), true);
  assert.equal(nearBottom({ scrollHeight: 1000, scrollTop: 800 - CHAT_STICK_PX + 1, clientHeight: 200 }), true);
  assert.equal(nearBottom({ scrollHeight: 1000, scrollTop: 800 - CHAT_STICK_PX, clientHeight: 200 }), false);
  assert.equal(nearBottom({ scrollHeight: 1000, scrollTop: 100, clientHeight: 200 }), false);
});

test('ChatBox: 열 때 맨 아래 · 읽는 중이면 강제 스크롤 안 함 · 닫힌 HUD 8줄 1분', () => {
  assert.match(chatBox, /useLayoutEffect\(\(\) => \{ stick\.current = true; \}, \[open\]\);/);
  assert.match(chatBox, /if \(el && \(stick\.current \|\| !open\)\) el\.scrollTop = el\.scrollHeight;/);
  assert.match(chatBox, /onScroll=\{\(e\) => \{ if \(open\) stick\.current = nearBottom\(e\.currentTarget\); \}\}/);
  assert.match(chatBox, /const FADE_MS = 60000;/);
  assert.match(chatBox, /const SHOWN_LINES = 8;/);
  assert.match(chatBox, /chat\.filter\(\(c\) => !c\.old && now - c\.got < FADE_MS\)\.slice\(-SHOWN_LINES\)/);
});

test('ChatBox: 숨기면 메시지 대신 다시 켜기 버튼만 표시한다', () => {
  assert.match(chatBox, /const hidden = useUi\(\(s\) => s\.chatHidden\);/);
  assert.match(chatBox, /if \(hidden\) return <div id="chatBox" className="hidden">/);
  assert.match(chatBox, /engine\.hideChat\(\)/);
  assert.match(chatBox, />\{t\('chatShow'\)\} <small>Enter<\/small><\/button>/);
  assert.equal(ko.chatShow, '채팅 켜기');
});

test('섬 채팅 기록 CSS 와 폰 채팅 CSS 가 서로 덮어쓰지 않는다', () => {
  assert.doesNotMatch(css, /^\.chat-log\s*\{/m, '맨 .chat-log 규칙 없음');
  assert.match(css, /#chatBox \.chat-log \{[^}]*max-height: 50vh;[^}]*overflow-y: auto;/);
  assert.match(css, /\.chat > \.chat-log \{ flex: 1; min-height: 0;/);
});

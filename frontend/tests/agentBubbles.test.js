import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// 2026-11-20: 시연 3인을 뺀 AI 주민의 말은 채팅 기록에만 남고 머리 위 말풍선은 띄우지 않는다 (서버가 nb:true 로 표시)
test('chat lines marked nb skip the head bubble but still reach the chat log', () => {
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  const net = readFileSync(new URL('../src/game/net.js', import.meta.url), 'utf8');
  assert.match(net, /this\.chat = mergeChat\(this\.chat, \[this\.chatLine\(m, false\)\], CHAT_KEEP\);/, '기록에는 그대로');
  assert.match(net, /this\.on\.chat\?\.\(m\.id, m\.text, m\);/);
  assert.match(engine, /chat: \(id, text, m\) => \{ if \(m\?\.nb\) return; others\.chat\(id, text\);/);
});

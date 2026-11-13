import test from 'node:test';
import assert from 'node:assert/strict';
import { chatPreview } from '../src/game/chatPreview.js';

const line = (got, text = String(got)) => ({ got, text });

test('마지막 수신 후 5초 유지, 0.4초 페이드 후 메시지만 숨기고 기록은 보존', () => {
  const chat = [line(1000), line(3000)];
  assert.equal(chatPreview(chat, 7999).fading, false);
  assert.equal(chatPreview(chat, 8000).fading, true);
  assert.equal(chatPreview(chat, 8399).lines.length, 2);
  assert.deepEqual(chatPreview(chat, 8400), { lines: [], fading: false, nextAt: null });
  assert.equal(chat.length, 2);
});

test('페이드 도중 새 메시지가 도착하면 즉시 다시 보이고 5초를 다시 센다', () => {
  const chat = [line(1000)];
  assert.equal(chatPreview(chat, 6100).fading, true);
  chat.push(line(6200));
  const preview = chatPreview(chat, 6200);
  assert.equal(preview.fading, false);
  assert.equal(preview.nextAt, 11200);
  assert.deepEqual(preview.lines, [chat[1]], '사라진 이전 대화는 되살리지 않는다');
});

test('기록 복원은 미리보기를 켜지 않고 최신 8개만 보여준다', () => {
  assert.equal(chatPreview([{ ...line(1000), old: true }], 1001).lines.length, 0);
  assert.equal(chatPreview([], 0).nextAt, null);
  assert.equal(chatPreview([{ text: '시간 없음' }], 0).nextAt, null);
  const chat = Array.from({ length: 10 }, (_, i) => line(1000 + i));
  assert.deepEqual(chatPreview(chat, 1010).lines, chat.slice(-8));
});

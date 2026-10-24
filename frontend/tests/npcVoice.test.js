import test from 'node:test';
import assert from 'node:assert/strict';
import { npcApi } from '../src/api/npcApi.js';
import { NpcSpeaker, sentences, sentenceEnds } from '../src/game/npcVoice.js';

// 재생은 바로 끝나는 가짜 Audio, 브라우저 목소리는 읽은 글만 모아 둠
const log = [];
globalThis.Audio = class { constructor(url) { this.url = url; } play() { log.push(`play ${this.url}`); setTimeout(() => this.onended?.(), 1); return Promise.resolve(); } pause() {} };
globalThis.URL.createObjectURL = (b) => b.name;
globalThis.URL.revokeObjectURL = () => {};
globalThis.speechSynthesis = { getVoices: () => [], speak: (u) => log.push(`browser ${u.text}`), cancel: () => {} };
globalThis.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
const notFound = () => Object.assign(new Error('없음'), { code: 'SPEECH_PART_NOT_FOUND' });

test('plays sentence by sentence and asks for the next one while the current one plays', async () => {
  log.length = 0;
  const asked = [];
  npcApi.speech = async (code, id, part) => { asked.push(part); if (part > 1) throw notFound(); return { name: `${id}#${part}` }; };
  await new NpcSpeaker().say('rangi', 's1', '어? 처음 보네. 어디서 왔어?', 0.7);
  assert.deepEqual(log, ['play s1#0', 'play s1#1']);
  assert.deepEqual(asked, [0, 1, 2]);
});

test('no server voice (503) → browser Korean voice reads the whole line', async () => {
  log.length = 0;
  npcApi.speech = async () => { throw Object.assign(new Error('꺼짐'), { code: 'NPC_VOICE_UNAVAILABLE' }); };
  await new NpcSpeaker().say('rangi', 's2', '안녕.', 0.7);
  assert.deepEqual(log, ['browser 안녕.']);
});

test('a new line stops the old one (only the newest line is spoken)', async () => {
  log.length = 0;
  npcApi.speech = (code, id, part) => new Promise((resolve, reject) => setTimeout(() => (part > 0 ? reject(notFound()) : resolve({ name: `${id}#${part}` })), 5));
  const speaker = new NpcSpeaker();
  const first = speaker.say('rangi', 'old', '예전 대사.', 1);
  await speaker.say('rangi', 'new', '새 대사.', 1);
  await first;
  assert.deepEqual(log, ['play new#0']);
});

test('a sentence fails mid-way → the rest is read by the browser voice instead of stopping silently', async () => {
  log.length = 0;
  npcApi.speech = async (code, id, part) => {
    if (part === 0) return { name: `${id}#0` };
    throw Object.assign(new Error('시간 초과'), { code: 'TIMEOUT' });
  };
  await new NpcSpeaker().say('rangi', 's3', '오늘은 볕이 좋아. 돌계단이 따뜻하거든. 너도 앉아 볼래?', 0.9);
  assert.deepEqual(log, ['play s3#0', 'browser 돌계단이 따뜻하거든. 너도 앉아 볼래?']);
});

test('sentences splits like the server (short pieces join the next one)', () => {
  assert.deepEqual(sentences('오늘은 볕이 좋아. 돌계단이 따뜻하거든.'), ['오늘은 볕이 좋아.', '돌계단이 따뜻하거든.']);
  assert.deepEqual(sentences('어? 처음 보네. 어디서 왔어?'), ['어? 처음 보네. 어디서 왔어?']);
  assert.deepEqual(sentences('오늘은 볕이 좋아. 응.'), ['오늘은 볕이 좋아. 응.']);
  assert.deepEqual(sentences(''), []);
});

test('reveal: each sentence text is revealed when its voice starts, over that voice length (unknown length → estimate)', async () => {
  log.length = 0;
  const text = '오늘은 볕이 좋아. 돌계단이 따뜻하거든.';
  npcApi.speech = async (code, id, part) => { if (part > 1) throw notFound(); return { name: `${id}#${part}` }; };
  const shown = [];
  await new NpcSpeaker().say('rangi', 's4', text, 1, { reveal: (to, seconds) => shown.push([to, Math.round(seconds * 10) / 10]) });
  assert.deepEqual(sentenceEnds(text), [10, text.length]);
  assert.deepEqual(shown, [[10, 1.4], [text.length, 1.7]]);
});

test('reveal: no server voice → whole line revealed at once with the browser voice', async () => {
  log.length = 0;
  npcApi.speech = async () => { throw Object.assign(new Error('꺼짐'), { code: 'NPC_VOICE_UNAVAILABLE' }); };
  const shown = [];
  await new NpcSpeaker().say('rangi', 's5', '안녕, 반가워.', 1, { reveal: (to) => shown.push(to) });
  assert.deepEqual(shown, ['안녕, 반가워.'.length]);
  assert.deepEqual(log, ['browser 안녕, 반가워.']);
});

test('rest mode: plays the prebaked voice file for the whole line', async () => {
  log.length = 0;
  npcApi.prebaked = async (url) => ({ name: url });
  await new NpcSpeaker().sayFile('/api/v1/npcs/rangi/voice/rangi.greet.1.0-abc.ogg', '어, 안녕!', 0.7);
  assert.deepEqual(log, ['play /api/v1/npcs/rangi/voice/rangi.greet.1.0-abc.ogg']);
});

test('rest mode: prebaked voice missing (404) → browser voice reads the line', async () => {
  log.length = 0;
  npcApi.prebaked = async () => { throw Object.assign(new Error('없음'), { code: 'NPC_VOICE_NOT_FOUND' }); };
  await new NpcSpeaker().sayFile('/api/v1/npcs/rangi/voice/x.ogg', '어, 안녕!', 0.7);
  assert.deepEqual(log, ['browser 어, 안녕!']);
});

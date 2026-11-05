import test from 'node:test';
import assert from 'node:assert/strict';
import { npcApi } from '../src/api/npcApi.js';
import { NpcSpeaker, npcVoiceInRange, sentences, sentenceEnds, BROWSER_START_MS } from '../src/game/npcVoice.js';
import { MEET_NEAR } from '../src/game/npcMutter.js';
import { i18n } from '../src/i18n.js';

i18n.set('ko'); // CI 는 en-US: 한국어 음성 경로를 고정

test('NPC voice is audible up to the existing nearby conversation radius', () => {
  const listener = { x: 10, z: 20 };
  const source = { x: 10, z: 20 + MEET_NEAR };
  assert.equal(npcVoiceInRange(listener, source, MEET_NEAR), true);
  source.x += 1;
  assert.equal(npcVoiceInRange(listener, source, MEET_NEAR), false);
  assert.equal(npcVoiceInRange(listener, null, MEET_NEAR), false);
});

// 재생은 바로 끝나는 가짜 Audio, 브라우저 목소리는 읽은 글만 모아 둠
const log = [];
globalThis.Audio = class { constructor(url) { this.url = url; } play() { log.push(`play ${this.url}`); setTimeout(() => this.onended?.(), 1); return Promise.resolve(); } pause() {} };
globalThis.URL.createObjectURL = (b) => b.name;
globalThis.URL.revokeObjectURL = () => {};
// 브라우저 목소리: 읽은 글을 모으고, 실제 브라우저처럼 조금 뒤에 시작(onstart)을 알린다 (hold 면 손으로 알림)
const browser = { hold: false, last: null };
globalThis.speechSynthesis = {
  getVoices: () => [],
  speak: (u) => { log.push(`browser ${u.text}`); browser.last = u; if (!browser.hold) setTimeout(() => u.onstart?.(), 1); },
  cancel: () => {},
};
globalThis.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
const notFound = () => Object.assign(new Error('없음'), { code: 'SPEECH_PART_NOT_FOUND' });

test('unplayable server audio falls back to browser speech without requesting a GPU', async () => {
  const originalAudio = globalThis.Audio;
  globalThis.Audio = class {
    play() { setTimeout(() => this.onerror?.(new Error('decode failed')), 0); return Promise.resolve(); }
    pause() {}
  };
  try {
    log.length = 0;
    npcApi.speech = async (_code, _id, part) => { if (part > 0) throw notFound(); return { name: 'invalid-wav' }; };
    await new NpcSpeaker().say('seohyun', 'broken', '오늘도 만나서 반가워.', 1);
    assert.deepEqual(log, ['browser 오늘도 만나서 반가워.']);
  } finally { globalThis.Audio = originalAudio; }
});

test('rejected prebaked audio playback falls back to browser speech', async () => {
  const originalAudio = globalThis.Audio;
  globalThis.Audio = class {
    play() { return Promise.reject(new Error('playback blocked')); }
    pause() {}
  };
  try {
    log.length = 0;
    npcApi.prebaked = async () => ({ name: 'blocked-wav' });
    await new NpcSpeaker().sayFile('/voice.wav', '천천히 같이 걸어요.', 1);
    assert.deepEqual(log, ['browser 천천히 같이 걸어요.']);
  } finally { globalThis.Audio = originalAudio; }
});

test('a late playback rejection from a cancelled line does not stop the newest audio', async () => {
  const originalAudio = globalThis.Audio;
  let count = 0, rejectOld;
  const paused = [];
  globalThis.Audio = class {
    constructor() { this.id = ++count; }
    play() {
      if (this.id === 1) return new Promise((_resolve, reject) => { rejectOld = reject; });
      setTimeout(() => this.onended?.(), 10);
      return Promise.resolve();
    }
    pause() { paused.push(this.id); }
  };
  try {
    npcApi.speech = async (_code, _id, part) => { if (part > 0) throw notFound(); return { name: 'voice' }; };
    const speaker = new NpcSpeaker();
    const old = speaker.say('seohyun', 'old', '예전 대사야.');
    await new Promise((resolve) => setTimeout(resolve, 1));
    const current = speaker.say('seohyun', 'new', '새로운 대사야.');
    await new Promise((resolve) => setTimeout(resolve, 1));
    rejectOld(new Error('cancelled'));
    await Promise.all([old, current]);
    assert.equal(count, 2);
    assert.deepEqual(paused, [1]);
  } finally { globalThis.Audio = originalAudio; }
});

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

test('browser voice: the text is revealed when the voice actually starts (onstart), not before', async () => {
  log.length = 0;
  browser.hold = true;
  try {
    npcApi.speech = async () => { throw Object.assign(new Error('꺼짐'), { code: 'NPC_VOICE_UNAVAILABLE' }); };
    const shown = [];
    const done = new NpcSpeaker().say('yujin', 's6', '안녕하세요. 반가워요.', 1, { reveal: (to) => shown.push(to) });
    await new Promise((r) => setTimeout(r, 5));
    assert.deepEqual(log, ['browser 안녕하세요. 반가워요.']);
    assert.deepEqual(shown, [], '목소리가 시작되기 전에는 글자를 띄우지 않는다');
    browser.last.onstart();
    await done;
    assert.deepEqual(shown, ['안녕하세요. 반가워요.'.length]);
  } finally {
    browser.hold = false;
  }
});

test('browser voice fails (onerror) → the text is shown right away like before', async () => {
  log.length = 0;
  browser.hold = true;
  try {
    npcApi.prebaked = async () => { throw Object.assign(new Error('없음'), { code: 'NPC_VOICE_NOT_FOUND' }); };
    const shown = [];
    const done = new NpcSpeaker().sayFile('/x.ogg', '어, 안녕!', 1, { reveal: (to) => shown.push(to) });
    await new Promise((r) => setTimeout(r, 5));
    browser.last.onerror();
    await done;
    assert.deepEqual(shown, ['어, 안녕!'.length]);
  } finally {
    browser.hold = false;
  }
});

test('no speechSynthesis at all → the text is shown at once', async () => {
  const saved = globalThis.speechSynthesis;
  globalThis.speechSynthesis = undefined;
  try {
    const shown = [];
    await new NpcSpeaker().browserSay('안녕.', 1, () => shown.push('now'));
    assert.deepEqual(shown, ['now']);
  } finally {
    globalThis.speechSynthesis = saved;
  }
});

test('BROWSER_START_MS is short enough that a silent browser does not hide the text for long', () => {
  assert.ok(BROWSER_START_MS > 0 && BROWSER_START_MS <= 2000);
});


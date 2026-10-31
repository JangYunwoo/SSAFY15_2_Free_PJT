import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pickVoice, profileAt, inRange, minuteOf } from '../src/game/npcVoiceProfile.js';
import { NpcSpeaker } from '../src/game/npcVoice.js';

// 서버 데이터 그대로 (backend npc/voices.json)
const { voices: VOICES } = JSON.parse(readFileSync(new URL('../../backend/src/main/resources/npc/voices.json', import.meta.url), 'utf8'));
const EDGE = [
  { name: 'Microsoft Heami - Korean (Korean)', lang: 'ko-KR' },
  { name: 'Microsoft SunHi Online (Natural) - Korean (Korea)', lang: 'ko-KR' },
  { name: 'Microsoft InJoon Online (Natural) - Korean (Korea)', lang: 'ko-KR' },
  { name: 'Microsoft Hyunsu Online (Natural) - Korean (Korea)', lang: 'ko-KR' },
  { name: 'Microsoft Guy Online - English', lang: 'en-US' },
];
const WINDOWS = [{ name: 'Microsoft Heami - Korean (Korean)', lang: 'ko-KR' }];
const at = (hhmm) => minuteOf(hhmm);

test('six profiles exist with sample and browser prefer', () => {
  assert.deepEqual(Object.keys(VOICES).sort(), ['dohyun', 'jinuk', 'seoa', 'seohyun', 'woojoo', 'yujin']);
  for (const [code, p] of Object.entries(VOICES)) {
    assert.ok(p.sample, code);
    assert.ok(p.browser.prefer.length > 0, code);
  }
});

test('pickVoice: first prefer that matches a Korean voice name, in prefer order', () => {
  assert.equal(pickVoice(EDGE, ['SunHi', 'Heami']).name, EDGE[1].name);
  assert.equal(pickVoice(EDGE, ['Hyunsu', 'InJoon']).name, EDGE[3].name);
  assert.equal(pickVoice(WINDOWS, ['SunHi', 'Heami']).name, WINDOWS[0].name);
  assert.equal(pickVoice(WINDOWS, ['InJoon', 'Hyunsu']), null);
  assert.equal(pickVoice(EDGE, ['Guy']), null, 'English voices are never picked');
  assert.equal(pickVoice(null, ['SunHi']), null);
});

test('inRange handles ranges that cross midnight and 24:00', () => {
  assert.ok(inRange(at('23:00'), '21:00', '03:00'));
  assert.ok(inRange(at('02:59'), '21:00', '03:00'));
  assert.ok(!inRange(at('03:00'), '21:00', '03:00'));
  assert.ok(inRange(at('23:59'), '19:00', '24:00'));
  assert.ok(!inRange(at('18:59'), '19:00', '24:00'));
});

test('profileAt: male voice on Edge uses own pitch, on Windows falls back to lowered pitch', () => {
  const edge = profileAt(VOICES.dohyun, at('12:00'), EDGE);
  assert.equal(edge.voice.name, EDGE[2].name);
  assert.equal(edge.pitch, VOICES.dohyun.browser.pitch);
  assert.equal(edge.rate, VOICES.dohyun.browser.rate);
  const win = profileAt(VOICES.dohyun, at('12:00'), WINDOWS);
  assert.equal(win.voice, undefined);
  assert.equal(win.pitch, VOICES.dohyun.browser.pitchIfNoMatch);
});

test('profileAt: moods change seohyun by island time and seoa after work', () => {
  assert.deepEqual(profileAt(VOICES.seohyun, at('10:00')), { pitch: 1.2, rate: 0.92 });
  assert.deepEqual(profileAt(VOICES.seohyun, at('23:30')), { pitch: 1.45, rate: 1.2 });
  assert.deepEqual(profileAt(VOICES.seohyun, at('19:30')), { pitch: 1.35, rate: 1.1 });
  assert.deepEqual(profileAt(VOICES.seoa, at('20:00')), { pitch: 0.8, rate: 0.85 });
  assert.deepEqual(profileAt(VOICES.seoa, at('10:00')), { pitch: 1.05, rate: 1.2 });
  assert.deepEqual(profileAt(VOICES.yujin, null), { pitch: 0.95, rate: 0.9 });
});

test('browserSay: number keeps old behaviour, profile object sets voice, pitch and rate', () => {
  const spoken = [];
  globalThis.speechSynthesis = { getVoices: () => WINDOWS, speak: (u) => spoken.push(u), cancel: () => {} };
  globalThis.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  const s = new NpcSpeaker();
  s.browserSay('안녕', 0.7);
  assert.equal(spoken[0].pitch, 0.7);
  assert.equal(spoken[0].rate, 1.05);
  assert.equal(spoken[0].voice, WINDOWS[0]);
  s.browserSay('오 그거 각인데?', { voice: EDGE[2], pitch: 1, rate: 1.15 });
  assert.equal(spoken[1].voice, EDGE[2]);
  assert.equal(spoken[1].pitch, 1);
  assert.equal(spoken[1].rate, 1.15);
});

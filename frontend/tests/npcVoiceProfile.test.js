import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pickVoice, profileAt, inRange, minuteOf, adoptVoices, speakingVoice } from '../src/game/npcVoiceProfile.js';
import { NpcSpeaker } from '../src/game/npcVoice.js';
import { i18n } from '../src/i18n.js';

i18n.set('ko'); // CI 는 en-US: 한국어 음성 경로를 고정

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
  assert.deepEqual(Object.keys(VOICES).sort(), ['actor', 'catchball', 'chicken', 'claw', 'dohyun', 'fish', 'fruit', 'garden', 'gunner', 'jinuk', 'locks', 'parade', 'seoa', 'seohyun', 'woojoo', 'yujin']); // AI 주민 16명 (설계 ai-npc-world S4)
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

test('stage 6: plan people voice attaches to six defs only and drives the speaking voice', () => {
  const defs = [{ code: 'seohyun', pitch: 1.35 }, { code: 'rangi', pitch: 0.7 }];
  assert.equal(adoptVoices(defs, { seohyun: { name: '민서현', voice: VOICES.seohyun }, rangi: { name: '김싸피' } }), 1);
  assert.equal(defs[0].voice, VOICES.seohyun);
  assert.equal(defs[1].voice, undefined);
  // 기존 주민: 숫자 pitch 그대로 (17명 목소리 변화 없음)
  assert.equal(speakingVoice(defs[1], at('12:00'), EDGE), 0.7);
  assert.equal(speakingVoice({ code: 'x' }, 0), 1);
  // 서현 낮(나른) · 밤(폭발) — 목소리를 고르고 시간대 값
  const day = speakingVoice(defs[0], at('10:00'), EDGE), night = speakingVoice(defs[0], at('22:00'), EDGE);
  assert.match(day.voice.name, /SunHi/);
  assert.equal(day.rate, 0.92);
  assert.equal(night.rate, 1.2);
  assert.ok(night.pitch > day.pitch);
  // 목소리 목록이 아직 비었으면(브라우저가 늦게 줌) 목소리 없이 값만
  const early = speakingVoice(defs[0], at('22:00'), []);
  assert.equal(early.voice, undefined);
  assert.equal(early.rate, 1.2);
});

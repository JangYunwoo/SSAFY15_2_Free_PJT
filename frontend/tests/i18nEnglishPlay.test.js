import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'vite';
import en from '../src/i18n/locales/en.js';
import ko from '../src/i18n/locales/ko.js';
import { englishContent, localizeItemName, localizePlace, localizeQuest } from '../src/i18n/content.js';
import { searchMapPlaces } from '../src/game/mapSearch.js';

const HANGUL = /[\uac00-\ud7a3]/;
const PREFIXES = ['map', 'voice', 'residents', 'questLog', 'passport', 'story'];

test('English-play translation keys stay paired and contain no Hangul', () => {
  const keys = Object.keys(en).filter((key) => PREFIXES.some((prefix) => key.startsWith(prefix)));
  assert.ok(keys.length >= 100, `expected broad English-play coverage, got ${keys.length} keys`);
  for (const key of keys) {
    assert.equal(typeof ko[key], 'string', `missing Korean key: ${key}`);
    assert.doesNotMatch(en[key], HANGUL, `English key leaked Korean: ${key}`);
  }
});

test('dynamic quest, place, and item content has a readable English fallback', () => {
  const quest = localizeQuest({
    code: 'DAILY_DDP', title: '동대문 산책', description: '표시된 장소를 찾아가세요.',
    objectiveConfig: { type: 'VISIT', targetCount: 2 },
    checkpoints: [{ code: 'ddp', label: '동대문디자인플라자' }],
  }, 'en');
  const place = localizePlace({ id: 'cityhall', name: '서울시청', cat: '명소' }, 'en');

  assert.equal(quest.title, 'Find DDP');
  assert.match(quest.description, /Visit 2 marked locations/);
  assert.equal(quest.checkpoints[0].label, 'DDP');
  assert.equal(place.name, 'Seoul City Hall');
  assert.equal(place.cat, 'Place');
  assert.equal(localizeItemName('특별한 사과', 'GOLDEN_APPLE', 'en'), 'Golden Apple');
  assert.equal(englishContent('주민의 부탁', { language: 'en', code: '', fallback: 'Resident request' }), 'Resident request');
  assert.doesNotMatch(JSON.stringify({ quest, place }), HANGUL);
});

test('map search accepts established English place aliases', () => {
  const places = [
    { name: '동대문디자인플라자', cat: '명소', aliases: ['DDP', 'Dongdaemun Design Plaza'] },
    { name: '농부의마켓', cat: '상점', aliases: ['Farmers Market'] },
  ];
  assert.equal(searchMapPlaces(places, 'DDP')[0].name, '동대문디자인플라자');
  assert.equal(searchMapPlaces(places, 'farmers market')[0].name, '농부의마켓');
});

test('stage-three surfaces route shell copy and locale propagation through i18n', async () => {
  const [map, voice, residents, quests, passport, story, api, npcApi, npcVoice] = await Promise.all([
    'MapSearch.jsx', 'VoiceControls.jsx', 'ResidentsPanel.jsx', 'QuestLog.jsx',
    'ContentPassport.jsx', 'MainStoryCard.jsx',
  ].map((name) => readFile(new URL(`../src/components/${name}`, import.meta.url), 'utf8')).concat([
    readFile(new URL('../src/api/v1.js', import.meta.url), 'utf8'),
    readFile(new URL('../src/api/npcApi.js', import.meta.url), 'utf8'),
    readFile(new URL('../src/game/npcVoice.js', import.meta.url), 'utf8'),
  ]));

  for (const source of [map, voice, residents, quests, passport, story]) assert.match(source, /useI18n\(\)/);
  assert.match(api, /'Accept-Language': i18n\.get\(\)/);
  assert.doesNotMatch(npcApi, /language:/);
  assert.match(npcVoice, /const english = i18n\.get\(\) === 'en'/);
});

test('API requests send the selected locale in Accept-Language', async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  const originalFetch = globalThis.fetch;
  try {
    const [{ i18n }, { call }] = await Promise.all([
      vite.ssrLoadModule('/src/i18n.js'), vite.ssrLoadModule('/src/api/v1.js'),
    ]);
    const before = i18n.get();
    let sent;
    globalThis.fetch = async (_url, options) => {
      sent = options;
      return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
    i18n.set('en');
    try {
      await call('GET', '/i18n-probe');
      assert.equal(sent.headers['Accept-Language'], 'en');
    } finally { i18n.set(before); }
  } finally {
    globalThis.fetch = originalFetch;
    await vite.close();
  }
});

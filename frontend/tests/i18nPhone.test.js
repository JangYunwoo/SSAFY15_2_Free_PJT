import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import en from '../src/i18n/locales/en.js';
import ko from '../src/i18n/locales/ko.js';

const HANGUL = /[가-힣]/;
const PREFIXES = ['phone', 'mail', 'social', 'fishDex', 'notebook', 'guestbook', 'report', 'chat', 'ranking'];
const SCREENS = [
  'Phone.jsx', 'PhoneCab.jsx', 'PhoneFarm.jsx', 'PhoneFeedback.jsx', 'PhoneFishDex.jsx', 'PhoneLearning.jsx', 'PhoneMail.jsx',
  'PhoneNotices.jsx', 'PhoneSocial.jsx', 'PhoneTitles.jsx', 'MailPopups.jsx', 'NpcNotebook.jsx', 'GuestbookPanel.jsx',
  'HomeInvitePanel.jsx', 'ReportDialog.jsx', 'ChatBox.jsx', 'RankingList.jsx', 'SurvivalRankingPanel.jsx',
];

// Value: protects=휴대폰 · 소셜 화면 번역 키가 ko/en 짝을 이루고 영어에 한글이 새지 않음; fails_when=키를 한쪽에만 넣거나 영어 값에 한국어를 남김; why_new=4단계 영문화; seam=locales; no_claim=번역 품질
test('phone and social translation keys stay paired and contain no Hangul', () => {
  const keys = Object.keys(en).filter((key) => PREFIXES.some((prefix) => key.startsWith(prefix)));
  assert.ok(keys.length >= 400, `expected broad phone/social coverage, got ${keys.length} keys`);
  for (const key of keys) {
    assert.equal(typeof ko[key], 'string', `missing Korean key: ${key}`);
    assert.doesNotMatch(en[key], HANGUL, `English key leaked Korean: ${key}`);
  }
  for (const key of Object.keys(ko).filter((k) => PREFIXES.some((prefix) => k.startsWith(prefix)))) {
    assert.equal(typeof en[key], 'string', `missing English key: ${key}`);
  }
});

// Value: protects=화면 코드에 한국어 고정 문구가 다시 들어오지 않음 (주석은 괜찮음); fails_when=새 한국어 문구를 t() 없이 넣음; why_new=4단계 영문화; seam=컴포넌트 소스; no_claim=서버가 주는 내용
test('phone and social screens route fixed copy through i18n', async () => {
  for (const name of SCREENS) {
    const source = await readFile(new URL(`../src/components/${name}`, import.meta.url), 'utf8');
    assert.match(source, /useI18n\(\)/, `${name} uses useI18n`);
    const code = source.split(/\r?\n/).map((line) => line.replace(/\/\*.*?\*\//g, '').replace(/(^|\s)\/\/.*$/, '')).filter((line) => !/^\s*(\*|\/\*\*|\{\/\*)/.test(line));
    const leaks = code.filter((line) => HANGUL.test(line));
    assert.deepEqual(leaks, [], `${name} still has Korean outside comments`);
  }
});

const noHangul = (html, label) => assert.doesNotMatch(html, HANGUL, label);

// Value: protects=영어로 고르면 내 이야기 · 칭호 · 물고기 도감 · 랭킹 화면 고정 문구가 영어로 나오고 한국어는 예전 그대로; fails_when=화면 고정 문구가 한국어로 남거나 한국어 문구가 바뀜; why_new=4단계 영문화; seam=SSR render (useUi 없는 화면); no_claim=클릭 흐름 · 서버가 주는 내용
test('phone and social screens render English without Korean leakage', async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    const [{ i18n }, phone, titles, fish, ranking] = await Promise.all([
      '/src/i18n.js', '/src/components/Phone.jsx', '/src/components/PhoneTitles.jsx', '/src/components/PhoneFishDex.jsx', '/src/components/RankingList.jsx',
    ].map((path) => vite.ssrLoadModule(path)));
    const before = i18n.get();
    const store = { subscribe: () => () => {}, get: () => ({}), load: async () => ({}) };
    const species = { code: 'SEA_BREAM', shape: 'deep', obtained: true, name: 'Sea bream', color: '#d67768', grade: 'S' };
    const screens = () => ({
      story: renderToStaticMarkup(React.createElement(phone.StoryProfileList, { owner: 1, store })),
      titles: renderToStaticMarkup(React.createElement(titles.GameTitlesSection)),
      views: renderToStaticMarkup(React.createElement(fish.FishViews, { species })),
      milestones: renderToStaticMarkup(React.createElement(fish.FishDexMilestones, { milestones: [{ count: 10, reached: true, coins: 500 }] })),
      detail: renderToStaticMarkup(React.createElement(fish.FishDetail, { code: 'SEA_BREAM', zones: {}, onBack() {} })),
      empty: renderToStaticMarkup(React.createElement(ranking.default, { list: [] })),
      offline: renderToStaticMarkup(React.createElement(ranking.default, { list: null, online: false })),
    });
    try {
      i18n.set('en');
      const english = screens();
      for (const [name, html] of Object.entries(english)) noHangul(html, `${name} leaked Korean`);
      assert.match(english.story, /My Story/);
      assert.match(english.story, /You haven(&#x27;|')t told the residents any stories yet/);
      assert.match(english.titles, /Loading titles/);
      assert.match(english.views, /aria-selected="true"[^>]*>Side</);
      assert.match(english.views, />Front</);
      assert.match(english.milestones, /10 species +· 500 Nyang/);
      assert.match(english.detail, /← List/);
      assert.match(english.empty, /No records yet/);
      assert.match(english.offline, /Can(&#x27;|')t reach the server/);

      i18n.set('ko');
      const korean = screens();
      assert.match(korean.story, /아직 주민에게 들려준 이야기가 없어요\./);
      assert.match(korean.titles, /칭호를 불러오는 중…/);
      assert.match(korean.views, /aria-selected="true"[^>]*>옆모습</);
      assert.match(korean.milestones, /10종 +· 500냥/);
      assert.match(korean.detail, /← 목록/);
      assert.match(korean.empty, /아직 기록이 없어요\. 첫 번째 주인공이 되어 보세요!/);
    } finally { i18n.set(before); }
  } finally { await vite.close(); }
});

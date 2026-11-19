import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFile } from 'node:fs/promises';
import { createServer } from 'vite';
import en from '../src/i18n/locales/en.js';
import ko from '../src/i18n/locales/ko.js';

const PREFIXES = ['bag', 'quest', 'dialog', 'hud'];

test('core-play translation keys stay paired and English copy contains no Hangul', () => {
  const keys = Object.keys(en).filter((key) => PREFIXES.some((prefix) => key.startsWith(prefix)));
  assert.ok(keys.length >= 100, `expected broad core-play coverage, got ${keys.length} keys`);
  for (const key of keys) {
    assert.equal(typeof ko[key], 'string', `missing Korean key: ${key}`);
    assert.doesNotMatch(en[key], /[가-힣]/, `English key leaked Korean: ${key}`);
  }
  assert.equal(en.hudBoatDistance.replace('{distance}', '120').replace('{seconds}', '8').replace('{control}', 'Steer'), '120m left · about 8s by boat · Steer');
});

test('core HUD, bag, quest tracker, and dialog route player-facing shell copy through i18n', async () => {
  const files = await Promise.all([
    'WorldHud.jsx', 'BagPanel.jsx', 'QuestTracker.jsx', 'Dialog.jsx',
  ].map((name) => readFile(new URL(`../src/components/${name}`, import.meta.url), 'utf8')));
  for (const source of files) assert.match(source, /useI18n\(\)/);
  assert.match(files[0], /hudMarketCameraCloseTitle/);
  assert.doesNotMatch(files[0], />메뉴<|>휴대폰<|>버그 신고<|>인벤토리</);
  assert.doesNotMatch(files[1], />닫기<|>더 보기<|가방을 여는 중/);
  assert.doesNotMatch(files[2], /받은 퀘스트 <|퀘스트 완료!|보상 받기/);
  assert.doesNotMatch(files[3], />말하기<|>🚩 신고<|목소리 끄기/);
});

test('NPC dialog shell renders English accessibility and conversation controls', async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    const [{ i18n }, dialogModule] = await Promise.all([
      vite.ssrLoadModule('/src/i18n.js'),
      vite.ssrLoadModule('/src/components/Dialog.jsx'),
    ]);
    const before = i18n.get();
    i18n.set('en');
    try {
      const dialog = {
        name: 'Kim SSAFY', tag: '#fff', text: '안녕하세요!', advanceHint: '눌러서 계속', talk: true, heard: 'Hello', report: true,
        mic: true, voice: true, thinking: false, listening: false, npcMode: 'talk', ask: true, pick: 0,
        npc: { suggest: [{ action: 'go_walk', label: '같이 산책하기' }], row: [], list: null, hint: '아래에서 골라 주세요.' },
      };
      const engine = { interact() {}, pickChoice() {}, choose() {}, npcSay() {}, closeDialog() {} };
      const html = renderToStaticMarkup(React.createElement(dialogModule.default, { engine, dialog }));
      assert.doesNotMatch(html, /[가-힣]/);
      assert.match(html, /Message to Kim SSAFY/);
      assert.match(html, /Report/);
      assert.match(html, /Turn voice off/);
      assert.match(html, /Chat — have a longer conversation/);
      assert.match(html, /I want to play too!/);
      assert.match(html, /Maybe later/);
    } finally { i18n.set(before); }
  } finally { await vite.close(); }
});

test('bag states and navigation branches render or resolve to English copy', async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    const [{ i18n }, bag, hud, quests] = await Promise.all([
      vite.ssrLoadModule('/src/i18n.js'),
      vite.ssrLoadModule('/src/components/BagPanel.jsx'),
      vite.ssrLoadModule('/src/components/WorldHud.jsx'),
      vite.ssrLoadModule('/src/components/QuestTracker.jsx'),
    ]);
    const before = i18n.get();
    i18n.set('en');
    try {
      const t = i18n.t;
      const views = [
        React.createElement(bag.Items, { items: { state: 'loading' }, t }),
        React.createElement(bag.Items, { items: { state: 'ok', list: [] }, t }),
        React.createElement(bag.Items, { items: { state: 'error', error: { code: 'NETWORK' } }, t }),
        React.createElement(bag.FishItems, { fish: { state: 'guest', list: [] }, t }),
        React.createElement(bag.FishItems, { fish: { state: 'loading', list: [] }, t }),
        React.createElement(bag.FishItems, { fish: { state: 'ok', list: [] }, t }),
        React.createElement(bag.Coins, { coins: { state: 'loading' }, onMore() {}, t }),
        React.createElement(bag.Coins, { coins: { state: 'ok', balance: 2500, list: [], next: 'next', more: false }, onMore() {}, t }),
        React.createElement(bag.Coins, { coins: { state: 'ok', balance: 2500, list: [{ id: 1, createdAt: '2026-11-04T00:00:00Z', reasonType: 'QUEST_REWARD', amount: 10, balanceAfter: 2500 }], next: null, more: false, moreError: { code: 'NETWORK' } }, onMore() {}, t }),
      ];
      const html = views.map((view) => renderToStaticMarkup(view)).join(' ');
      assert.doesNotMatch(html, /[가-힣]/);
      assert.match(html, /Opening your bag/);
      assert.match(html, /Current balance: 2,500 Nyang/);
      assert.match(html, /Show more/);
      assert.match(html, /Quest reward/);
      assert.match(html, /Could not connect to the server/);

      const cases = [
        { mode: 'walk', automatic: false, name: 'City Hall', secs: 9 },
        { mode: 'car', automatic: true, name: 'Garage', secs: 4 },
        { mode: 'boat', automatic: false, name: 'Farm Island', steps: 120, secs: 8 },
        { mode: 'boat', automatic: true, arrived: true, name: 'Pier', steps: 0, secs: 0 },
      ];
      for (const navigation of cases) {
        const copy = hud.navigationCopy(navigation, t);
        assert.doesNotMatch(Object.values(copy).join(' '), /[가-힣]/);
        assert.ok(copy.aria && copy.prefix && copy.details && copy.stop);
      }

      assert.equal(quests.questKindKey({ npc: true }), 'questKindRequest');
      assert.equal(quests.questKindKey({ repeatType: 'DAILY' }), 'questKindDaily');
      assert.equal(quests.questKindKey({ repeatType: 'UNLIMITED' }), 'questKindRepeat');
      assert.equal(quests.questKindKey({}), 'questKindNormal');
      assert.equal(quests.questReadyKey({ npc: true }), 'questReturn');
      assert.equal(quests.questReadyKey({}), 'questClaimReward');
    } finally { i18n.set(before); }
  } finally { await vite.close(); }
});

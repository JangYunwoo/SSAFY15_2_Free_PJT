import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import en from '../src/i18n/locales/en.js';
import ko from '../src/i18n/locales/ko.js';

const HANGUL = /[가-힣]/;
const codeLines = (source) => source.split(/\r?\n/)
  .map((line) => line.replace(/\/\*.*?\*\//g, '').replace(/(^|\s)\/\/.*$/, ''))
  .filter((line) => !/^\s*(\*|\/\*\*|\{\/\*)/.test(line));

test('finale translation keys stay paired and English contains no Hangul', () => {
  const keys = Object.keys(en).filter((key) => key.startsWith('finale'));
  assert.deepEqual([...keys].sort(), Object.keys(ko).filter(key => key.startsWith('finale')).sort());
  for (const key of ['finaleTitle', 'finaleClosing', 'finaleSceneRecords', 'finaleChipChapters']) {
    assert.ok(keys.includes(key), `missing active finale copy: ${key}`);
  }
  assert.equal(keys.some(key => /Business/.test(key)), false);
  for (const key of keys) {
    assert.equal(typeof ko[key], 'string', `missing Korean key: ${key}`);
    assert.doesNotMatch(en[key], HANGUL, `English key leaked Korean: ${key}`);
  }
});

test('finale components route fixed copy through i18n', async () => {
  for (const name of ['FinaleEnding.jsx', 'FinaleReel.jsx']) {
    const source = await readFile(new URL(`../src/components/${name}`, import.meta.url), 'utf8');
    assert.match(source, /useI18n\(\)/, `${name} uses useI18n`);
    assert.deepEqual(codeLines(source).filter((line) => HANGUL.test(line)), [], `${name} still has Korean outside comments`);
  }
});

test('finale recap and summary render English without Korean leakage', async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    const [{ i18n }, ending, reel] = await Promise.all([
      vite.ssrLoadModule('/src/i18n.js'),
      vite.ssrLoadModule('/src/components/FinaleEnding.jsx'),
      vite.ssrLoadModule('/src/game/finaleReel.js'),
    ]);
    const before = i18n.get();
    try {
      i18n.set('en');
      const snapshot = {
        nickname: 'Alex', arrivedAt: '2026-11-01T00:00:00Z', chaptersCleared: 6,
        deliveries: 3, fishSold: 4, cropsSold: 5, firstCar: 'Roadster', vehicles: 2,
        homes: 1, racesFinished: 4, bestRaceRank: 1, battleMatches: 2,
        businessName: 'Alex Studio', businessSettlements: 2, premiumApartment: true,
        totalEarned: 12000, activeDays: 8,
      };
      const recap = reel.buildFinaleRecap(snapshot, { t: i18n.t, formatNumber: i18n.formatNumber });
      assert.doesNotMatch(JSON.stringify(recap), HANGUL);
      assert.match(recap.title, /My Story/);

      const html = renderToStaticMarkup(React.createElement(ending.FinaleSummary, {
        snapshot, mode: 'ending', onClose() {}, onReplay() {},
      }));
      assert.doesNotMatch(html, HANGUL);
      assert.match(html, /Start free play/);
      assert.match(html, /My Story of Making It in Seoul/);
    } finally { i18n.set(before); }
  } finally { await vite.close(); }
});

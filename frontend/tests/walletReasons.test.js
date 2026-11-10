import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { REASONS, reasonLabel } from '../src/api/walletApi.js';
import { createI18n } from '../src/i18n.js';
import ko from '../src/i18n/locales/ko.js';
import en from '../src/i18n/locales/en.js';

// @covers ../src/components/BagPanel.jsx
// @covers ../../backend/src/main/java/com/ssafy/seoulisland/economy/CoinReasonType.java
// @covers ../../backend/src/main/resources/db/migration/V20261105060636__development_income_bonus.sql
const enumSource = readFileSync(new URL('../../backend/src/main/java/com/ssafy/seoulisland/economy/CoinReasonType.java', import.meta.url), 'utf8');
const codes = [...enumSource.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/^\s*([A-Z][A-Z_]+)\s*[,;]?\s*$/gm)].map((m) => m[1]);
const keyOf = (code) => `bagReason${code.toLowerCase().replace(/(^|_)([a-z])/g, (_, __, letter) => letter.toUpperCase())}`;
const translator = (locale) => createI18n({ storage: { getItem: () => locale }, browserLocale: locale, documentElement: null });

test('every server ledger reason and persisted legacy reason has explicit Korean and English copy', () => {
  assert.ok(codes.length >= 49, 'server reason enumeration must not silently parse zero rows');
  for (const code of [...codes, 'DRAWN_CAR_SAVED']) {
    assert.ok(Object.hasOwn(REASONS, code), `wallet reason missing: ${code}`);
    assert.ok(Object.hasOwn(ko, keyOf(code)), `Korean copy missing: ${code}`);
    assert.ok(Object.hasOwn(en, keyOf(code)), `English copy missing: ${code}`);
    const korean = reasonLabel(code, translator('ko').t);
    assert.match(korean, /[가-힣]/, code);
    assert.notEqual(korean, code);
    assert.notEqual(korean, ko.bagReasonOther, `known reason must not be hidden as Other: ${code}`);
  }
  const schema = readFileSync(new URL('../../backend/src/main/resources/db/migration/V20261105060636__development_income_bonus.sql', import.meta.url), 'utf8');
  const allowed = schema.split('CHECK (reason_type IN (')[1].split('));')[0];
  for (const [, code] of allowed.matchAll(/'([A-Z_]+)'/g)) assert.ok(codes.includes(code), `DB reason absent from server enumeration: ${code}`);
});

test('reported missing entries and the legacy drawn-car entry show their specific Korean names', () => {
  const { t } = translator('ko');
  assert.equal(reasonLabel('FISH_COLLECTION_REWARD', t), '물고기 도감 보상');
  assert.equal(reasonLabel('DRAWN_CAR_SAVED', t), '직접 그린 차량 저장');
  assert.equal(reasonLabel('DRAWN_VEHICLE_SAVE', t), '직접 그린 차량 저장');
  assert.equal(reasonLabel(' farm_fertilizer_buy ', t), '비료 구매');
});

test('unknown, empty and invalid reasons never leak raw codes; English mode remains localized', () => {
  const { t } = translator('ko');
  for (const code of ['NEW_SERVER_REASON', '', null, undefined, 123, '<script>code</script>']) {
    assert.equal(reasonLabel(code, t), '기타 냥 거래');
  }
  const english = translator('en');
  assert.equal(reasonLabel('FARM_FERTILIZER_BUY', english.t), 'Fertilizer purchase');
  assert.equal(reasonLabel('NEW_SERVER_REASON', english.t), 'Other transaction');
});

test('the actual coin-history rows render all known reasons without changing amounts, balances or input records', async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    const { Coins } = await vite.ssrLoadModule('/src/components/BagPanel.jsx');
    const transactions = [...codes, 'DRAWN_CAR_SAVED', 'UNKNOWN_REASON'].map((reasonType, i) => ({
      id: String(i), reasonType, amount: i % 2 ? -321 : 456, balanceAfter: 9876, createdAt: '2026-11-09T00:00:00Z',
    }));
    const before = structuredClone(transactions);
    const html = renderToStaticMarkup(React.createElement(Coins, { coins: { state: 'ok', balance: 9876, list: transactions }, t: translator('ko').t }));
    for (const tx of transactions) assert.ok(!html.includes(tx.reasonType), `raw code exposed: ${tx.reasonType}`);
    assert.match(html, /물고기 도감 보상/);
    assert.match(html, /직접 그린 차량 저장/);
    assert.match(html, /비료 구매/);
    assert.match(html, /기타 냥 거래/);
    assert.match(html, /class="plus">\+456/);
    assert.match(html, /class="minus">-321/);
    assert.match(html, /9,876/);
    assert.deepEqual(transactions, before);
  } finally { await vite.close(); }
});

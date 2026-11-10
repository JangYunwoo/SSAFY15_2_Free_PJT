import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ko from '../src/i18n/locales/ko.js';

test('farm market has an explicit sale button and busy label', () => {
  const source = readFileSync(new URL('../src/components/MarketBooth.jsx', import.meta.url), 'utf8');
  assert.match(source, /busy \? t\('marketSelling'\) : t\('marketSell'\)/);
  assert.equal(ko.marketSelling, '판매 중…');
  assert.equal(ko.marketSell, '판매');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('farm market has an explicit sale button and busy label', () => {
  const source = readFileSync(new URL('../src/components/MarketBooth.jsx', import.meta.url), 'utf8');
  assert.match(source, /busy \? '판매 중…' : '판매'/);
});

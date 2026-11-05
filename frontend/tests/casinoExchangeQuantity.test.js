import assert from 'node:assert/strict';
import { test } from 'node:test';
import { casinoExchangeQuantity, clampCasinoExchangeInput } from '../src/components/casinoExchangeQuantity.js';
import { i18n } from '../src/i18n.js';
i18n.set('ko');

test('empty and zero quantities preview one item but cannot be exchanged', () => {
  assert.deepEqual(casinoExchangeQuantity(''), {
    count: null, previewCount: 1, error: '수량을 입력해 주세요.',
  });
  assert.deepEqual(casinoExchangeQuantity('0'), {
    count: null, previewCount: 1, error: '1 이상의 수량을 입력해 주세요.',
  });
});

test('positive integer quantities exchange; invalid quantities do not', () => {
  assert.deepEqual(casinoExchangeQuantity('3'), { count: 3, previewCount: 3, error: '' });
  assert.equal(casinoExchangeQuantity('-1').count, null);
  assert.equal(casinoExchangeQuantity('1.5').count, null);
  assert.equal(casinoExchangeQuantity('1000001').count, 1000001);
  assert.equal(casinoExchangeQuantity(String(Number.MAX_SAFE_INTEGER)).count, null);
  assert.equal(casinoExchangeQuantity('Infinity').count, null);
});

test('input clamps to affordable whole-chip quantities while preserving empty edits', () => {
  const coins = 10549, chips = 10500;
  assert.equal(clampCasinoExchangeInput('200', Math.floor(coins / 100)), '105');
  assert.equal(clampCasinoExchangeInput('20000', chips), '10500');
  assert.equal(clampCasinoExchangeInput('100', chips), '100');
  assert.equal(clampCasinoExchangeInput('', chips), '');
  assert.equal(clampCasinoExchangeInput('1', 0), '0');
  assert.equal(casinoExchangeQuantity(clampCasinoExchangeInput('1', 0)).count, null);
  for (const input of ['-1', '0', '1.5', '20000.5', 'Infinity']) {
    assert.equal(casinoExchangeQuantity(clampCasinoExchangeInput(input, chips)).count, null);
  }
});

test('wallet changes after exchanges clamp the previous input to the new balance', () => {
  let buy = clampCasinoExchangeInput('1000001', Math.floor(200000000 / 100));
  let sell = clampCasinoExchangeInput('10500', 10500);
  assert.equal(buy, '1000001');
  sell = clampCasinoExchangeInput(sell, 0);
  assert.equal(sell, '0');
  buy = clampCasinoExchangeInput(buy, Math.floor(99999900 / 100));
  assert.equal(buy, '999999');
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { casinoExchangeQuantity } from '../src/components/casinoExchangeQuantity.js';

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
  assert.equal(casinoExchangeQuantity('1000001').count, null);
});

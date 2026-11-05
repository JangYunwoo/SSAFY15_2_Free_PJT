import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import React from 'react';
import { transform } from 'esbuild';
import { casinoExchangeQuantity, clampCasinoExchangeInput } from '../src/components/casinoExchangeQuantity.js';
import { casinoErrorText } from '../src/components/casinoSafety.js';
import { i18n } from '../src/i18n.js';
i18n.set('ko');

// @covers frontend/src/components/CasinoExchange.jsx
const source = await readFile(new URL('../src/components/CasinoExchange.jsx', import.meta.url), 'utf8');
const { code } = await transform(source.replace(/^import .*;\r?\n/gm, '').replace('import.meta.env.BASE_URL', "'/'").replace('export default function', 'function'), { loader: 'jsx' });

function fixture(coinBalance, chipBalance) {
  const states = [{ loading: false, coinBalance, chipBalance, error: '' }, { BUY: '1', SELL: '1' }, null, null];
  let index = 0;
  let resolveExchange;
  const api = { exchange: () => new Promise(resolve => { resolveExchange = resolve; }) };
  const useState = () => { const i = index++; return [states[i], value => { states[i] = typeof value === 'function' ? value(states[i]) : value; }]; };
  const Component = new Function('React', 'useState', 'useEffect', 'useRef', 'casinoChipApi', 'newKey', 'sfx', 'ui', 'casinoExchangeQuantity', 'clampCasinoExchangeInput', 'casinoRtpNotice', 'casinoErrorText', 'useI18n', `${code}; return CasinoExchange;`)(React, useState, () => {}, () => ({ current: new Map() }), api, () => 'key', { coin() {}, miss() {} }, { set() {} }, casinoExchangeQuantity, clampCasinoExchangeInput, () => 'notice', casinoErrorText, () => ({ t: i18n.t }));
  const render = () => { index = 0; return Component({ engine: { marketWallet() {} }, player: { id: 'test' } }); };
  const descendants = node => React.isValidElement(node) ? [node, ...React.Children.toArray(node.props.children).flatMap(descendants)] : [];
  const elements = () => descendants(render());
  return { elements, resolve: value => resolveExchange(value) };
}

function control(f, label) { return f.elements().find(element => element.props['aria-label'] === label); }

test('maximum exchange buttons use current wallet balances and disable while unavailable', async () => {
  const f = fixture(10599, 7);
  control(f, '카지노 칩 최대 수량').props.onClick();
  assert.equal(control(f, '카지노 칩 교환 수량').props.value, '105');
  control(f, '냥 최대 수량').props.onClick();
  assert.equal(control(f, '냥 교환 수량').props.value, '7');
  const exchange = f.elements().find(element => element.type === 'button' && element.props.children === '교환');
  const pending = exchange.props.onClick();
  assert.equal(control(f, '카지노 칩 최대 수량').props.disabled, true);
  assert.equal(control(f, '냥 최대 수량').props.disabled, true);
  f.resolve({ coinBalance: 99, chipBalance: 112 });
  await pending;
  assert.equal(control(f, '카지노 칩 최대 수량').props.disabled, true);
  assert.equal(control(f, '냥 최대 수량').props.disabled, false);
  control(f, '냥 최대 수량').props.onClick();
  assert.equal(control(f, '냥 교환 수량').props.value, '112');
  assert.equal(f.elements().some(element => element.props.role === 'status'), false);
  const empty = fixture(99, 0);
  assert.equal(control(empty, '카지노 칩 최대 수량').props.disabled, true);
  assert.equal(control(empty, '냥 최대 수량').props.disabled, true);
});

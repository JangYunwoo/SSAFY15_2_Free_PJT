// @covers frontend/src/components/CasinoExchangeButton.jsx
// @covers frontend/src/components/CasinoExchange.jsx
// @covers frontend/src/components/casinoLounge/CasinoLounge.jsx
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { transformSync } from 'esbuild';
import React from 'react';
import { betUnit, removeBet, rouletteColor } from '../src/game/casinoLounge/rules.js';
import { i18n } from '../src/i18n.js';
i18n.set('ko');

const compile = (file, name, bindings) => {
  const source = readFileSync(new URL(`../src/components/${file}.jsx`, import.meta.url), 'utf8').replace(/^import .*;\r?\n/gm, '').replace(/^export (?:default )?/gm, '');
  return new Function('React', 'i18n', 'useI18n', 'betUnit', ...Object.keys(bindings), `${transformSync(source, { loader: 'jsx', jsx: 'transform' }).code};return ${name};`)(React, i18n, () => ({ t: i18n.t }), betUnit, ...Object.values(bindings));
};
const nodes = element => !React.isValidElement(element) ? [] : [element, ...React.Children.toArray(element.props.children).flatMap(nodes)];

test('chip selection carries over when switching between solo games', () => {
  const states = [{ wallet: { balance: 200 }, history: {}, activeRound: null }, 'sicbo', [], 1, null, 'BETTING', false, '', null, 1, null, null, { sound: false, fast: true, reduced: true }]; let index = 0;
  const Lounge = compile('casinoLounge/CasinoLounge', 'CasinoLounge', { useEffect() {}, useRef: value => ({ current: value }), useState: () => { const own = index++; return [states[own], value => { states[own] = typeof value === 'function' ? value(states[own]) : value; }]; }, createPortal: element => element, document: { body: {} }, ObsidianCard: 'Card', CasinoExchangeButton: 'Exchange', canChooseLoungeGame: () => true });
  let tree = Lounge({}); nodes(tree).find(node => node.type?.name === 'ChipSelector').props.onSelect(50); assert.equal(states[3], 50);
  states[1] = null; index = 0; tree = Lounge({}); nodes(tree).find(node => node.type?.name === 'CasinoLobby').props.onChoose('baccarat');
  assert.equal(states[1], 'baccarat'); assert.equal(states[3], 50);
});

test('buying and selling update each lounge game wallet without clearing the draft or active hand', () => {
  for (const game of ['sicbo', 'roulette', 'baccarat', 'blackjack']) {
    const activeRound = { id: 'active', state: 'PLAYING' }, draft = [{ target: 'hand', amount: 100 }];
    const states = [{ wallet: { balance: 200 }, history: {}, activeRound }, game, draft, 100, activeRound, 'BETTING', false, '', null, 1, null, null, { sound: false, fast: true, reduced: true }]; let index = 0;
    const Lounge = compile('casinoLounge/CasinoLounge', 'CasinoLounge', { useEffect() {}, useRef: value => ({ current: value }), useState: () => { const own = index++; return [states[own], value => { states[own] = typeof value === 'function' ? value(states[own]) : value; }]; }, createPortal: element => element, document: { body: {} }, ObsidianCard: 'Card', CasinoExchangeButton: 'Exchange' });
    const exchange = nodes(Lounge({})).find(node => node.type === 'Exchange'); assert.ok(exchange); assert.equal(exchange.props.disabled, false);
    exchange.props.onExchanged({ chipBalance: 500 }); assert.equal(states[0].wallet.balance, 500); assert.equal(states[0].activeRound, activeRound); assert.equal(states[2], draft); assert.equal(states[4], activeRound);
    exchange.props.onExchanged({ chipBalance: 50 }); assert.equal(states[0].wallet.balance, 50); assert.equal(states[2], draft);
  }
});

test('right click removes the selected amount in each solo game even when the wallet is fully staked', () => {
  for (const [game, target, other] of [['sicbo','small','big'], ['roulette','red','black'], ['baccarat','player','banker'], ['blackjack','hand',null]]) {
    const draft = other ? [{ target, amount: 60 }, { target: other, amount: 40 }] : [{ target, amount: 100 }];
    const states = [{ wallet: { balance: 100 }, history: {}, activeRound: null }, game, draft, 10, null, 'BETTING', false, '', null, 1, null, null, { sound: false, fast: true, reduced: true }]; let index = 0;
    const Lounge = compile('casinoLounge/CasinoLounge', 'CasinoLounge', { removeBet, rouletteColor, cardPose: () => ({ visible: true }), useEffect() {}, useRef: value => ({ current: value }), useState: () => { const own = index++; return [states[own], value => { states[own] = typeof value === 'function' ? value(states[own]) : value; }]; }, createPortal: element => element, document: { body: {} }, ObsidianCard: 'Card', ObsidianWheel: 'Wheel', Dice3D: 'Dice', CasinoExchangeButton: 'Exchange' });
    const table = nodes(Lounge({})).find(node => node.type?.name === ({ sicbo: 'SicBoTable', roulette: 'RouletteTable', baccarat: 'BaccaratTable', blackjack: 'BlackjackTable' })[game]);
    assert.equal(table.props.disabled, false);
    const area = nodes(table.type(table.props)).find(node => node.type?.name === 'BetArea' && node.props.target === target);
    const button = area.type(area.props); let prevented = false;
    button.props.onContextMenu({ preventDefault() { prevented = true; } });
    assert.equal(prevented, true);
    assert.equal(states[2].filter(row => row.target === target).reduce((sum, row) => sum + row.amount, 0), other ? 50 : 90);
    if (other) assert.deepEqual(states[2].find(row => row.target === other), { target: other, amount: 40 });
    states[6] = true; index = 0;
    const locked = nodes(Lounge({})).find(node => node.type?.name === table.type.name);
    assert.equal(locked.props.disabled, true);
    const lockedArea = nodes(locked.type(locked.props)).find(node => node.type?.name === 'BetArea' && node.props.target === target);
    const before = states[2]; lockedArea.type(lockedArea.props).props.onContextMenu({ preventDefault() {} });
    assert.equal(states[2], before);
  }
});

test('wallet and exchange hide the outcome while each game is revealing it', () => {
  const Wallet = compile('casinoLounge/CasinoLounge', 'WalletDisplay', { SpecularButton: 'Wallet', ObsidianCard: 'Card' });
  for (const game of ['sicbo', 'roulette', 'baccarat', 'blackjack']) {
    for (const phase of ['PLAYING', 'PLAYER_ACTION', 'SETTLED']) {
      const round = { id: 'r', game, state: phase === 'PLAYER_ACTION' ? 'PLAYING' : 'SETTLED', visible: {} };
      const states = [{ wallet: { balance: 1234 }, history: {}, activeRound: null }, game, [], 1, round, phase, false, '', null, 1, null, null, { sound: false, fast: false, reduced: false }]; let index = 0;
      const Lounge = compile('casinoLounge/CasinoLounge', 'CasinoLounge', { useEffect() {}, useRef: value => ({ current: value }), useState: () => [states[index++], () => {}], createPortal: element => element, document: { body: {} }, ObsidianCard: 'Card', ObsidianWheel: 'Wheel', Dice3D: 'Dice', CasinoExchangeButton: 'Exchange' });
      const exchange = nodes(Lounge({})).find(node => node.type === 'Exchange');
      assert.equal(exchange.props.disabled, phase === 'PLAYING');
      const element = exchange.props.renderTrigger({ disabled: exchange.props.disabled });
      const wallet = Wallet(element.props);
      assert.equal(wallet.props.disabled, phase === 'PLAYING');
      assert.equal(wallet.props['aria-label'].includes('1,234'), phase !== 'PLAYING');
      assert.equal(nodes(wallet).find(node => node.type === 'strong').props.children, phase === 'PLAYING' ? '—' : '1,234');
    }
  }
});

test('an unresolved chip exchange blocks Escape and close without losing its request', () => {
  let closes = 0, hook = 0; const refs = [];
  const Button = compile('CasinoExchangeButton', 'CasinoExchangeButton', { useEffect() {}, useUi: () => ({ id: 'player' }), useState: value => [hook++ === 0 ? true : value, () => {}], useRef: value => { const ref = { current: value === false ? false : { close() { closes++; }, focus() {} } }; refs.push(ref); return ref; }, createPortal: element => element, document: { body: {} }, CasinoExchange: 'Exchange' });
  const tree = Button({}), all = nodes(tree), exchange = all.find(node => node.type === 'Exchange'); assert.ok(exchange);
  const dialog = all.find(node => node.type === 'dialog'), close = all.find(node => node.props['aria-label'] === '칩 교환 닫기');
  exchange.props.onBusyChange(true); close.props.onClick(); assert.equal(closes, 0);
  dialog.props.onKeyDown({ key: 'Escape', stopPropagation() {}, preventDefault() {} }); assert.equal(closes, 0);
  exchange.props.onBusyChange(false); close.props.onClick(); assert.equal(closes, 1);
});

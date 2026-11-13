import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import React from 'react';
import { transform } from 'esbuild';
import { estimateText, settingsError, won, currencyUnit, roomBalance, PLAYER_COLORS } from '../src/game/marbleView.js';

const source = await readFile(new URL('../src/components/marble/MarbleLobby.jsx', import.meta.url), 'utf8');
const { code } = await transform(source.replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, ''), { loader: 'jsx', jsx: 'transform' });
const { SettingsFields, MarbleWaiting } = new Function('React', 'useState', 'useEffect', 'estimateText', 'settingsError', 'formatMoney', 'currencyUnit', 'roomBalance', 'PLAYER_COLORS',
  `${code}; return { SettingsFields, MarbleWaiting };`)(React, () => [null, () => {}], () => {}, estimateText, settingsError, won, currencyUnit, roomBalance, PLAYER_COLORS);

function descendants(element) {
  if (!React.isValidElement(element)) return [];
  return [element, ...React.Children.toArray(element.props.children).flatMap(descendants)];
}

const config = { minPlayers: 2, maxPlayers: 4, minRounds: 5, maxRounds: 30, minStake: 1000, maxStake: 100000, stakeStep: 1000, roundOptions: [5, 15], stakeOptions: [1000, 5000], secondsPerRound: 15 };

test('currency buttons submit the chosen currency and respect read-only settings', () => {
  const value = { capacity: 4, rounds: 15, stake: 5000, currency: 'COIN' };
  let selected;
  for (const disabled of [false, true]) {
    const elements = descendants(SettingsFields({ config, value, onChange: next => { selected = next; }, disabled }));
    const buttons = elements.filter(e => e.type === 'button').slice(0, 2);
    assert.deepEqual(buttons.map(e => e.props.children), ['냥', '카지노 칩']);
    assert.deepEqual(buttons.map(e => e.props.disabled), [disabled, disabled]);
    assert.deepEqual(buttons.map(e => e.props['aria-pressed']), [true, false]);
    if (!disabled) buttons[1].props.onClick();
  }
  assert.deepEqual(selected, { ...value, currency: 'LOUNGE_CHIP' });
});

test('waiting-room start uses the selected wallet even when the other wallet has sufficient funds', () => {
  const base = { name: '칩 방', you: 'a', host: 'a', config, capacity: 2, rounds: 5, stake: 1000, currency: 'LOUNGE_CHIP', settingsVersion: 1,
    seats: [{ id: 'a', host: true }, { id: 'b', ready: true }] };
  for (const [currency, coinBalance, chipBalance, disabled] of [
    ['LOUNGE_CHIP', 100000, 999, true], ['LOUNGE_CHIP', 0, 1000, false], ['COIN', 999, 100000, true], ['COIN', 1000, 0, false],
  ]) {
    const tree = MarbleWaiting({ room: { ...base, currency, coinBalance, chipBalance }, busy: false, act() {}, onLeave() {} });
    const start = descendants(tree).find(e => e.type === 'button' && e.props.className === 'primary');
    assert.equal(start.props.disabled, disabled);
    assert.equal(React.Children.toArray(start.props.children)[0], won(1000, currency));
  }
});

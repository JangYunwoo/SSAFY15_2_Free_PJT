import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import React from 'react';
import { transform } from 'esbuild';
import { estimateText, settingsError, won, currencyUnit, roomBalance, PLAYER_COLORS } from '../src/game/marbleView.js';

const source = await readFile(new URL('../src/components/marble/MarbleLobby.jsx', import.meta.url), 'utf8');
const { code } = await transform(source.replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, ''), { loader: 'jsx', jsx: 'transform' });
const config = { minPlayers: 2, maxPlayers: 4, defaultRounds: 15, minRounds: 5, maxRounds: 30, defaultStake: 5000, minStake: 1000, maxStake: 100000, stakeStep: 1000, roundOptions: [5, 10, 15, 20, 30], stakeOptions: [1000, 3000, 5000, 10000], secondsPerRound: 15 };
const settings = { capacity: 4, rounds: 15, stake: 5000, currency: 'LOUNGE_CHIP' };
const rooms = [
  { id: 'open', name: '친구들과', count: 2, capacity: 4, rounds: 15, stake: 5000, currency: 'LOUNGE_CHIP' },
  { id: 'full', name: '가득 찬 방', count: 4, capacity: 4, rounds: 5, stake: 1000, currency: 'COIN' },
  { id: 'playing', name: '게임 중', count: 2, capacity: 4, rounds: 15, stake: 1000, currency: 'COIN', playing: true },
];

function descendants(element) {
  if (!React.isValidElement(element)) return [];
  return [element, ...React.Children.toArray(element.props.children).flatMap(descendants)];
}
function render({ creating = false, stake = 0, rounds = 0, draft = settings, ...props } = {}) {
  const states = ['마블 친구방', draft, stake, rounds, creating], changes = [], effects = [], document = { body: {} };
  let stateIndex = 0, refIndex = 0, focused = false, closed = false;
  const refs = [{ showModal() {}, close() { closed = true; }, querySelector: () => ({ focus() {} }) }, { focus() { focused = true; } }];
  const { MarbleLobby, filterMarbleRooms } = new Function('React', 'useState', 'useEffect', 'useRef', 'createPortal', 'estimateText', 'settingsError', 'formatMoney', 'currencyUnit', 'roomBalance', 'PLAYER_COLORS', 'document',
    `${code}; return { MarbleLobby, filterMarbleRooms };`)(React, () => { const index = stateIndex++; return [states[index], value => changes.push([index, value])]; }, effect => effects.push(effect), () => ({ current: refs[refIndex++] }), element => element, estimateText, settingsError, won, currencyUnit, roomBalance, PLAYER_COLORS, document);
  const tree = MarbleLobby({ rooms, config, busy: false, loading: false, onCreate() {}, onJoin() {}, ...props });
  return { elements: descendants(tree), filterMarbleRooms, changes, effects, document, focused: () => focused, closed: () => closed };
}

test('stake and round filters combine without changing rooms or currency', () => {
  const { filterMarbleRooms } = render();
  for (const [stake, rounds, expected] of [[0, 0, ['open', 'full', 'playing']], [5000, 0, ['open']], [0, 15, ['open', 'playing']], [1000, 15, ['playing']], [5000, 5, []]]) {
    assert.deepEqual(filterMarbleRooms(rooms, stake, rounds).map(room => room.id), expected);
  }
  assert.equal(rooms[0].currency, 'LOUNGE_CHIP');
});

test('lobby uses the holdem list and sidebar, keeping creation behind a button', () => {
  const joined = [], { elements, changes } = render({ onJoin: id => joined.push(id) });
  assert.ok(elements.some(e => e.props.className === 'poker-lobby-list'));
  assert.ok(elements.some(e => e.props.className === 'poker-lobby-side'));
  assert.equal(elements.filter(e => e.type === 'form').length, 0);
  const join = elements.filter(e => e.type === 'button' && /참가$/.test(e.props['aria-label'] || ''));
  assert.equal(join.length, 1); join[0].props.onClick(); assert.deepEqual(joined, ['open']);
  assert.ok(elements.find(e => e.props['aria-label'] === '가득 찬 방 가득 참').props.disabled);
  assert.ok(elements.find(e => e.props['aria-label'] === '게임 중 진행 중').props.disabled);
  elements.find(e => e.props.className === 'poker-create-trigger').props.onClick();
  assert.deepEqual(changes.at(-1), [4, true]);
});

test('loading, busy, empty and filtered empty states remain distinct', () => {
  for (const props of [{ loading: true }, { busy: true }, { config: null, draft: null }]) {
    assert.equal(render(props).elements.find(e => e.props.className === 'poker-create-trigger').props.disabled, true);
  }
  assert.ok(render({ loading: true }).elements.some(e => e.props.role === 'status'));
  assert.ok(render({ rooms: [] }).elements.some(e => e.props.children === '아직 열린 방이 없어요.'));
  const filtered = render({ stake: 5000, rounds: 5 });
  assert.ok(filtered.elements.some(e => e.props.children === '조건에 맞는 방이 없어요.'));
  filtered.elements.find(e => e.type === 'button' && e.props.children === '필터 초기화').props.onClick();
  assert.deepEqual(filtered.changes, [[2, 0], [3, 0]]);
  assert.ok(render({ busy: true }).elements.find(e => e.props['aria-label'] === '친구들과 참가').props.disabled);
});

test('creation submits the selected settings and keeps errors and inputs on failure', () => {
  const created = [], rendered = render({ creating: true, error: '방 생성 실패', onCreate: value => created.push(value) });
  assert.ok(rendered.elements.some(e => e.props.className === 'poker-create-dialog marble-create-dialog'));
  assert.ok(rendered.elements.some(e => e.props.role === 'alert' && e.props.children === '방 생성 실패'));
  assert.equal(rendered.elements.find(e => e.type === 'input').props.value, '마블 친구방');
  rendered.elements.find(e => e.type === 'form').props.onSubmit({ preventDefault() {} });
  assert.deepEqual(created, [{ name: '마블 친구방', ...settings }]);
  assert.deepEqual(rendered.changes, []);
  for (const props of [{ busy: true }, { loading: true }, { draft: { ...settings, rounds: 0 } }, { draft: { ...settings, stake: 1500 } }]) {
    const { elements } = render({ creating: true, onCreate: value => created.push(value), ...props });
    assert.equal(elements.find(e => e.props.className === 'primary').props.disabled, true);
    elements.find(e => e.type === 'form').props.onSubmit({ preventDefault() {} });
  }
  assert.equal(created.length, 1);
});

test('Escape closes the dialog and returns focus, while pending submission prevents closing', () => {
  for (const busy of [false, true]) {
    const rendered = render({ creating: true, busy });
    const dialog = rendered.elements.find(e => e.type === 'dialog');
    dialog.props.onKeyDown({ key: 'Escape', preventDefault() {}, stopPropagation() {} });
    assert.equal(rendered.closed(), !busy); assert.equal(rendered.focused(), !busy);
    assert.deepEqual(rendered.changes, busy ? [] : [[4, false]]);
  }
});

test('marble explicitly imports the holdem lobby stylesheet', async () => {
  const panel = await readFile(new URL('../src/components/MarblePanel.jsx', import.meta.url), 'utf8');
  assert.match(panel, /import '\.\.\/styles\/poker-lobby\.css'/);
});

test('Tab and Shift+Tab wrap inside the creation dialog, including disabled controls', () => {
  const { elements, document } = render({ creating: true });
  const dialog = elements.find(e => e.type === 'dialog');
  const first = { focus() { document.activeElement = first; } }, middle = {}, last = { focus() { document.activeElement = last; } };
  for (const [active, shiftKey, expected, trapped] of [[last, false, first, true], [first, true, last, true], [middle, false, middle, false]]) {
    document.activeElement = active; let prevented = false;
    dialog.props.onKeyDown({ key: 'Tab', shiftKey, currentTarget: { querySelectorAll: () => [first, middle, last] }, stopPropagation() {}, preventDefault() { prevented = true; } });
    assert.equal(document.activeElement, expected); assert.equal(prevented, trapped);
  }
  let prevented = false;
  dialog.props.onKeyDown({ key: 'Tab', currentTarget: { querySelectorAll: () => [] }, stopPropagation() {}, preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
});

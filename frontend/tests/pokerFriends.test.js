// @covers frontend/src/components/PokerTableView.jsx
// @covers frontend/src/components/PokerLobby.jsx
// @covers frontend/src/components/PokerWinner.jsx
// @covers frontend/src/components/PokerRoomChat.jsx
// @covers frontend/src/components/PokerSettingsDialog.jsx
// @covers frontend/src/components/CasinoExchangeButton.jsx
// @covers frontend/src/styles/poker-friends.css
// @covers frontend/src/styles/poker-lobby.css
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { transformSync } from 'esbuild';
import React from 'react';
import { i18n } from '../src/i18n.js';
import { POKER_RANK_EXAMPLES, pokerRankCardsText } from '../src/game/pokerRankExamples.js';
i18n.set('ko');
import { pokerSeatView } from '../src/game/pokerSeatView.js';
import { cardroomSeats } from '../src/components/cardroom/motion.js';

const compile = (file, returned, bindings) => {
  const source = readFileSync(new URL(`../src/components/${file}.jsx`, import.meta.url), 'utf8').replace(/^import .*;\r?\n/gm, '').replaceAll('export default function', 'function').replaceAll('export function', 'function');
  return new Function('React', 'i18n', 'useI18n', ...Object.keys(bindings), `${transformSync(source, { loader: 'jsx', jsx: 'transform' }).code};return ${returned};`)(React, i18n, () => ({ t: i18n.t }), ...Object.values(bindings));
};
const createCalls = [], common = { useEffect() {}, useRef: () => ({ current: null }), useState: value => [value, () => {}], pokerApi: { create: (...args) => createCalls.push(args) } };
let casinoChips = null;
const View = compile('PokerTableView', 'PokerTableView', { ...common, useUi: selector => selector({ casinoChips }), SpecularButton: 'Wallet', POKER_RANK_EXAMPLES, pokerRankCardsText, pokerSeatView, BoardSlots: 'Board', CardroomHand: 'Hand', CardroomChip: 'Chips', ChipTransfer: 'Transfer', cardroomSeats, CasinoExchangeButton: 'Exchange', PokerRoomChat: 'Chat', PokerLobby: 'Lobby', PokerWinner: 'Winner', PokerSettingsDialog: 'Settings' });
const { filterPokerRooms } = compile('PokerLobby', '{filterPokerRooms}', {});
const { pokerWinners } = compile('PokerWinner', '{pokerWinners}', {});
const nodes = element => !element || typeof element !== 'object' ? [] : [element, ...React.Children.toArray(element.props?.children).flatMap(nodes)];
const text = element => typeof element === 'string' || typeof element === 'number' ? String(element) : React.Children.toArray(element?.props?.children).map(text).join('');
const props = () => ({ room: null, rooms: [], name: '친구방', rounds: 3, buyIn: 200, amount: '40', busy: false, loading: false, perform: work => work(), setName() {}, setRounds() {}, setBuyIn() {}, setAmount() {}, act() {}, accept() {}, engine: {} });
const room = () => ({ id: 'r', me: 'me', host: 'me', name: '친구', phase: 'playing', hand: 1, roundInSet: 1, rounds: 3, buyIn: 200, revision: 1, turn: 'me', seconds: 20, pot: 20, board: [12, 5, 2], myHand: { name: '원 페어', detail: 'A', complete: true, cards: [12, 38, 5, 2, 11] }, awards: [], chat: [], players: Array.from({ length: 6 }, (_, i) => ({ id: i ? 'p' + i : 'me', name: '친구' + i, chips: 200, bet: 2, inHand: true, cards: [38, 11], lastAction: 'call', actionAmount: 2 })), actions: { own: true, call: 2, check: false, canRaise: false, allin: false, min: 4, max: 200 } });

test('popup creation sends selected settings without an AI entry point', () => {
  let hook = 0;
  const Lobby = compile('PokerLobby', 'PokerLobby', { ...common, document: { body: {} }, createPortal: element => element, useState: value => [hook++ === 2 ? true : value, () => {}] });
  createCalls.length = 0;
  const tree = Lobby(props());
  nodes(tree).find(node => node.type === 'form').props.onSubmit({ preventDefault() {} });
  assert.deepEqual(createCalls, [['친구방', 3, 200, 'COIN']]);
  assert.equal(text(tree).includes('AI'), false);
  assert.ok(nodes(tree).some(node => node.type === 'dialog'));
});
test('holdem displays the nyang wallet and nyang buy-in', () => {
  const state = { ...room(), coinBalance: 1234, chipBalance: 99 };
  const tree = View({ ...props(), room: state });
  const heading = nodes(tree).find(node => node.props.className === 'poker-table-heading');
  assert.match(text(heading), /참가200냥/);
  assert.match(text(heading), /1,234냥/);
  assert.doesNotMatch(text(heading), /99냥/);
  assert.ok(nodes(tree).some(node => node.props.className === 'coin poker-pot-coin'));
  assert.match(text(nodes(tree).find(node => node.props.className === 'poker-pot')), /20 냥/);
});
test('poker keyboard focus includes the existing island chat', () => {
  const previous = globalThis.document;
  const focused = [];
  const control = name => ({ getClientRects: () => [1], focus: () => focused.push(name) });
  const first = control('poker-first'), last = control('poker-last'), chatFirst = control('chat-first'), chatLast = control('chat-last');
  globalThis.document = { activeElement: last, querySelectorAll: () => [chatFirst, chatLast] };
  try {
    const tree = View({ ...props(), room: room() });
    const panel = nodes(tree).find(node => node.props.className?.includes?.('poker-friends') && node.props.role === 'dialog');
    assert.equal(panel.props['aria-modal'], 'false');
    let prevented = false;
    panel.props.onKeyDown({ key: 'Tab', currentTarget: { querySelectorAll: () => [first, last] }, preventDefault: () => { prevented = true; } });
    assert.equal(prevented, true); assert.deepEqual(focused, ['chat-first']);
    globalThis.document.activeElement = first;
    panel.props.onKeyDown({ key: 'Tab', shiftKey: true, currentTarget: { querySelectorAll: () => [first, last] }, preventDefault() {} });
    assert.deepEqual(focused, ['chat-first', 'chat-last']);
  } finally { globalThis.document = previous; }
});
test('chip room shows its own wallet and pot, while the previous settlement keeps its currency', () => {
  const state = { ...room(), currency: 'LOUNGE_CHIP', handCurrency: 'COIN', coinBalance: 1234, chipBalance: 99, setComplete: true, settlements: [{ id: 'me', name: '나', buyIn: 200, gross: 240, profit: 40, fee: 4, payout: 236, currency: 'COIN' }] };
  let tree = View({ ...props(), room: state });
  assert.match(text(nodes(tree).find(node => node.props.className === 'poker-table-heading')), /99칩/);
  assert.match(text(nodes(tree).find(node => node.props.className === 'poker-pot')), /20 냥/);
  assert.ok(nodes(tree).some(node => node.props.className === 'coin poker-pot-coin'));
  state.handCurrency = 'LOUNGE_CHIP'; tree = View({ ...props(), room: state });
  const pot = nodes(tree).find(node => node.props.className === 'poker-pot');
  assert.match(text(pot), /20 칩/);
  assert.ok(nodes(pot).some(node => node.type === 'img' && node.props.src.includes('casino-chip')));
  assert.equal(nodes(tree).find(node => node.type === 'Transfer').props.unit, '칩');
});
test('poker chip wallet opens exchange and reflects current chip balance', () => {
  let opened = false;
  casinoChips = 96772;
  const renderWallet = () => nodes(View({ ...props(), room: room() })).find(node => node.type === 'Exchange').props.renderTrigger({ trigger: {}, disabled: false, open: () => { opened = true; } });
  let wallet = renderWallet();
  assert.match(text(wallet), /카지노 칩96,772/);
  assert.match(wallet.props['aria-label'], /칩 교환.*96,772/);
  wallet.props.onClick(); assert.equal(opened, true);
  casinoChips = 42; wallet = renderWallet(); assert.match(text(wallet), /카지노 칩42/);
  casinoChips = null; wallet = renderWallet(); assert.match(text(wallet), /카지노 칩—/);
});
test('only the host can open settings and everyone sees pending values', () => {
  const state = { ...room(), nextSettings: { name: '새 방', rounds: 5, buyIn: 500 } };
  let tree = View({ ...props(), room: state });
  assert.ok(nodes(tree).some(node => node.type === 'button' && node.props['aria-label'] === '방 설정'));
  assert.match(text(nodes(tree).find(node => node.props.className === 'poker-settings-pending')), /5라운드.*500냥.*새 방/);
  state.host = 'p1'; tree = View({ ...props(), room: state });
  assert.equal(nodes(tree).some(node => node.type === 'button' && node.props['aria-label'] === '방 설정'), false);
});
test('settings dialog submits the pending settings and allows editing', () => {
  const Dialog = compile('PokerSettingsDialog', 'PokerSettingsDialog', { ...common, createPortal: element => element, document: { body: {} } });
  const saved = [];
  const tree = Dialog({ room: { ...room(), nextSettings: { name: '예약 방', rounds: 5, buyIn: 500 } }, busy: false, onSave: value => saved.push(value), onClose() {} });
  assert.match(text(tree), /변경 예약/);
  assert.match(text(tree), /현재 세트 정산/);
  assert.equal(nodes(tree).find(node => node.type === 'input').props.value, '예약 방');
  nodes(tree).find(node => node.type === 'form').props.onSubmit({ preventDefault() {} });
  assert.deepEqual(saved, [{ name: '예약 방', rounds: 5, buyIn: 500, currency: 'COIN' }]);
});
test('waiting room settings apply immediately', () => {
  const Dialog = compile('PokerSettingsDialog', 'PokerSettingsDialog', { ...common, createPortal: element => element, document: { body: {} } });
  const tree = Dialog({ room: { ...room(), phase: 'waiting', roundInSet: 0 }, busy: false, onSave() {}, onClose() {} });
  assert.match(text(tree), /변경 적용/);
  assert.doesNotMatch(text(tree), /현재 세트 정산/);
});
test('room filters combine chip and round criteria, including empty results and reset', () => {
  const rooms = [{ id: 'a', buyIn: 200, rounds: 3 }, { id: 'b', buyIn: 500, rounds: 3 }, { id: 'c', buyIn: 200, rounds: 5 }];
  assert.deepEqual(filterPokerRooms(rooms, 200, 3).map(row => row.id), ['a']);
  assert.equal(filterPokerRooms(rooms, 200, 0).length, 2);
  assert.deepEqual(filterPokerRooms(rooms, 100, 1), []);
  assert.deepEqual(filterPokerRooms(rooms, 0, 0), rooms);
});
test('full and in-progress rooms allow watching rather than taking a seat', () => {
  const calls=[];
  const Lobby = compile('PokerLobby', 'PokerLobby', { ...common, pokerApi: { join: id=>calls.push(['join',id]), spectate: id=>calls.push(['spectate',id]) }, createPortal: element => element });
  const tree = Lobby({ ...props(), rooms: [{ id: 'a', name: '빈방', count: 2, phase: 'waiting' }, { id: 'b', name: '마감방', count: 6 }, { id: 'c', name: '진행방', count: 2, phase: 'playing' }, { id: 'd', name: '세트방', count: 2, phase: 'showdown', canJoin: false }] });
  const buttons = nodes(tree).filter(node => node.type === 'article').map(row => nodes(row).find(node => node.type === 'button'));
  assert.deepEqual(buttons.map(button => button.props.disabled), [false, false, false, false]);
  buttons.forEach(button=>button.props.onClick());
  assert.deepEqual(calls, [['join','a'],['spectate','b'],['spectate','c'],['spectate','d']]);
});
test('spectators see six players and can only join after the current round', () => {
  const state={...room(),me:'watcher',spectating:true,canTakeSeat:false,myHand:null,actions:null};
  let tree=View({...props(),room:state});
  assert.equal(nodes(tree).filter(node=>node.props.className?.startsWith?.('poker-seat ' ) || node.props.className==='poker-seat').length,6);
  let button=nodes(tree).find(node=>node.type==='button'&&text(node)==='다음 라운드 참여');assert.equal(button.props.disabled,true);
  assert.equal(nodes(tree).filter(node=>node.props.className==='poker-my-dock').length,0);
  state.phase='showdown';state.canTakeSeat=true;tree=View({...props(),room:state});
  button=nodes(tree).find(node=>node.type==='button'&&text(node)==='다음 라운드 참여');assert.equal(button.props.disabled,false);
});
test('six-player view keeps private cards hidden until showdown and mounts central results', () => {
  const tree = View({ ...props(), room: room() }), hands = nodes(tree).filter(node => node.type === 'Hand');
  assert.equal(hands.length, 6); assert.equal(hands.find(node => node.props.label === '내 카드').props.cards.length, 2);
  assert.ok(hands.filter(node => node.props.label !== '내 카드').every(node => node.props.cards.length === 0));
  const actions = nodes(tree).filter(node => node.type === 'button');
  assert.equal(actions.find(node => text(node) === '레이즈').props.disabled, true);
  assert.equal(actions.find(node => text(node) === '올인').props.disabled, true);
  for (const type of ['Exchange', 'Chat', 'Winner']) assert.ok(nodes(tree).some(node => node.type === type));
});
test('raise multiples display exact totals and disable illegal or unaffordable raises', () => {
  const state = { ...room(), actions: { ...room().actions, own: true, canRaise: true, minimumBet: 200, min: 400, max: 1000 } };
  let selected;
  let tree = View({ ...props(), room: state, amount: '1000', multiplier: 5, setMultiplier: value => { selected = value; } });
  let buttons = nodes(tree).filter(node => node.type === 'button' && node.props['aria-pressed'] !== undefined);
  assert.deepEqual(buttons.map(text), ['×1200 냥', '×2400 냥', '×51,000 냥', '×102,000 냥']);
  assert.deepEqual(buttons.map(button => button.props.disabled), [true, false, false, true]);
  assert.equal(buttons[2].props['aria-pressed'], true);
  buttons[1].props.onClick(); assert.equal(selected, 2);
  state.actions = { ...state.actions, minimumBet: 100, min: 600, max: 700 };
  tree = View({ ...props(), room: state, amount: '600', setMultiplier() {} });
  buttons = nodes(tree).filter(node => node.type === 'button' && node.props['aria-pressed'] !== undefined);
  assert.deepEqual(buttons.map(button => button.props.disabled), [true, true, true, true]);
});
test('selected multiple follows the server minimum and sends the displayed total', async () => {
  const states = [], calls = []; let hook = 0;
  const Panel = compile('PokerPanel', 'PokerPanel', {
    useEffect() {}, useRef: value => ({ current: value }),
    useState: value => { const index = hook++; if (!(index in states)) states[index] = value; return [states[index], next => { states[index] = next; }]; },
    pokerApi: { action: (...args) => { calls.push(args); return Promise.resolve(null); } },
    newKey() {}, casinoErrorText() {}, leaveCardroom() {}, PokerTableView: 'Table',
  });
  const render = () => { hook = 0; return Panel({}); };
  render(); states[3] = { ...room(), actions: { ...room().actions, minimumBet: 100 } };
  let table = render(); table.props.setMultiplier(5); table = render();
  assert.equal(table.props.amount, '500');
  states[3] = { ...states[3], actions: { ...states[3].actions, minimumBet: 200 } };
  table = render(); assert.equal(table.props.amount, '1000');
  await table.props.act('raise'); assert.equal(calls[0][3], 1000);
});
test('next-set start waits for settlement and delegates to the server', () => {
  const state = { ...room(), phase: 'showdown', setComplete: true, settlementPending: true, settlements: [] }, calls = [];
  let tree = View({ ...props(), room: state, act: kind => calls.push(kind) });
  assert.match(text(nodes(tree).find(node => node.props.className === 'poker-table-heading')), /정산을 저장/);
  assert.equal(nodes(tree).find(node => node.type === 'button' && text(node).includes('새 세트')).props.disabled, true);
  state.settlementPending = false; tree = View({ ...props(), room: state, act: kind => calls.push(kind) });
  assert.match(text(nodes(tree).find(node => node.props.className === 'poker-table-heading')), /다음 세트 · 3라운드 · 참가 200냥/);
  const start = nodes(tree).find(node => node.type === 'button' && text(node).includes('새 세트')); assert.equal(start.props.disabled, false); start.props.onClick(); assert.deepEqual(calls, ['start']);
});
test('server split-pot awards are grouped per winner without turning refunds into wins', () => {
  const rows = pokerWinners([{ id: 'a', name: 'A', winner: true, prize: 40 }, { id: 'a', name: 'A', winner: true, prize: 20 }, { id: 'b', name: 'B', winner: true, prize: 50 }, { id: 'c', winner: false, prize: 0, refund: 20 }]);
  assert.deepEqual(rows.map(row => [row.id, row.prize]), [['a', 60], ['b', 50]]);
  assert.deepEqual(pokerWinners(), []);
});
test('own winnings remain visible after the temporary announcement', () => {
  const tree = View({ ...props(), room: { ...room(), phase: 'showdown', awards: [{ id: 'me', winner: true, prize: 120 }] } });
  const win = nodes(tree).find(node => node.props.className === 'poker-own-win'); assert.ok(win); assert.match(text(win), /120냥/);
});

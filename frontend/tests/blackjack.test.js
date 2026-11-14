import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { visibleRouletteRooms } from '../src/game/rouletteLobby.js';
import { requireBlackjackSoloRoom } from '../src/game/blackjackSoloRoom.js';
import { blackjackRoundMessage, blackjackSeatResult } from '../src/game/blackjackView.js';
import { i18n } from '../src/i18n.js';
import ko from '../src/i18n/locales/ko.js';
i18n.set('ko');

test('blackjack lobby reuses roulette search and public-first, population-descending order', () => {
  const rooms = [
    { id: 'a', name: '친구 블랙잭', hasPassword: true, count: 5 },
    { id: 'b', name: '공개 블랙잭', hasPassword: false, count: 2 },
    { id: 'c', name: '첫 블랙잭', hasPassword: false, count: 4 },
  ];
  assert.deepEqual(visibleRouletteRooms(rooms, '블랙잭').map((room) => room.id), ['c', 'b', 'a']);
  assert.deepEqual(visibleRouletteRooms(rooms, '친구').map((room) => room.id), ['a']);
});

test('blackjack interaction opens its own panel and cannot trigger slot tutorial', () => {
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  const casino = readFileSync(new URL('../src/components/CasinoPanel.jsx', import.meta.url), 'utf8');
  const blackjack = readFileSync(new URL('../src/components/BlackjackPanel.jsx', import.meta.url), 'utf8');
  const hud = readFileSync(new URL('../src/components/WorldHud.jsx', import.meta.url), 'utf8');
  assert.match(engine, /n\.kind === 'blackjack'.*api\.openBlackjack\(\)/);
  assert.match(casino, /state\.kind === 'blackjack'.*<BlackjackPanel/);
  assert.match(hud, /casino\.kind === 'blackjack' \? null/);
  assert.doesNotMatch(blackjack, /engine\?\.coinsChanged/,
    'casino chip wagers and payouts do not alter the global bell balance');
});

test('blackjack offers an immediate table with friends and keeps the blue card room readable', () => {
  const panel = readFileSync(new URL('../src/components/BlackjackPanel.jsx', import.meta.url), 'utf8');
  const style = readFileSync(new URL('../src/styles/blackjack.css', import.meta.url), 'utf8');
  const interior = readFileSync(new URL('../src/game/casinoInterior.js', import.meta.url), 'utf8');
  assert.match(panel, /t\('blackjackPlaySolo'\)/);
  assert.equal(ko.blackjackPlaySolo, '친구들과 바로 플레이');
  assert.match(panel, /blackjackApi\.create\('', null, true\)/);
  assert.doesNotMatch(panel, /seat\.bot && <em>AI<\/em>/);
  assert.match(style, /\.blackjack-panel \{ border-color: #79bddd; background:/);
  assert.match(style, /\.blackjack-seat \.blackjack-card b \{ color: inherit;/);
  assert.match(interior, /CASINO_BLACKJACK_MODEL = 'models\/crimson_blackjack_table\.glb'/);
});

test('solo blackjack rejects a room returned by an older backend without two AI seats', () => {
  const staleRoom = { roomId: 'old', phase: 'START', members: [{ playerId: 'me' }] };
  assert.throws(() => requireBlackjackSoloRoom(staleRoom), /친구가 함께할 방을 준비하지 못했어요/);
  const validRoom = { roomId: 'new', solo: true, members: [
    { playerId: 'me' }, { playerId: 'bot-2', bot: true }, { playerId: 'bot-3', bot: true },
  ] };
  assert.equal(requireBlackjackSoloRoom(validRoom), validRoom);
});

test('blackjack room creation replaces the search card instead of occupying a third card', () => {
  const panel = readFileSync(new URL('../src/components/BlackjackPanel.jsx', import.meta.url), 'utf8');
  assert.match(panel, /blackjack-browser-heading.*creatingRoom \? t\('casinoCreateRoom'\) : t\('casinoSearchRooms'\)/);
  assert.equal(ko.casinoCreateRoom, '방 만들기');
  assert.equal(ko.casinoSearchRooms, '방 검색');
  assert.match(panel, /creatingRoom \? <form className="blackjack-create"/);
  assert.match(panel, /creatingRoom \? t\('casinoRoomList'\) : t\('casinoCreateRoom'\)/);
  assert.equal(ko.casinoRoomList, '방 목록');
  assert.doesNotMatch(panel, /blackjack-lobby-side/);
});

test('blackjack table uses the holdem-style help drawer, scrolling game area and fixed actions', () => {
  const panel = readFileSync(new URL('../src/components/BlackjackPanel.jsx', import.meta.url), 'utf8');
  const style = readFileSync(new URL('../src/styles/blackjack.css', import.meta.url), 'utf8');
  assert.match(panel, /blackjack-help-toggle/);
  assert.match(panel, /blackjack-help-drawer/);
  assert.match(panel, /blackjack-game-content/);
  assert.match(panel, /blackjack-round-status/);
  assert.match(panel, /blackjack-seat-result/);
  assert.match(style, /\.blackjack-game-content, \.blackjack-lobby \{ flex: 1; min-height: 0; overflow-y: auto;/);
  assert.match(style, /\.blackjack-panel > \.blackjack-actions \{ flex-shrink: 0;/);
});

test('blackjack round copy uses net casino chip winnings and distinguishes refunds', () => {
  const me = 'me';
  const room = { phase: 'COMPLETE', me, members: [{ playerId: me, playing: true, wager: 100, payout: 250 }] };
  assert.equal(blackjackRoundMessage(room), '승리 · 150칩 획득');
  assert.deepEqual(blackjackSeatResult(room.members[0]), { kind: 'won', label: '승리 · +150칩' });
  room.members[0].payout = 100;
  assert.equal(blackjackRoundMessage(room), '무승부 · 100칩 반환');
  room.members[0].payout = 0;
  assert.equal(blackjackRoundMessage(room), '이번 판은 아쉽게 졌어요.');
  assert.deepEqual(blackjackSeatResult({ bot: true, wager: 100, payout: 200 }),
    { kind: 'won', label: '승리 · +100칩' });
  assert.equal(blackjackSeatResult({ wager: null, payout: null }), null);
  assert.equal(blackjackRoundMessage({ phase: 'COMPLETE', me, members: [{ playerId: me, playing: true, wager: 100, payout: 0, status: 'FORFEIT' }] }), '시간 초과로 이번 판을 포기했어요.');
  assert.deepEqual(blackjackSeatResult({ wager: 100, payout: 0, status: 'FORFEIT' }), { kind: 'lost', label: '시간 초과 · 포기' });
  assert.equal(blackjackRoundMessage({ phase: 'BETTING', playing: true, myWager: null }), '베팅 금액을 정해 주세요.');
  assert.equal(blackjackRoundMessage({ phase: 'BETTING', playing: true, myWager: 100 }), '베팅 완료 · 다른 참가자를 기다리는 중');
  assert.equal(blackjackRoundMessage({ phase: 'PLAYING', me, turnPlayerId: me }), '내 차례 · 카드를 더 받을지 선택해 주세요.');
  assert.equal(blackjackRoundMessage({ phase: 'COMPLETE', me, members: [{ playerId: me, playing: false }] }), '다음 판부터 참여할 수 있어요.');
});

test('casino card windows send a unique presence token and close it when the panel unmounts', () => {
  const blackjack = readFileSync(new URL('../src/components/BlackjackPanel.jsx', import.meta.url), 'utf8');
  const poker = readFileSync(new URL('../src/components/PokerPanel.jsx', import.meta.url), 'utf8');
  assert.match(blackjack, /blackjackApi\.state\(windowId\)/);
  assert.match(blackjack, /blackjackApi\.closeWindow\(windowId\)/);
  assert.match(poker, /pokerApi\.state\(current\.current\.id, windowId\)/);
  assert.match(poker, /pokerApi\.closeWindow\(current\.current\.id, windowId\)/);
});


test('legacy blackjack results retain their coin denomination until the next chip round', () => {
  const me = 'me';
  const seat = { playerId: me, playing: true, wager: 100, payout: 250 };
  const room = { phase: 'COMPLETE', currency: 'COIN', me, members: [seat] };
  assert.equal(blackjackRoundMessage(room), '승리 · 150벨 획득');
  assert.deepEqual(blackjackSeatResult(seat, '벨'), { kind: 'won', label: '승리 · +150벨' });
  seat.payout = 100;
  assert.equal(blackjackRoundMessage(room), '무승부 · 100벨 반환');
  assert.deepEqual(blackjackSeatResult(seat, '벨'), { kind: 'push', label: '무승부 · 100벨 반환' });
  room.currency = 'LOUNGE_CHIP';
  assert.equal(blackjackRoundMessage(room), '무승부 · 100칩 반환');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import en from '../src/i18n/locales/en.js';
import ko from '../src/i18n/locales/ko.js';

const HANGUL = /[가-힣]/;
const PREFIXES = ['casino', 'blackjack', 'roulette', 'poker', 'slot', 'coop', 'license', 'construction', 'result'];
const SCREENS = [
  'BlackjackPanel.jsx', 'RoulettePanel.jsx', 'RouletteFloorPanel.jsx', 'PokerPanel.jsx', 'PokerTableView.jsx', 'PokerLobby.jsx', 'PokerWinner.jsx', 'CasinoExchangeButton.jsx', 'PokerRoomChat.jsx', 'SlotMachinePanel.jsx',
  'CasinoExchange.jsx', 'CasinoTutorial.jsx', 'casinoLounge/CasinoLounge.jsx', 'casinoLounge/Dice3D.jsx', 'casinoLounge/ObsidianArt.jsx',
  'cardroom/LiveCards.jsx', 'CoopPanel.jsx', 'LicenseTestHud.jsx', 'ConstructionEntry.jsx', 'ConstructionHud.jsx',
  'ConstructionSoloPanel.jsx', 'ConstructionTutorial.jsx', 'ResultScreen.jsx',
];
// 카지노 · 미니게임 화면 글자만 만드는 작은 도움 파일
const HELPERS = [
  '../src/components/casinoSafety.js', '../src/components/casinoExchangeQuantity.js', '../src/game/blackjackView.js',
  '../src/game/blackjackSoloRoom.js', '../src/game/pokerSeatView.js', '../src/game/pokerRankExamples.js', '../src/game/casinoTutorial.js', '../src/game/coopTutorial.js',
];
const codeLines = (source) => source.split(/\r?\n/).map((line) => line.replace(/\/\*.*?\*\//g, '').replace(/(^|\s)\/\/.*$/, '')).filter((line) => !/^\s*(\*|\/\*\*|\{\/\*)/.test(line));

// Value: protects=카지노 · 미니게임 화면 번역 키가 ko/en 짝을 이루고 영어에 한글이 새지 않음; fails_when=키를 한쪽에만 넣거나 영어 값에 한국어를 남김; why_new=8단계 영문화; seam=locales; no_claim=번역 품질
test('casino and minigame translation keys stay paired and contain no Hangul', () => {
  const keys = Object.keys(en).filter((key) => PREFIXES.some((prefix) => key.startsWith(prefix)));
  assert.ok(keys.length >= 600, `expected broad casino/minigame coverage, got ${keys.length} keys`);
  for (const key of keys) {
    assert.equal(typeof ko[key], 'string', `missing Korean key: ${key}`);
    assert.doesNotMatch(en[key], HANGUL, `English key leaked Korean: ${key}`);
  }
  for (const key of Object.keys(ko).filter((k) => PREFIXES.some((prefix) => k.startsWith(prefix)))) {
    assert.equal(typeof en[key], 'string', `missing English key: ${key}`);
  }
});

// Value: protects=카지노 · 미니게임 화면 코드에 한국어 고정 문구가 다시 들어오지 않음 (주석은 괜찮음); fails_when=새 한국어 문구를 t() 없이 넣음; why_new=8단계 영문화; seam=컴포넌트 소스; no_claim=서버 · 엔진이 주는 내용
test('casino and minigame screens route fixed copy through i18n', async () => {
  for (const name of SCREENS) {
    const source = await readFile(new URL(`../src/components/${name}`, import.meta.url), 'utf8');
    assert.match(source, /useI18n\(\)/, `${name} uses useI18n`);
    assert.deepEqual(codeLines(source).filter((line) => HANGUL.test(line)), [], `${name} still has Korean outside comments`);
  }
  for (const path of HELPERS) {
    const source = await readFile(new URL(path, import.meta.url), 'utf8');
    assert.deepEqual(codeLines(source).filter((line) => HANGUL.test(line)), [], `${path} still has Korean outside comments`);
  }
});

const noHangul = (html, label) => assert.doesNotMatch(html, HANGUL, label);

// Value: protects=영어로 고르면 블랙잭 · 홀덤 · 슬롯 · 환전 · 라운지 · 공사 입구 고정 문구가 영어로 나오고 한국어는 예전 그대로; fails_when=화면 고정 문구가 한국어로 남거나 한국어 문구가 바뀜; why_new=8단계 영문화; seam=SSR render (useUi 없는 화면); no_claim=클릭 흐름 · 서버가 주는 내용
test('casino and minigame screens render English without Korean leakage', async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    const [{ i18n }, blackjack, poker, chat, slot, exchange, lounge, cards, floor, entry, tutorial, view] = await Promise.all([
      '/src/i18n.js', '/src/components/BlackjackPanel.jsx', '/src/components/PokerPanel.jsx', '/src/components/PokerRoomChat.jsx',
      '/src/components/SlotMachinePanel.jsx', '/src/components/CasinoExchange.jsx', '/src/components/casinoLounge/CasinoLounge.jsx',
      '/src/components/cardroom/LiveCards.jsx', '/src/components/RouletteFloorPanel.jsx', '/src/components/ConstructionEntry.jsx',
      '/src/game/coopTutorial.js', '/src/game/blackjackView.js',
    ].map((path) => vite.ssrLoadModule(path)));
    const before = i18n.get();
    const h = React.createElement;
    const slotState = { kind: 'slot', phase: 'IDLE', loading: false, balanceVerified: true, chipBalance: 120, wager: 10, jackpot: 1000, reels: [7, 7, 7] };
    const round = { id: 'r1', game: 'sicbo', visible: { dice: [1, 2, 4] }, net: 10, wagerTotal: 10, payoutTotal: 20, balanceAfter: 110, settlement: [{ target: 'small', wager: 10, payout: 20, net: 10 }], bets: [] };
    const betProps = { bets: [], onBet() {}, disabled: true };
    const screens = () => ({
      blackjack: renderToStaticMarkup(h(blackjack.default, { engine: null })),
      poker: renderToStaticMarkup(h(poker.default, { engine: null })),
      chat: renderToStaticMarkup(h(chat.default, { room: { id: 1, me: 1, chat: [] } })),
      slot: renderToStaticMarkup(h(slot.SlotMachineView, { state: slotState, engine: null, onTutorial() {} })),
      exchange: renderToStaticMarkup(h(exchange.default, { engine: null, player: { id: 1 } })),
      lobby: renderToStaticMarkup(h(lounge.CasinoLobby, { snapshot: {}, onChoose() {} })),
      result: renderToStaticMarkup(h(lounge.ResultPanel, { round, onRepeat() {}, onNew() {}, onOther() {}, onExit() {} })),
      recent: renderToStaticMarkup(h(lounge.RecentResults, { rounds: [] })),
      sicbo: renderToStaticMarkup(h(lounge.SicBoTable, { round: null, ...betProps })),
      baccarat: renderToStaticMarkup(h(lounge.BaccaratTable, { round: null, ...betProps })),
      seat: renderToStaticMarkup(h(cards.VacantSeat, { position: 2 })),
      chip: renderToStaticMarkup(h(cards.CardroomChip, { amount: 5 })),
      wheel: renderToStaticMarkup(h(floor.SharedRouletteWheel, { state: {} })),
      entry: renderToStaticMarkup(h(entry.default, { engine: null })),
    });
    try {
      i18n.set('en');
      const english = screens();
      for (const [name, html] of Object.entries(english)) noHangul(html, `${name} leaked Korean`);
      assert.match(english.blackjack, /Loading blackjack\.\.\./);
      assert.match(english.poker, /Texas Hold(&#x27;|')em/);
      assert.match(english.poker, /Loading tables…/);
      assert.match(english.chat, /class="poker-chat-toggle"[^>]*>Chat\s*</);
      assert.match(english.slot, /777 Slot Machine/);
      assert.match(english.slot, /Spin for 10 chips/);
      assert.match(english.exchange, /Loading exchange info…/);
      assert.match(english.lobby, /Pick today(&#x27;|')s table\./);
      assert.match(english.lobby, /Sic Bo/);
      assert.match(english.result, /Balance after/);
      assert.match(english.result, /1 · 2 · 4 = 7 \/ Small · Odd/);
      assert.match(english.recent, /Start your first round\./);
      assert.match(english.baccarat, /Banker/);
      assert.match(english.seat, /Empty seat 3/);
      assert.match(english.chip, /Casino chips/);
      assert.match(english.wheel, /shared by everyone in the casino/);
      assert.match(english.entry, /How do you want to build\?/);
      assert.equal(tutorial.constructionLesson({ skillGame: true, status: 'WAITING' }).hint, "It's fine to start alone.");
      assert.equal(view.blackjackSeatResult({ wager: 10, payout: 20 }).label, 'Win · +10 chips');

      i18n.set('ko');
      const korean = screens();
      assert.match(korean.blackjack, /블랙잭 정보를 불러오는 중\.\.\./);
      assert.match(korean.poker, /텍사스 홀덤/);
      assert.match(korean.poker, /테이블을 불러오는 중…/);
      assert.match(korean.chat, /class="poker-chat-toggle"[^>]*>방 채팅\s*</);
      assert.match(korean.slot, /777 슬롯머신/);
      assert.match(korean.slot, /10칩으로 돌리기/);
      assert.match(korean.exchange, /환전 정보를 불러오는 중…/);
      assert.match(korean.lobby, /오늘의 테이블을 골라요\./);
      assert.match(korean.lobby, /식보/);
      assert.match(korean.result, /정산 후 잔액/);
      assert.match(korean.result, /1 · 2 · 4 = 7 \/ 소 · 홀/);
      assert.match(korean.recent, /첫 경기를 시작해 보세요\./);
      assert.match(korean.baccarat, /뱅커/);
      assert.match(korean.seat, /3번 빈 좌석/);
      assert.match(korean.chip, /카지노 칩/);
      assert.match(korean.wheel, /카지노의 모든 주민과 함께 돌아가는 30칸 룰렛/);
      assert.match(korean.entry, /어떻게 지을까요\?/);
      assert.equal(tutorial.constructionLesson({ skillGame: true, status: 'WAITING' }).hint, '혼자 시작해도 괜찮아요.');
      assert.equal(view.blackjackSeatResult({ wager: 10, payout: 20 }).label, '승리 · +10칩');
    } finally { i18n.set(before); }
  } finally { await vite.close(); }
});

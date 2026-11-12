import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import CasinoLounge from '../../src/components/casinoLounge/CasinoLounge.jsx';
import RouletteFloorPanel from '../../src/components/RouletteFloorPanel.jsx';
import SlotMachinePanel from '../../src/components/SlotMachinePanel.jsx';
import BlackjackPanel from '../../src/components/BlackjackPanel.jsx';
import PokerPanel from '../../src/components/PokerPanel.jsx';
import RoulettePanel from '../../src/components/RoulettePanel.jsx';
import ShopPanel from '../../src/components/ShopPanel.jsx';
import CasinoTutorial from '../../src/components/CasinoTutorial.jsx';
import { ui } from '../../src/game/ui.js';
import '../../src/styles/style.css';
import '../../src/styles/casino-controls.css';

const fixtureParams = new URLSearchParams(location.search);
const snapshot = { wallet: { balance: fixtureParams.has('lowBalance') ? (fixtureParams.has('exchangeTest') ? 50 : 5) : 10000 }, history: {}, activeRound: null, lastRound: null };
const exchangeWallet={coinBalance:200000000,chipBalance:snapshot.wallet.balance};
const localResponses = new Map([
  ['GET /api/v1/me', { player: { id: 'fixture-player' } }],
  ['GET /api/v1/auth/csrf', { headerName: 'X-Fixture-CSRF', token: 'local-only' }],
  ['POST /api/v1/casino/lounge/enter', snapshot],
  ['GET /api/v1/casino/poker/me', null],
  ['GET /api/v1/casino/poker/rooms', { items: [{ id: 'fixture-poker', name: '로컬 검토 테이블', count: 2, phase: 'waiting' }] }],
  ['GET /api/v1/casino/blackjack/me', null],
  ['GET /api/v1/casino/blackjack/rooms', { items: [{ id: 'fixture-blackjack', name: '로컬 검토 테이블', count: 2, phase: 'WAITING' }] }],
  ['POST /api/v1/casino/blackjack/window/close', null],
  ['GET /api/v1/casino/chips', fixtureParams.has('exchangeTest')?exchangeWallet:{ coinBalance: 200000000, chipBalance: 10500 }],
]);
const settledCommands = new Map();
window.casinoFixture = { requests: [], commands: [], blocked: [], api: 'All API responses are local fixture data. Unknown requests are blocked. No backend writes.' };
const originalFetch = window.fetch.bind(window);
window.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url, location.href);
  if (!url.pathname.startsWith('/api/')) return originalFetch(input, init);
  const key = `${init.method || input.method || 'GET'} ${url.pathname}`;
  window.casinoFixture.requests.push(key);
  if(key==='POST /api/v1/casino/chips/exchange'&&fixtureParams.has('exchangeTest')){
    const {direction,quantity}=JSON.parse(init.body);await new Promise(resolve=>{window.casinoFixture.releaseExchange=resolve});
    exchangeWallet.chipBalance+=direction==='BUY'?quantity:-quantity;exchangeWallet.coinBalance+=direction==='BUY'?-quantity*100:quantity*100;snapshot.wallet.balance=exchangeWallet.chipBalance;
    return new Response(JSON.stringify(exchangeWallet),{status:200,headers:{'Content-Type':'application/json'}});
  }
  if (key === 'POST /api/v1/casino/lounge/enter' && fixtureParams.has('connectionError')) return new Response(JSON.stringify({ message: '서버에 연결할 수 없어요.' }), { status: 503, headers: { 'Content-Type': 'application/json' } });
  if (key === 'POST /api/v1/casino/lounge/rounds') {
    const requestKey = new Headers(init.headers).get('Idempotency-Key');
    window.casinoFixture.commands.push({ key: requestKey, player: new Headers(init.headers).get('X-Lounge-Player-ID') });
    if (settledCommands.has(requestKey)) return new Response(JSON.stringify(settledCommands.get(requestKey)), { status: 200, headers: { 'Content-Type': 'application/json' } });
    const { game, bets } = JSON.parse(init.body);
    const wagerTotal = bets.reduce((sum, bet) => sum + bet.amount, 0);
    snapshot.wallet.balance -= wagerTotal;
    snapshot.lastRound = { id: 'fixture-round', game, state: 'SETTLED', bets, wagerTotal, payoutTotal: 0, net: -wagerTotal, balanceAfter: snapshot.wallet.balance, visible: { number: 0, dice: [1, 2, 3], playerCards: [0, 1], bankerCards: [13, 14], dealerCards: [13, 14] }, settlement: bets.map(bet => ({ target: bet.target, wager: bet.amount, payout: 0, net: -bet.amount })) };
    settledCommands.set(requestKey, structuredClone(snapshot));
    if (fixtureParams.has('retry') && window.casinoFixture.commands.length === 1) return new Response(JSON.stringify({ message: '응답을 다시 확인해 주세요.' }), { status: 503, headers: { 'Content-Type': 'application/json' } });
    return new Response(JSON.stringify(snapshot), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  if (key === 'POST /api/v1/casino/chips/exchange') {
    const { direction, quantity } = JSON.parse(init.body);
    const wallet = localResponses.get('GET /api/v1/casino/chips');
    if (!['BUY', 'SELL'].includes(direction) || !Number.isSafeInteger(quantity) || quantity < 1
      || (direction === 'BUY' ? wallet.coinBalance < quantity * 100 : wallet.chipBalance < quantity)) {
      return new Response(JSON.stringify({ code: 'INVALID_EXCHANGE', message: '교환 잔액과 수량을 확인해 주세요.' }), { status: 422 });
    }
    wallet.coinBalance += (direction === 'BUY' ? -1 : 1) * quantity * 100;
    wallet.chipBalance += (direction === 'BUY' ? 1 : -1) * quantity;
    return new Response(JSON.stringify(wallet), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  if (!localResponses.has(key)) {
    window.casinoFixture.blocked.push(key);
    return new Response(JSON.stringify({ code: 'FIXTURE_BLOCKED', message: '로컬 검토 화면에서는 서버 변경을 차단합니다.' }), { status: 409 });
  }
  return new Response(JSON.stringify(localResponses.get(key)), { status: 200, headers: { 'Content-Type': 'application/json' } });
};

const panel = new URLSearchParams(location.search).get('panel') || 'lounge';
const now = Date.now();
const states = {
  floor: { floor: true, kind: 'roulette', phase: 'BETTING', roundNo: 12, receivedAt: now, serverNow: new Date(now).toISOString(), bettingClosesAt: new Date(now + 600000).toISOString(), mySeatNo: 1, chipBalance: 1000, members: [], recentResults: [{ roundNo: 11, multiplier: 3 }] },
  slot: { kind: 'slot', phase: 'IDLE', balanceVerified: true, chipBalance: 1000, wager: 10, jackpot: 1000, reels: [7, 7, 7] },
  roulette: { kind: 'roulette', lobby: true, rooms: [{ id: 'fixture-roulette', name: '로컬 친구방', count: 2, phase: 'START', roundNo: 1 }] },
};
ui.set({ casino: states[panel] || null, shop: panel === 'exchange' ? { kind: 'casinochips' } : null, player: { id: 'fixture-player', coins: 10000 } });
const engine = { closeCasino() {}, closeShop() {}, standRoulette() {}, marketWallet() {} };
const panels = { lounge: CasinoLounge, floor: RouletteFloorPanel, slot: SlotMachinePanel, blackjack: BlackjackPanel, poker: PokerPanel, roulette: RoulettePanel };
function Fixture() {
  const [tutorial, setTutorial] = useState(null);
  const Component = panels[panel];
  return <>
    <aside data-fixture-label>LOCAL FIXTURE · 실제 컴포넌트 · API는 로컬 응답 · 서버 변경 차단</aside>
    {Component && <Component engine={engine} onTutorial={setTutorial} />}
    {panel === 'exchange' && <ShopPanel engine={engine} />}
    {panel === 'tutorial' && <CasinoTutorial initialGame="roulette-floor" onClose={() => {}} />}
    {panel === 'market' && <CasinoTutorial content={{ id: 'market', title: '일반 시장', lines: ['일반 시장 안내입니다. 카지노 색상과 버튼 모양을 적용하지 않습니다.'] }} onClose={() => {}} />}
    {tutorial && <CasinoTutorial initialGame={tutorial} onClose={() => setTutorial(null)} />}
    <style>{`body{background:#121815} [data-fixture-label]{position:fixed;left:8px;bottom:4px;z-index:999999;font:11px Arial,sans-serif;color:#fff;background:#000b;padding:3px 6px;pointer-events:none}`}</style>
  </>;
}
createRoot(document.getElementById('root')).render(<Fixture />);

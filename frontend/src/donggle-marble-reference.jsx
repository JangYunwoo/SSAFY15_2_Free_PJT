// 동글마블 미리보기 (donggle-marble-reference.html): 서버가 주는 것과 같은 모양의 예시 상태로 실제 화면 컴포넌트를 띄운다.
//  ?view=icon 은 라운지 타일 그림(public/assets/casino-obsidian/marble-icon.png)을 다시 찍을 때 쓴다 — 724×724 로 캡처.
import React, { useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { MarbleLobby, MarbleWaiting } from './components/marble/MarbleLobby.jsx';
import MarbleTable from './components/marble/MarbleTable.jsx';
import MarblePanel from './components/MarblePanel.jsx';
import { createBoardScene } from './components/marble/boardScene.js';
import './styles/style.css';
import './styles/casino-controls.css';
import './styles/poker.css';
import './styles/casino-obsidian.css';
import './styles/cardroom.css';
import './styles/cardroom-premium.css';
import './styles/poker-friends.css';
import './styles/marble.css';

const view = new URLSearchParams(location.search).get('view') || 'buy';
const currency = new URLSearchParams(location.search).get('currency') === 'LOUNGE_CHIP' ? 'LOUNGE_CHIP' : 'COIN';
const config = { minPlayers: 2, maxPlayers: 4, minRounds: 5, maxRounds: 30, defaultRounds: 15, roundOptions: [5, 10, 15, 20, 30], minStake: 1000, maxStake: 100000, stakeStep: 1000, defaultStake: 5000, stakeOptions: [1000, 3000, 5000, 10000], secondsPerRound: 15, rollMs: 4500 };
const NAMES = ['현민', '동글이', '서울쥐', '냥냥'];
const land = (group, name) => ({ kind: 'land', name, group, price: 600 + 200 * group });
const special = (kind, name) => ({ kind, name, group: -1, price: 0 });
const TILES = [special('start', '출발'), land(0, '망원'), land(0, '연남'), land(1, '성수'), special('rest', '한강 쉼터'), land(1, '서울숲'), special('event', '이벤트'), land(2, '익선'),
  special('jackpot', '잭팟'), land(2, '북촌'), land(3, '한남'), land(3, '이태원'), special('vault', '금고 적립'), land(4, '청담'), special('event', '이벤트'), land(4, '압구정')];
const OWNED = { 1: [0, 1], 2: [0, 2], 3: [1, 0], 5: [1, 1], 7: [2, 0], 9: [2, 2], 10: [3, 1], 13: [3, 0], 15: [1, 2] };
const board = TILES.map((t, i) => { const [owner, level] = OWNED[i] || [-1, 0]; return { ...t, owner, level, deposit: owner < 0 ? 0 : t.price * [1, 1.5, 2.5][level], toll: owner < 0 ? 0 : t.price / 5 * 2 ** level, baseToll: t.price / 5, monopoly: false, stealTried: false }; });
const seats = NAMES.map((name, n) => ({ id: `p${n}`, name, ready: n !== 2, host: n === 0, present: n !== 3, look: null }));
const base = { id: 'room', name: '금요일 동글마블', revision: 1, you: 'p0', host: 'p0', capacity: 4, rounds: 15, stake: 5000, currency, settingsVersion: 1, config, now: 0, receivedAt: Date.now(), coinBalance: 12400, chipBalance: 12400, seats };

function game(phase, patch = {}) {
  const fever = view === 'fever';
  const players = NAMES.map((name, n) => ({ id: `p${n}`, name, cash: [2300, 1900, 3400, 4100][n], estate: [2400, 5500, 3500, 3200][n], total: 0, pos: [11, 5, 9, 14][n], dice: [[2, 4, 5], [1, 1, 3], [6, 6, 2], [3, 3, 4]][n],
    steals: [2, 1, 2, 0][n], defense: [1, 0, 1, 1][n], tollPass: n === 2, bankrupt: false, present: n !== 3, chosen: n === 1, look: null }));
  players.forEach((p) => { p.total = p.cash + p.estate; });
  return { id: 'g1', currency, round: fever ? 13 : 7, rounds: 15, phase, deadline: 8000, fever, feverIn: fever ? 0 : 6, vault: 300, stake: 5000, order: [2, 3, 0, 1], jackpotPercent: 25, jackpotCap: 500, vaultFee: 100, stealPercent: 30,
    board, players, steals: [], me: 0, choice: null, needsChoice: false,
    log: [['buy', '동글이님이 서울숲을(를) 800냥에 샀어요'], ['toll', '냥냥님이 현민님에게 통행료 240냥'], ['steal', '서울쥐님이 동글이님의 성수 강탈에 실패했어요 · 비용 320냥'], ['jackpot', '냥냥님 잭팟! 공동 금고에서 500냥']].map(([kind, text], k) => ({ seq: k + 1, round: 6, kind, text })),
    ...patch };
}
const offers = {
  buy: { tile: 11, kind: 'buy', owner: -1, price: 1200, toll: 0, stealCost: 0, canSteal: false, stealValue: 0, level: 0, monopoly: false, fever: false, pass: false },
  toll: { tile: 15, kind: 'toll', owner: 1, price: 0, toll: 1120, stealCost: 1820, canSteal: true, stealValue: 3500, level: 2, monopoly: false, fever: false, pass: false },
};
const rooms = { lobby: null, waiting: { ...base, phase: 'waiting' },
  buy: { ...base, phase: 'playing', game: game('choice', { offer: offers.buy, needsChoice: true }) },
  toll: { ...base, phase: 'playing', game: game('choice', { offer: offers.toll, needsChoice: true, players: undefined }) },
  defense: { ...base, phase: 'playing', game: game('defense', { offer: { ...offers.buy, kind: 'none', tile: 4 }, defenseAsk: { attacker: 2, tile: 2, percent: 30, defendedPercent: 15 } }) },
  fever: { ...base, phase: 'playing', game: game('roll', { offer: offers.buy, deadline: 4500 }) },
  result: { ...base, phase: 'finished', game: game('finished', { offer: offers.buy, highlights: [{ seq: 9, round: 12, kind: 'steal', text: '현민님이 동글이님의 압구정 강탈에 성공했어요 · 비용 1,820냥' }] }) },
};
if (currency === 'LOUNGE_CHIP') for (const room of Object.values(rooms)) {
  for (const entry of [...(room?.game?.log || []), ...(room?.game?.highlights || [])]) entry.text = entry.text.replace(/([\d,]+)냥/g, '$1칩');
}
for (const key of ['toll']) rooms[key].game.players = game('choice').players.map((p, n) => (n === 0 ? { ...p, pos: 15 } : p));
if (rooms.result) rooms.result.game.players.forEach((p, n) => { p.payout = [7400, 6100, 4500, 2000][n]; p.net = p.payout - 5000; p.rank = n + 1; });

function Icon() {
  const host = useRef(null);
  useEffect(() => {
    const scene = createBoardScene(host.current, { board: TILES, players: NAMES.map(() => ({ look: null })) });
    scene.update({ lots: board, pawns: [11, 5, 9, 14].map((pos) => ({ pos, bankrupt: false })), vault: 300, stake: 5000 });
    return () => scene.dispose();
  }, []);
  return <div ref={host} style={{ width: 724, height: 724 }} />;
}

const room = rooms[view];
const noop = () => {};
// ?view=panel: 실제 창(서버 연결 포함) 그대로 — 서버가 없으면 오류 줄만 보인다
createRoot(document.getElementById('root')).render(view === 'icon' ? <Icon /> : view === 'panel' ? <div id="hud" style={{ position: 'fixed', inset: 0 }}><MarblePanel /></div> : <div id="hud" style={{ position: 'fixed', inset: 0 }}>
  <section className="poker-panel casino-enamel-ui cardroom-panel poker-friends marble-panel" role="dialog" aria-label="동글마블 미리보기">
    <header className="poker-header"><div><small>CRIMSON CASINO · BOARD ROOM</small><h2>동글마블</h2></div><div className="poker-header-buttons"><span className="marble-wallet">보유 12,400{currency === 'LOUNGE_CHIP' ? '칩' : '냥'}</span><button type="button">? 도움말</button><button type="button" className="poker-close" aria-label="닫기">×</button></div></header>
    {!room ? <MarbleLobby rooms={[{ id: 'a', name: '금요일 동글마블', count: 2, capacity: 4, rounds: 15, stake: 5000, playing: false }, { id: 'b', name: '고수만', count: 3, capacity: 3, rounds: 30, stake: 10000, playing: true }]} config={config} busy={false} loading={false} onCreate={noop} onJoin={noop} />
      : room.phase === 'waiting' ? <MarbleWaiting room={room} busy={false} act={noop} onLeave={noop} />
        : <MarbleTable room={room} busy={false} act={noop} onCloseResult={noop} />}
  </section></div>);

// 홀덤 테이블 좌석 배치를 백엔드 없이 보는 로컬 픽스처.
// /tests/fixtures/poker-table-preview.html?players=6&phase=playing (waiting · playing · showdown)
import React from 'react';
import { createRoot } from 'react-dom/client';
import PokerPanel from '../../src/components/PokerPanel.jsx';
import '../../src/styles/style.css';

const params = new URLSearchParams(location.search);
const count = Math.min(6, Math.max(1, Number(params.get('players')) || 6));
const phase = params.get('phase') || 'playing';
const names = ['나', '민지', '도윤', 'AI 루나', '서준', '하린'];
const holes = [[12, 25], [9, 30], [50, 4], [24, 36], [7, 19], [38, 0]];
const actions = ['call', 'raise', 'fold', 'check', 'call', 'bigblind'];
const players = names.slice(0, count).map((name, index) => ({
  id: `p${index}`, name, bot: name.startsWith('AI'), dealer: index === 2 % count, inHand: phase !== 'waiting',
  cards: phase === 'waiting' ? [] : index === 0 || phase === 'showdown' ? holes[index] : [],
  folded: phase !== 'waiting' && actions[index] === 'fold', left: false,
  chips: 1000 - index * 120, bet: phase === 'playing' ? [40, 80, 0, 40, 40, 20][index] : 0,
  lastAction: phase === 'waiting' ? null : actions[index], actionAmount: [40, 80, 0, 0, 40, 20][index],
  showdownHand: phase === 'showdown' && actions[index] !== 'fold' ? { name: index === 0 ? '투 페어' : '원 페어', detail: index === 0 ? 'A · K' : 'Q' } : null,
}));
const room = {
  id: 'preview', name: '로컬 미리보기 홀덤', hand: 4, revision: 1, phase, street: 'turn', solo: false, host: 'p0', me: 'p0',
  turn: phase === 'playing' ? (count > 1 ? 'p1' : 'p0') : null, seconds: 25, pot: 420, board: phase === 'waiting' ? [] : [11, 37, 14, 3],
  players, chipBalance: 10500, message: '민지님의 차례예요.', chat: [],
  myHand: phase === 'waiting' ? null : { name: '투 페어', detail: 'A · K', complete: true, cards: [12, 25, 11, 37, 14] },
  actions: { own: false, check: false, call: 40, min: 120, max: 1000, canRaise: false, allin: false },
  awards: phase === 'showdown' ? [{ id: 'p0', name: '나', winner: true, prize: 420, pots: ['메인 팟'], hand: '투 페어', refund: 0 }] : [],
};
const responses = { 'GET /api/v1/casino/poker/me': room, 'GET /api/v1/casino/poker/rooms/preview': room, 'GET /api/v1/me': { player: { id: 'p0' } } };
window.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url, location.href);
  const key = `${init.method || 'GET'} ${url.pathname}`;
  if (key in responses) return new Response(JSON.stringify(responses[key]), { status: 200, headers: { 'Content-Type': 'application/json' } });
  return new Response(JSON.stringify({ message: '미리보기에서는 서버 요청을 막아요.' }), { status: 409, headers: { 'Content-Type': 'application/json' } });
};
createRoot(document.getElementById('root')).render(<>
  <PokerPanel engine={{ closeCasino() {} }} onBackToGames={() => {}} />
  <style>{'body{background:#121815}'}</style>
</>);

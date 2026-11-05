// 멀티 블랙잭 테이블 좌석 배치를 백엔드 없이 보는 로컬 픽스처.
// /tests/fixtures/blackjack-table-preview.html?players=6&phase=PLAYING
import React from 'react';
import { createRoot } from 'react-dom/client';
import BlackjackPanel from '../../src/components/BlackjackPanel.jsx';
import '../../src/styles/style.css';

const params = new URLSearchParams(location.search);
const count = Math.min(6, Math.max(1, Number(params.get('players')) || 6));
const phase = params.get('phase') || 'PLAYING';
const names = ['나', '민지', '도윤', 'AI 루나', '서준', '하린'];
const hands = [[12, 21], [9, 30, 2], [50, 4], [24, 36], [7, 19, 27], [38, 0]];
const total = (cards) => {
  let sum = 0, aces = 0;
  for (const card of cards) { const rank = card % 13; sum += rank === 12 ? 11 : Math.min(rank + 2, 10); if (rank === 12) aces++; }
  while (sum > 21 && aces-- > 0) sum -= 10;
  return sum;
};
const dealt = phase !== 'START' && phase !== 'BETTING';
const members = names.slice(0, count).map((nickname, index) => {
  const cards = dealt ? hands[index] : [];
  const sum = dealt ? total(cards) : null;
  const wager = phase === 'START' ? null : 100 * (index + 1);
  return {
    playerId: `p${index}`, nickname, host: index === 0, bot: nickname.startsWith('AI'), playing: true,
    cards, cardCount: cards.length, total: sum, wager,
    status: !dealt ? 'WAITING' : sum > 21 ? 'BUST' : index === 1 ? 'PLAYING' : 'STAND',
    payout: phase === 'COMPLETE' ? (index % 3 === 0 ? wager * 2 : index % 3 === 1 ? 0 : wager) : null,
  };
});
const room = {
  roomId: 'preview', roomName: '로컬 미리보기 테이블', roundNo: 7, phase, solo: false, host: true, playing: true,
  me: 'p0', turnPlayerId: phase === 'PLAYING' ? (count > 1 ? 'p1' : 'p0') : null,
  deadlineAt: new Date(Date.now() + 600000).toISOString(), currency: 'CHIP', chipBalance: 10500, minWager: 10,
  myWager: members[0].wager, myStatus: members[0].status,
  dealerCards: dealt ? (phase === 'COMPLETE' ? [11, 18, 3] : [11, null]) : [], dealerCardCount: dealt ? (phase === 'COMPLETE' ? 3 : 2) : 0,
  dealerTotal: dealt ? (phase === 'COMPLETE' ? 20 : 10) : null, members,
};
const responses = { 'GET /api/v1/casino/blackjack/me': room, 'GET /api/v1/me': { player: { id: 'p0' } }, 'POST /api/v1/casino/blackjack/window/close': null };
window.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url, location.href);
  const key = `${init.method || 'GET'} ${url.pathname}`;
  if (key in responses) return new Response(JSON.stringify(responses[key]), { status: 200, headers: { 'Content-Type': 'application/json' } });
  return new Response(JSON.stringify({ message: '미리보기에서는 서버 요청을 막아요.' }), { status: 409, headers: { 'Content-Type': 'application/json' } });
};
createRoot(document.getElementById('root')).render(<>
  <BlackjackPanel engine={{ closeCasino() {} }} onBackToGames={() => {}} />
  <style>{'body{background:#121815}'}</style>
</>);

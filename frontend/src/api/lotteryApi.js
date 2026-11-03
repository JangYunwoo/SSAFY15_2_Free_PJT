// ============================================================
//  동글서울 은행 로또 API (회원만) — backend lottery/LotteryController
//  가격·당첨 여부는 서버가 정함. 여기서 보내는 건 회차 번호와 고른 번호 4개뿐
// ============================================================
import { call } from './v1.js';

export const lotteryApi = {
  // GET /lottery → { rules, serverTime, current: { roundNo, drawAt, seedHash, sales, carryover, firstPrize, ticketCount, myTickets }, last: {...} | null,
  //   unclaimed: { total, tickets: [{ roundNo, rank, prize }] } }
  status: () => call('GET', '/lottery'),
  // POST /lottery/tickets { roundNo, numbers } + Idempotency-Key → 201 { ticketId, roundNo, numbers, price, myTicketCount, coinBalance }
  //  INSUFFICIENT_COIN(422) · TICKET_LIMIT(409) · ROUND_CLOSED(409) · INVALID_NUMBERS(400)
  buy: (roundNo, numbers, key) => call('POST', '/lottery/tickets', { roundNo, numbers }, key),
  // POST /lottery/claims + Idempotency-Key → 201 { claimed, rounds, coinBalance } · 받을 게 없으면 NOTHING_TO_CLAIM(409)
  claim: (key) => call('POST', '/lottery/claims', null, key),
};

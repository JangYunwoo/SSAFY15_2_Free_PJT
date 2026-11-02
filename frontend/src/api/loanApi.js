// ============================================================
//  동글서울 은행 대출 API (회원만) — backend loan/LoanController
//  이자·기한·한도는 서버가 정함. 여기서 보내는 건 무엇을 얼마나 빌리고 갚을지뿐
// ============================================================
import { call } from './v1.js';

export const loanApi = {
  // GET /loans → { rules, serverTime, overdue, loans: [{ loanId, kind, propertyName, principalLeft, interestLeft, owed, status, dueAt, forecloseAt, ... }], collateral: [{ propertyId, name, price, outstanding, cashLimit }] }
  status: () => call('GET', '/loans'),
  // POST /loans/mortgage { parcelId, loanAmount } → 201 { propertyId, spaceId, price, coinBalance, loan }
  mortgage: (parcelId, loanAmount, key) => call('POST', '/loans/mortgage', { parcelId, loanAmount }, key),
  // POST /loans/mortgage-home { roof, wall, loanAmount } → 201 { propertyId, spaceId, price, coinBalance, homeSite, look, placement: null, loan } (배치형 단독주택)
  mortgageHome: (look, loanAmount, key) => call('POST', '/loans/mortgage-home', { roof: look.roof, wall: look.wall, loanAmount }, key),
  // POST /loans/cash { propertyId, amount } → 201 { loan, coinBalance }
  cash: (propertyId, amount, key) => call('POST', '/loans/cash', { propertyId, amount }, key),
  // POST /loans/{id}/repayments { amount } → 201 { paid, interestPaid, principalPaid, coinBalance, loan }
  repay: (loanId, amount, key) => call('POST', `/loans/${encodeURIComponent(loanId)}/repayments`, { amount }, key),
};

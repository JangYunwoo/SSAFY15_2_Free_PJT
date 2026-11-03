// ============================================================
//  동글서울 은행 대출 (회원) — 대출·이자·압류는 서버가 정본
//  - 빌리기·갚기는 응답을 못 받으면 같은 키로 다시 보내 두 번 빌리거나 갚지 않게 (택시·집 구매와 같은 방식)
// ============================================================
import { loanApi } from '../api/loanApi.js';
import { newKey } from '../api/v1.js';

const MESSAGES = {
  INSUFFICIENT_COIN: '냥이 모자라요',
  LOAN_LIMIT: '빌릴 수 있는 한도를 넘었어요',
  LOAN_OVERDUE: '연체 중인 대출을 먼저 갚아야 해요',
  TOO_MANY_LOANS: '대출은 동시에 3건까지예요',
  LOAN_CLOSED: '이미 끝난 대출이에요',
  INVALID_AMOUNT: '금액을 다시 확인해 주세요',
  PROPERTY_NOT_FOUND: '담보로 쓸 집을 찾을 수 없어요',
  ALREADY_OWNED: '이미 가진 집이에요',
  PARCEL_SOLD: '다른 주민이 먼저 산 집이에요',
  PARCEL_NOT_FOR_SALE: '지금은 팔지 않는 집이에요',
  HOME_LIMIT_REACHED: '단독주택은 한 사람당 한 채만 가질 수 있어요',
  PROPERTY_LIMIT_REACHED: '부동산은 5개까지 가질 수 있어요',
  INVALID_HOME_LOOK: '고를 수 없는 색이에요',
};

export class Loans {
  constructor(api = loanApi) {
    this.api = api;
    this.pending = new Map(); // 같은 요청 → 같은 키
  }

  load() { return this.api.status(); }

  async send(req, fn, fallback) {
    if (!this.pending.has(req)) this.pending.set(req, newKey());
    try {
      const r = await fn(this.pending.get(req));
      this.pending.delete(req);
      return { ok: true, ...r };
    } catch (e) {
      if (e.status) this.pending.delete(req); // 서버가 답한 거절은 다시 보내도 같음
      const limit = e.details?.limit;
      const message = (MESSAGES[e.code] && (limit !== undefined ? `${MESSAGES[e.code]} (최대 ${limit}냥)` : MESSAGES[e.code])) || e.message || fallback;
      return { ok: false, code: e.code, message, coinBalance: e.details?.coinBalance };
    }
  }

  mortgage(parcelId, loanAmount) { return this.send(`m:${parcelId}:${loanAmount}`, (k) => this.api.mortgage(parcelId, loanAmount, k), '대출을 받지 못했어요'); }
  mortgageHome(look, loanAmount) { return this.send(`mh:${look.roof}:${look.wall}:${loanAmount}`, (k) => this.api.mortgageHome(look, loanAmount, k), '대출을 받지 못했어요'); }
  cash(propertyId, amount) { return this.send(`c:${propertyId}:${amount}`, (k) => this.api.cash(propertyId, amount, k), '대출을 받지 못했어요'); }
  repay(loanId, amount) { return this.send(`r:${loanId}:${amount}`, (k) => this.api.repay(loanId, amount, k), '갚지 못했어요'); }
}

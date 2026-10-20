// ============================================================
//  서울섬 은행 로또 (회원) — 회차·표·추첨 결과는 서버가 정본
//  - 구매는 응답을 못 받으면 같은 키로 다시 보내 두 번 빠지지 않게 (택시·집 구매와 같은 방식)
//  - 공정성: 추첨 전에 seed 의 SHA-256 만 공개 → 추첨 뒤 seed 로 당첨 번호를 다시 계산해 볼 수 있음
// ============================================================
import { lotteryApi } from '../api/lotteryApi.js';
import { newKey } from '../api/v1.js';

export class Lottery {
  constructor(api = lotteryApi) {
    this.api = api;
    this.pending = null;
  }

  load() { return this.api.status(); }

  async buy(roundNo, numbers) {
    const req = `${roundNo}:${[...numbers].sort((a, b) => a - b).join(',')}`;
    if (this.pending?.req !== req) this.pending = { req, key: newKey() };
    try {
      const r = await this.api.buy(roundNo, numbers, this.pending.key);
      this.pending = null;
      return { ok: true, ...r };
    } catch (e) {
      if (e.status) this.pending = null; // 서버가 답한 거절은 다시 보내도 같음
      const message = {
        INSUFFICIENT_COIN: '벨이 모자라요',
        TICKET_LIMIT: '이번 회차는 다 샀어요 (5장까지)',
        ROUND_CLOSED: '이번 회차 판매가 끝났어요. 다음 회차로 다시 골라 주세요',
        INVALID_NUMBERS: '1~20 중 서로 다른 번호 4개를 골라 주세요',
      }[e.code] || e.message || '로또를 사지 못했어요';
      return { ok: false, code: e.code, message, coinBalance: e.details?.coinBalance };
    }
  }
}

// 1~max 중 서로 다른 n개 (자동 고르기)
export function quickPick(n = 4, max = 20) {
  const all = Array.from({ length: max }, (_, i) => i + 1);
  for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [all[i], all[j]] = [all[j], all[i]]; }
  return all.slice(0, n).sort((a, b) => a - b);
}

// 브라우저에서 seed 로 당첨 번호 다시 계산 (서버 LotteryRules.winningNumbers 와 같은 방법)
export async function verifySeed(seed, n = 4, max = 20) {
  const enc = new TextEncoder(), hex = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const set = new Set();
  for (let i = 0; set.size < n; i++) set.add((parseInt((await hex(`${seed}:${i}`)).slice(0, 8), 16) % max) + 1);
  return { hash: await hex(seed), numbers: [...set].sort((a, b) => a - b) };
}

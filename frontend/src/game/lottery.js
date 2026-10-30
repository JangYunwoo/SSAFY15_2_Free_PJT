// ============================================================
//  동글스울 은행 로또 (회원) — 회차·표·추첨 결과는 서버가 정본
//  - 구매는 응답을 못 받으면 같은 키로 다시 보내 두 번 빠지지 않게 (택시·집 구매와 같은 방식)
//  - 공정성: 추첨 전에 seed 의 SHA-256 만 공개 → 추첨 뒤 seed 로 1등 표(팔린 표 중 몇 번째)를 다시 계산해 볼 수 있음
//  - 당첨금은 추첨 때 바로 들어오지 않고 은행 창구에서 받기 (claim)
// ============================================================
import { lotteryApi } from '../api/lotteryApi.js';
import { newKey } from '../api/v1.js';
import { sha256Hex } from '../lib/secureCrypto.js';

export class Lottery {
  constructor(api = lotteryApi) {
    this.api = api;
    this.pending = null;
  }

  load() { return this.api.status(); }

  // 은행 창구: 안 받은 당첨금 받기 (응답을 못 받으면 같은 키로 다시 → 두 번 들어오지 않음)
  async claim() {
    this.claimKey ||= newKey();
    try {
      const r = await this.api.claim(this.claimKey);
      this.claimKey = null;
      return { ok: true, ...r };
    } catch (e) {
      if (e.status) this.claimKey = null;
      return { ok: false, code: e.code, message: e.code === 'NOTHING_TO_CLAIM' ? '받을 당첨금이 없어요' : e.message || '당첨금을 받지 못했어요' };
    }
  }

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
        INSUFFICIENT_COIN: '냥이 모자라요',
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

// 브라우저에서 seed 로 다시 계산 (서버 LotteryRules 와 같은 방법)
//  - 표가 팔린 회차: 1등 표 순번 = SHA-256("seed:pick") 앞 8자리 % 팔린 표 수 (pickIndex)
//  - 아무도 안 산 회차: 당첨 번호 = SHA-256("seed:i") 로 뽑은 번호 (winningNumbers)
export async function verifySeed(seed, n = 4, max = 20, ticketCount = 0) {
  const enc = new TextEncoder(), hex = (s) => sha256Hex(enc.encode(s));
  const hash = await hex(seed);
  if (ticketCount > 0) return { hash, pickedIndex: parseInt((await hex(`${seed}:pick`)).slice(0, 8), 16) % ticketCount };
  const set = new Set();
  for (let i = 0; set.size < n; i++) set.add((parseInt((await hex(`${seed}:${i}`)).slice(0, 8), 16) % max) + 1);
  return { hash, numbers: [...set].sort((a, b) => a - b) };
}

// 안 받은 당첨금 축하 알림 한 줄: "🎉 로또 12회 1등 당첨! 동글스울 은행에 가서 4,000냥을 받아 가세요"
export function unclaimedText(unclaimed) {
  const t = unclaimed?.tickets || [];
  if (!t.length || !(unclaimed.total > 0)) return null;
  const rounds = [...new Set(t.map((x) => x.roundNo))];
  const best = Math.min(...t.map((x) => x.rank || 9));
  const what = rounds.length === 1 ? `로또 ${rounds[0]}회 ${best}등 당첨!` : `로또 ${rounds.length}개 회차 당첨!`;
  return `🎉 ${what} 동글스울 은행에 가서 ${unclaimed.total.toLocaleString()}냥을 받아 가세요`;
}

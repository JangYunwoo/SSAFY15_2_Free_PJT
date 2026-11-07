// ============================================================
//  카지노 참여 (로드맵 11단계: 콘텐츠 참여 적극성)
//
//  카드의 casino 성향으로 나눈다:
//    never      절대 안 함
//    rarely     체험만 — 7일에 한 번, 1판
//    sometimes  가끔 — 하루 한 번, 2판
//    often      적극적 — 하루 두 번, 3판
//  서버 규칙: 칩 1개 = 100냥, 슬롯 한 판 = 칩 10개 (CasinoChipService · CasinoSlotService).
//  한 판 칩만 사서 돌리고, 남은 칩은 바로 냥으로 바꾼다 (잃어도 정해진 판 수만큼만).
//  지갑이 넉넉하고(5000냥 이상) 오늘 지출 한도가 남았을 때만. 하는 동안은 카지노 안(shop:casino)이라 섬에서 사라진다.
// ============================================================

const CHIP = 100, WAGER = 10;
const DAY = 24 * 60 * 60_000;
export const CASINO_TIERS = Object.freeze({
  never: null,
  rarely: { everyMs: 7 * DAY, perDay: 1, spins: 1 },
  sometimes: { everyMs: DAY, perDay: 1, spins: 2 },
  often: { everyMs: DAY / 2, perDay: 2, spins: 3 },
});

export class Casino {
  constructor({ card, api, now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), rng = Math.random, log = () => {},
    coins = () => null, budget = null }) {
    Object.assign(this, { card, api, now, sleep, rng, log, coins, budget });
    this.tier = CASINO_TIERS[card.casino ?? 'rarely'] ?? null;
    this.lastAt = 0;
    this.today = { day: null, n: 0 };
  }

  candidate() {
    if (!this.tier) return null;
    const now = this.now();
    const day = new Date(now).toDateString();
    if (this.today.day === day && this.today.n >= this.tier.perDay) return null;
    if (now - this.lastAt < this.tier.everyMs) return null;
    const coins = Number(this.coins());
    const cost = this.tier.spins * WAGER * CHIP;
    if (!(coins >= 5000) || (this.budget && !this.budget.canSpend(cost))) return null;
    return { id: 'casino', about: `카지노 슬롯 ${this.tier.spins}판 (${cost}냥까지만)` };
  }

  async session(life) {
    const w = life.wander;
    const spins = this.tier?.spins ?? 1;
    this.lastAt = this.now();
    const day = new Date(this.lastAt).toDateString();
    this.today = this.today.day === day ? { day, n: this.today.n + 1 } : { day, n: 1 };
    const prevPlace = w.place;
    w.place = 'shop:casino';
    life.shown?.('casino');
    let won = 0, played = 0;
    try {
      const buy = await this.api('POST', '/api/v1/casino/chips/exchange', { direction: 'BUY', quantity: spins * WAGER }, { idem: true });
      if (!buy?.ok) return { ok: false, failure: buy?.status === 422 ? 'INSUFFICIENT_COIN' : 'CONTENT_LOCKED', summary: `카지노 칩 사기 실패 (${buy?.json?.code ?? buy?.status})`, count: 0 };
      for (let i = 0; i < spins; i++) {
        await this.sleep(3000 + this.rng() * 4000);
        const r = await this.api('POST', '/api/v1/casino/slots/spins', undefined, { idem: true });
        if (!r?.ok) break;
        played++;
        won += Number(r.json?.payout ?? r.json?.spin?.payout) || 0;
      }
      const chips = await this.api('GET', '/api/v1/casino/chips').catch(() => null);
      const left = Number(chips?.json?.balance ?? chips?.json?.chips ?? chips?.json?.quantity) || 0;
      if (left > 0) await this.api('POST', '/api/v1/casino/chips/exchange', { direction: 'SELL', quantity: left }, { idem: true });
      const net = (left - spins * WAGER) * CHIP;
      this.log(`🎰 카지노 ${played}판 · 당첨 칩 ${won} · 결과 ${net >= 0 ? '+' : ''}${net}냥`);
      return { summary: `카지노 슬롯 ${played}판 (${net >= 0 ? '+' : ''}${net}냥)`, count: played, coins: net };
    } finally {
      w.place = prevPlace === 'shop:casino' ? 'world' : prevPlace;
    }
  }
}

// AI 에이전트 큰 결정 (7단계): 집·차·대출/상환 후보를 AI가 고르고 기존 게임 API가 최종 검사한다.
import { randomUUID } from 'node:crypto';
import { failureCodeOf } from './telemetry.mjs';
import { WANTS_HOME } from './planner.mjs';

const CHECK_MS = 15 * 60_000;

export class Goals {
  constructor({ card, api, log = () => {}, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), stopped = () => false, tracker = null, locks = null, planner = null, context = () => ({}), budget = null }) {
    Object.assign(this, { card, api, log, sleep, stopped, tracker, locks, planner, context, budget });
  }

  async start() {
    while (!this.stopped()) {
      await this.check().catch((e) => this.log(`큰 결정 확인 실패: ${e.message}`));
      await this.sleep(CHECK_MS);
    }
  }

  async read() {
    const [vehicles, properties, loans, customization, catalog] = await Promise.all([
      this.api('GET', '/api/v1/vehicle-models').catch(() => null),
      this.api('GET', '/api/v1/properties').catch(() => null),
      this.api('GET', '/api/v1/loans').catch(() => null),
      this.api('GET', '/api/v1/me/customization').catch(() => null),
      this.api('GET', '/api/v1/customization/items').catch(() => null),
    ]);
    const coin = Number(vehicles?.json?.coinBalance ?? customization?.json?.coins ?? properties?.json?.items?.[0]?.requirements?.coinBalance) || 0;
    return { coin, vehicles: vehicles?.json?.models ?? [], properties: properties?.json?.items ?? [], loans: loans?.json?.loans ?? [],
      customization: customization?.json ?? {}, catalog: Array.isArray(catalog?.json) ? catalog.json : [] };
  }

  /** 메인스토리(7단계)가 요구하는 큰 결정: 꿈과 상관없이 집 사기 · 대출 · 상환 · 꾸미기 후보를 만든다 */
  storyActions(state) { return this.actions(state, { story: true }); }

  actions(state, { story = false } = {}) {
    const out = [];
    // 목표끼리 돈 겹침 (6단계): 저축 목표가 묶은 돈은 옷 · 가구 같은 작은 소비에 쓰지 않는다
    const spendable = this.planner ? this.planner.spendable(state.coin) : state.coin;
    const active = state.loans.find((x) => ['ACTIVE', 'OVERDUE'].includes(x.status) && Number(x.owed) > 0);
    if (active && state.coin >= 100) {
      const amount = Math.max(1, Math.min(Number(active.owed), Math.floor(state.coin * 0.25)));
      out.push({ id: 'repay_loan', about: `대출 ${amount}냥 갚기`, run: () => this.write(`/api/v1/loans/${active.loanId}/repayments`, { amount }) });
    }
    const affordableCars = state.vehicles.filter((x) => !x.owned && !x.starter && Number(x.price) > 0 && Number(x.price) <= state.coin * 0.7)
      .sort((a, b) => Number(b.price) - Number(a.price));
    if (affordableCars.length && /차|레이싱|슈퍼카/.test(this.card.wish || '')) {
      const car = affordableCars[0];
      out.push({ id: 'buy_car', price: Number(car.price), dedupe: `buy_car:${car.modelCode}`, about: `${car.name ?? car.modelCode} 차종 ${car.price}냥에 사기`, run: () => this.write(`/api/v1/me/vehicle-models/${encodeURIComponent(car.modelCode)}/purchase`) });
    }
    const homes = state.properties.filter((x) => x.status === 'AVAILABLE' && !((x.requirements?.blockers) || []).some((b) => b !== 'INSUFFICIENT_COIN'))
      .sort((a, b) => Number(a.price) - Number(b.price));
    if (homes.length && (story || WANTS_HOME.test(this.card.wish || ''))) {
      const home = homes[0];
      if (story && state.coin >= Number(home.price) * 0.2 && state.coin < Number(home.price)) {
        // 스토리 "대출 끼고 첫 집": 계약금만 있으면 대출로
        const loanAmount = Math.ceil(Number(home.price) - state.coin * 0.7);
        out.push({ id: 'mortgage_home', dedupe: `mortgage_home:${home.parcelId}`, about: `${home.name} 집을 위해 ${loanAmount}냥 대출받기`, run: () => this.write('/api/v1/loans/mortgage', { parcelId: home.parcelId, loanAmount }) });
      }
      if (Number(home.price) <= state.coin * 0.85) {
        out.push({ id: 'buy_home', price: Number(home.price), dedupe: `buy_home:${home.parcelId}`, about: `${home.name} 집 ${home.price}냥에 사기`, run: () => this.write(`/api/v1/property-parcels/${home.parcelId}/purchase`) });
      } else if (state.coin >= Number(home.price) * 0.2) {
        const loanAmount = Math.ceil(Number(home.price) - state.coin * 0.7);
        out.push({ id: 'mortgage_home', dedupe: `mortgage_home:${home.parcelId}`, about: `${home.name} 집을 위해 ${loanAmount}냥 대출받기`, run: () => this.write('/api/v1/loans/mortgage', { parcelId: home.parcelId, loanAmount }) });
      }
    }
    const inventory = state.customization?.inventory ?? {};
    const equipped = state.customization?.equipped ?? {};
    const wearables = state.catalog.filter((item) => item.slot && item.kind !== 'furniture' && !item.reward
      && !inventory[item.id] && equipped[item.slot] !== item.id && Number(item.price) > 0 && Number(item.price) <= spendable * 0.15);
    if (wearables.length) {
      const item = wearables[Math.floor(((Number(this.card.talk) || 50) / 101) * wearables.length) % wearables.length];
      out.push({ id: 'buy_style', price: Number(item.price), dedupe: `buy_style:${item.id}`, about: `${item.name ?? item.id} 사서 입기`, run: async () => {
        const bought = await this.write('/api/v1/me/customization/purchases', { itemId: item.id, count: 1 });
        return bought?.ok ? this.write('/api/v1/me/customization/equipment', { slot: item.slot, itemId: item.id }, 'PUT') : bought;
      } });
    }
    const furniture = state.catalog.filter((item) => item.kind === 'furniture' && !item.reward
      && Number(item.price) > 0 && Number(item.price) <= spendable * 0.1);
    const house = Array.isArray(state.customization?.house) ? state.customization.house : [];
    if (furniture.length && house.length < 6) {
      const item = furniture[house.length % furniture.length];
      const positions = [[-2, -2], [0, -2], [2, -2], [-2, 1], [0, 1], [2, 1]];
      out.push({ id: 'decorate_home', about: `${item.name ?? item.id} 가구 놓기`, run: async () => {
        const bought = await this.write('/api/v1/me/customization/purchases', { itemId: item.id, count: 1 });
        if (!bought?.ok) return bought;
        const [x, z] = positions[house.length];
        return this.write('/api/v1/me/customization/house', { items: [...house, { itemId: item.id, x, z, rot: 0 }], revision: state.customization.revision ?? 0 }, 'PUT');
      } });
    }
    return out;
  }

  async write(path, body, method = 'POST') { return this.api(method, path, body, { idem: true, key: randomUUID() }); }

  async check() {
    const state = await this.read();
    await this.budget?.refresh();
    if (this.planner) {
      const ctx = this.context() ?? {};
      const synced = await this.planner.sync({ coins: state.coin, homes: state.properties, models: state.vehicles, act: ctx.act ?? null,
        dailyIncome: ctx.dailyIncome ?? null }).catch(() => null);
      if (synced?.changed) this.log(`목표 다시 계획: ${synced.changed}개 가지 바뀜`);
    }
    // 8단계 경제 한도: 오늘 쓸 수 있는 돈 · 큰 구매 횟수 안에서만
    const actions = this.actions(state).filter((a) => !this.budget || (this.budget.canSpend(a.price ?? 0)
      && (!['buy_home', 'buy_car', 'mortgage_home'].includes(a.id) || this.budget.canBigPurchase())));
    if (!actions.length) return null;
    const planned = this.planner?.preferredAction();
    const preferred = (planned && actions.find((x) => x.id === planned))
      ?? (WANTS_HOME.test(this.card.wish || '') ? actions.find((x) => x.id.includes('home')) : actions.find((x) => x.id === 'buy_car'));
    const rule = preferred ?? actions[0];
    const d = await this.api('POST', '/api/v1/agent/decide', {
      candidates: actions.map((x) => ({ id: x.id, about: x.about })), rulePick: rule.id, ruleWhy: `${this.card.wish} 목표와 현재 ${state.coin}냥을 고려`,
      state: { coins: state.coin, activeLoans: state.loans.filter((x) => ['ACTIVE', 'OVERDUE'].includes(x.status)).length },
      persona: { summary: this.card.summary, speech: this.card.speech, risk: this.card.risk, saving: this.card.saving, likes: this.card.likes, wish: this.card.wish },
      importance: 'high', // 집 · 차 · 대출: 줄을 서서라도 AI 판단
    }).catch(() => null);
    const action = actions.find((x) => x.id === d?.json?.pick) ?? rule;
    // 지갑을 생활 루프(농사 씨앗 · 분양)가 쓰는 중이면 이번엔 건너뛴다 (같은 돈을 두 곳에서 쓰지 않게)
    if (this.locks && !this.locks.acquire('wallet', 'goals')) { this.log('큰 결정: 지갑 사용 중이라 다음에'); return null; }
    try { return await this.runAction(action, d); } finally { this.locks?.release('wallet', 'goals'); }
  }

  async runAction(action, d) {
    const tracked = this.tracker?.begin(action.id, { source: 'goal', dedupeKey: action.dedupe ?? null, background: true }) ?? null;
    if (tracked) this.tracker.start(tracked);
    const result = await action.run().catch(() => null);
    const summary = result?.ok ? `${action.about} 성공` : `${action.about} 실패 (${result?.json?.code ?? result?.status ?? 'network'})`;
    if (tracked) {
      if (result?.ok) this.tracker.done(tracked, { detail: summary });
      else this.tracker.fail(tracked, failureCodeOf(result), summary);
    }
    if (!result?.ok) await this.planner?.recordFailure(action.id, failureCodeOf(result), summary);
    if (result?.ok && action.id === 'buy_style') this.onLook?.(tracked?.key ?? null); // 11단계: 재접속 없이 바로 보이게
    await this.api('POST', '/api/v1/agent/journal', { kind: 'did', activity: action.id, coins: result?.ok ? -Number(result.json?.price ?? result.json?.paid ?? 0) : 0, count: 1, summary }).catch(() => null);
    if (d?.json?.id) await this.api('POST', `/api/v1/agent/decisions/${d.json.id}/result`, { result: summary }).catch(() => null);
    this.log(`큰 결정: ${summary}`);
    if (result?.ok) this.onDone?.(action.id, summary);
    return { action: action.id, result };
  }
}

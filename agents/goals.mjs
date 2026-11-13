// AI 에이전트 큰 결정 (7단계): 집·차·대출/상환 후보를 AI가 고르고 기존 게임 API가 최종 검사한다.
import { randomUUID } from 'node:crypto';
import { failureCodeOf } from './telemetry.mjs';
import { WANTS_HOME } from './planner.mjs';
import { chooseCar, chooseHome, cooled, FURNITURE_SPOTS, furnitureLimit, nextFurniture, OUTFIT_SETS, outfitFor } from './lifestyle.mjs';

const CHECK_MS = 15 * 60_000;

export class Goals {
  constructor({ card, api, log = () => {}, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), stopped = () => false, tracker = null, locks = null, planner = null, context = () => ({}), budget = null }) {
    Object.assign(this, { card, api, log, sleep, stopped, tracker, locks, planner, context, budget });
    this.lastBig = {};      // 15단계: 종류별 마지막 큰 구매 시각 (집 · 차) — 3일은 같은 종류를 다시 사지 않는다
    this.outfits = null;    // 저장한 코디 세트 [{ id, name }]
    this.wornSet = null;
    this.wornAt = -Infinity;
    this.now = () => Date.now();
  }

  /** 15단계: 활동이 바뀌면 그 활동에 맞는 코디 세트로 갈아입는다 (30분에 한 번까지) */
  async dress(activity, place) {
    if (!this.outfits?.length || this.now() - this.wornAt < 30 * 60_000) return null;
    const name = outfitFor(activity, place);
    const set = this.outfits.find((o) => o.name === name);
    if (!set || this.wornSet === name) return null;
    const r = await this.api('POST', `/api/v1/me/customization/outfits/${set.id}/wear`, undefined, { idem: true, key: randomUUID() }).catch(() => null);
    if (!r?.ok) return null;
    this.wornSet = name; this.wornAt = this.now();
    this.onLook?.(null);
    this.log(`옷 갈아입음: ${name}`);
    return name;
  }

  /** 저장해 둔 코디 세트 읽기 (재시작 뒤, 새로 만들지는 않는다) */
  async loadOutfits() {
    const list = await this.api('GET', '/api/v1/me/customization/outfits').catch(() => null);
    if (!list?.ok) return null;
    const have = Array.isArray(list.json) ? list.json : Array.isArray(list.json?.items) ? list.json.items : [];
    this.outfits = have.filter((o) => o.id && o.name).map((o) => ({ id: o.id, name: o.name }));
    return this.outfits;
  }

  /** 옷을 새로 사면 지금 차림을 다음 코디 세트로 저장한다 (평상복 → 작업복 → 외출복, 3벌까지) */
  async saveOutfit() {
    const list = await this.api('GET', '/api/v1/me/customization/outfits').catch(() => null);
    const have = [...(Array.isArray(list?.json) ? list.json : Array.isArray(list?.json?.items) ? list.json.items : [])];
    const name = OUTFIT_SETS.find((n) => !have.some((o) => o.name === n));
    if (name) {
      const r = await this.api('POST', '/api/v1/me/customization/outfits', { name }).catch(() => null);
      if (r?.ok) have.push({ id: r.json?.id, name });
    }
    this.outfits = have.filter((o) => o.id && o.name).map((o) => ({ id: o.id, name: o.name }));
    return name ?? null;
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
    // 15단계: 최종 목표 등급 · 중간 차 · 취향으로 고른다 (모두 같은 최고가 차로 몰리지 않게)
    const dailyIncome = Number(this.context?.()?.dailyIncome) || 0;
    const carPick = cooled(this.lastBig.car, this.now()) ? chooseCar({ models: state.vehicles, card: this.card, coin: state.coin, dailyIncome }) : null;
    if (carPick && !this.carsInPerson) {
      const car = carPick.car;
      out.push({ id: 'buy_car', kind: 'car', price: Number(car.price), dedupe: `buy_car:${car.modelCode}`,
        about: `${car.name ?? car.modelCode} 차종 ${car.price}냥에 사기 (${carPick.stage === 'final' ? '최종 목표' : '중간 차'} · ${carPick.reason})`,
        run: () => this.write(`/api/v1/me/vehicle-models/${encodeURIComponent(car.modelCode)}/purchase`) });
    }
    // 15단계: 가장 싼 집을 바로 사지 않는다 — 프로필 종류 · 가격대에서 취향대로, 계약금 · 상환 가능성을 보고
    // 2026-11-07 생활 동선 2: 직접 섬에 집을 세우는 에이전트(home.mjs)는 여기서 필지 집을 따로 사지 않는다 (메인스토리 첫 집 단계만 예외)
    const homePick = (story || (!this.homesInPerson && (WANTS_HOME.test(this.card.wish || '') || this.card.profile?.homeGoal))) && cooled(this.lastBig.home, this.now())
      ? chooseHome({ homes: state.properties, card: this.card, coin: state.coin, dailyIncome, story }) : null;
    if (homePick?.mode === 'buy') {
      const home = homePick.home;
      out.push({ id: 'buy_home', kind: 'home', price: Number(home.price), dedupe: `buy_home:${home.parcelId}`, about: `${home.name} 집 ${home.price}냥에 사기 (${homePick.reason})`,
        run: () => this.write(`/api/v1/property-parcels/${home.parcelId}/purchase`) });
    } else if (homePick?.mode === 'mortgage') {
      const home = homePick.home;
      out.push({ id: 'mortgage_home', kind: 'home', dedupe: `mortgage_home:${home.parcelId}`, about: `${home.name} 집을 위해 ${homePick.loanAmount}냥 대출받기 (${homePick.reason})`,
        run: () => this.write('/api/v1/loans/mortgage', { parcelId: home.parcelId, loanAmount: homePick.loanAmount }) });
    } else if (homePick) this.homePlan = homePick; // 모으는 중: 관리자 · 대화 소재
    const inventory = state.customization?.inventory ?? {};
    const equipped = state.customization?.equipped ?? {};
    const wearables = state.catalog.filter((item) => item.slot && item.kind !== 'furniture' && !item.reward
      && !inventory[item.id] && equipped[item.slot] !== item.id && Number(item.price) > 0 && Number(item.price) <= spendable * (this.hasType('FASHIONISTA') ? 0.35 : 0.15));
    // 작업지시 2번: 옷 · 얼굴 · 머리도 가게에 들어가서 산다 (shopping.mjs boutique · clinic · salon). shopsInPerson 이면 원격 구매 안 함 (메인스토리 단계만 예외)
    if (wearables.length && !(this.shopsInPerson && !story)) {
      const item = wearables[Math.floor(((Number(this.card.talk) || 50) / 101) * wearables.length) % wearables.length];
      out.push({ id: 'buy_style', price: Number(item.price), dedupe: `buy_style:${item.id}`, about: `${item.name ?? item.id} 사서 입기`, run: async () => {
        const bought = await this.write('/api/v1/me/customization/purchases', { itemId: item.id, count: 1 });
        const worn = bought?.ok ? await this.write('/api/v1/me/customization/equipment', { slot: item.slot, itemId: item.id }, 'PUT') : bought;
        if (worn?.ok) await this.saveOutfit().catch(() => null); // 15단계: 새 차림을 코디 세트로
        return worn;
      } });
    }
    const house = Array.isArray(state.customization?.house) ? state.customization.house : [];
    // 2026-11-07 생활 동선: 가구는 가구점 안에 실제로 들어가서 산다 (shopping.mjs). shopsInPerson 이면 여기서 몰래 사지 않는다 (메인스토리 꾸미기 단계만 예외)
    const nextItem = !(this.shopsInPerson && !story) && house.length < furnitureLimit(this.card) ? nextFurniture(state.catalog, house, this.card, spendable) : null; // 15단계: 취향 순서대로
    if (nextItem) {
      const item = nextItem;
      const positions = FURNITURE_SPOTS;
      out.push({ id: 'decorate_home', about: `${item.name ?? item.id} 가구 놓기`, run: async () => {
        const bought = await this.write('/api/v1/me/customization/purchases', { itemId: item.id, count: 1 });
        if (!bought?.ok) return bought;
        const [x, z] = positions[house.length];
        return this.write('/api/v1/me/customization/house', { items: [...house, { itemId: item.id, x, z, rot: 0 }], revision: state.customization.revision ?? 0 }, 'PUT');
      } });
    }
    return out;
  }

  hasType(type) { return Array.isArray(this.card.goalTypes) && this.card.goalTypes.includes(type); }

  async write(path, body, method = 'POST') { return this.api(method, path, body, { idem: true, key: randomUUID() }); }

  async check() {
    // 5단계 AI 집 마련 실험 중(hold): 큰 결정(집 · 차 · 대출 · 옷 · 가구)이 지갑을 쓰지 않는다 — AI 구매와 섞이지 않게.
    // 목표 나무 올리기 · 서버 판정(PUT/GET /api/v1/agent/goals)은 돈을 쓰지 않으므로 보류 중에도 한다 (2026-11-12: 실험을 처음부터
    // 보류 상태로 켜면 목표 기록이 아예 안 생겨 관리자 화면이 "저장된 목표 상태: 기록 없음" 이었다)
    const held = this.hold?.() === true;
    const state = await this.read();
    if (!held) await this.budget?.refresh();
    if (this.planner) {
      const ctx = this.context() ?? {};
      const synced = await this.planner.sync({ coins: state.coin, homes: state.properties, models: state.vehicles, act: ctx.act ?? null,
        dailyIncome: ctx.dailyIncome ?? null }).catch(() => null);
      if (synced?.changed) this.log(`목표 다시 계획: ${synced.changed}개 가지 바뀜`);
    }
    if (held) { this.log('큰 결정: AI 집 마련 실험 중이라 쉼 (목표 판정만)'); return null; }
    // 8단계 경제 한도: 오늘 쓸 수 있는 돈 · 큰 구매 횟수 안에서만
    const actions = this.actions(state).filter((a) => !this.budget || (this.budget.canSpend(a.price ?? 0)
      && (!['buy_home', 'buy_car', 'mortgage_home'].includes(a.id) || this.budget.canBigPurchase())));
    if (!actions.length) return null;
    const planned = this.planner?.preferredAction();
    // 2026-11-07 목표 종류: 패셔니스타는 옷, 가구 욕심은 가구를 먼저
    const byType = (this.hasType('FASHIONISTA') && actions.find((x) => x.id === 'buy_style')) || (this.hasType('FURNITURE') && actions.find((x) => x.id === 'decorate_home')) || null;
    const preferred = (planned && actions.find((x) => x.id === planned)) ?? byType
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
    if (result?.ok && action.kind) this.lastBig[action.kind] = this.now(); // 큰 구매 직후 같은 종류는 쉼
    if (result?.ok && action.id === 'buy_style') this.onLook?.(tracked?.key ?? null); // 11단계: 재접속 없이 바로 보이게
    await this.api('POST', '/api/v1/agent/journal', { kind: 'did', activity: action.id, coins: result?.ok ? -Number(result.json?.price ?? result.json?.paid ?? 0) : 0, count: 1, summary }).catch(() => null);
    if (d?.json?.id) await this.api('POST', `/api/v1/agent/decisions/${d.json.id}/result`, { result: summary }).catch(() => null);
    this.log(`큰 결정: ${summary}`);
    if (result?.ok) this.onDone?.(action.id, summary);
    return { action: action.id, result };
  }
}

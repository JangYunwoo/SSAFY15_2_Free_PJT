import { createHash } from 'node:crypto';
import { chooseCar } from './lifestyle.mjs';

export class Showroom {
  constructor({ api, card, now = () => Date.now(), hasCar = () => false, onBought = () => {}, budget = null }) {
    Object.assign(this, { api, card, now, hasCar, onBought, budget });
    this.checked = -Infinity; this.next = 0; this.choice = null;
  }
  async refresh() {
    if (this.now() - this.checked < 60_000) return;
    this.checked = this.now(); this.choice = null;
    if (this.hasCar() || this.now() < this.next) return;
    const profile = await this.api('GET', '/api/v1/agent/driving/profile').catch(() => null);
    if (!profile?.ok || !profile.json?.licensed) return;
    const catalog = await this.api('GET', '/api/v1/agent/showroom').catch(() => null);
    if (!catalog?.ok || !Array.isArray(catalog.json?.models)) return;
    const models = catalog.json.models.filter((m) => !m.starter && m.modelCode !== 'racing-f1' && Number(m.price) > 0);
    this.choice = models.find((m) => m.owned) ?? chooseCar({ models, coin: Number(catalog.json.coinBalance) || 0,
      card: { ...this.card, profile: { ...this.card.profile, carGoal: this.card.profile?.carGoal?.final !== 'none' && this.card.profile?.carGoal ? this.card.profile.carGoal : { final: 'practical', intermediate: true } } } })?.car ?? null;
  }
  candidate() { return this.choice && !this.hasCar() && this.now() >= this.next ? { id: 'car_shop', about: `자동차 매장에서 ${this.choice.name ?? this.choice.modelCode} 구매하기` } : null; }
  async session(life) {
    const choice = this.choice;
    if (!choice || this.hasCar()) return { skipped: true, summary: '구매할 차량 없음' };
    this.next = this.now() + 10 * 60_000;
    if (!(await life.travelAndWait({ x: 57.5775, z: -87.8 }, 'shop:cardealer'))) return { ok: false, failure: 'TRAVEL_FAILED', summary: '자동차 매장 이동 실패' };
    life.wander.driving = false; life.wander.carOff = true;
    await life.syncPlace?.();
    if (life.stopped || life.isPassenger?.()) return { ok: false, failure: 'TRAVEL_FAILED', summary: '자동차 구매 중단' };
    await this.budget?.refresh(true);
    if (this.budget && (!this.budget.canSpend(choice.owned ? 0 : Number(choice.price)) || !this.budget.canBigPurchase()))
      return { skipped: true, summary: '차량 구매 예산이 회복되면 다시 방문해요' };
    const key = createHash('sha256').update(`showroom:${this.card.loginId}:${choice.modelCode}`).digest('hex').slice(0, 32);
    const r = await this.api('POST', `/api/v1/agent/showroom/${encodeURIComponent(choice.modelCode)}/purchase`, undefined, { idem: true, key }).catch(() => null);
    // 다른 에이전트가 먼저 산 차 (차 한 종류는 한 명만): 바로 다른 차를 다시 고른다
    if (r?.json?.code === 'SHOWROOM_TAKEN') { this.choice = null; this.checked = -Infinity; this.next = this.now(); return { skipped: true, summary: `${choice.name ?? choice.modelCode} 는 다른 주민이 먼저 샀어요` }; }
    if (!r?.ok || !r.json?.active || !r.json.vehicleAssetId) return { ok: false, failure: r?.json?.code ?? 'NETWORK', summary: '자동차 구매·선택 확인 실패' };
    const current = await this.api('GET', '/api/v1/agent/lifestyle').catch(() => null);
    if (!current?.ok || current.json?.activeVehicleId !== r.json.vehicleAssetId || current.json?.activeDrawnVehicleId)
      return { ok: false, failure: 'EVIDENCE_NOT_CREATED', summary: '구매 차량의 현재 장착 상태를 확인하지 못했어요' };
    this.choice = null; this.onBought(r.json.vehicleAssetId);
    return { summary: `매장에서 ${choice.name ?? choice.modelCode} 구매`, count: 1, serverProof: { vehicleAssetId: r.json.vehicleAssetId } };
  }
}

// ============================================================
//  🌱 농사 (농장섬 텃밭): 수상택시로 농장섬에 가서 텃밭을 분양받고 → 씨 심고 → 물 주고 → 다 자라면 거두어 → 농장 가게에 판다.
//
//  서버 규칙은 FarmController (docs/designs/farming-mvp.md). 가격 · 성장은 서버가 정한다 (shared/crops.json).
//  농장섬은 걷기 지도(walkgrid) 밖이라 (한강 가운데 섬 · 배로만 오감) 잠원 선착장까지 걷고, 수상택시를 탄 것처럼
//  { t:warp, why:'taxi' } 로 알리고 농장섬 광장에 선다. 일을 마치면 같은 방법으로 돌아온다.
//  작물은 성격으로: 모험심이 높고 돈이 있으면 딸기(오래 걸리지만 비쌈) · 중간은 토마토 · 아니면 상추(싸고 빨리 자람).
// ============================================================
import { failureCodeOf } from './telemetry.mjs';

export const FARM = Object.freeze({
  pier: { id: 'jamwon', name: '잠원 선착장', x: 35.5, z: 77.5 }, // 농장섬에서 가장 가까운 걷기 칸 위 선착장 (watertaxi.js PIERS)
  plaza: { x: 255, z: 50 },      // 농장섬 광장 (farmIsland.js FARM_PLAZA 가운데)
  field: { x: 255, z: 58.5 },    // 농장 빌딩 문 앞
  shop: { x: 259, z: 42 },       // 농장 가게 문 앞
});
export const LOT_PRICE = 500;    // 텃밭 분양 (crops.json farm.lotPrice)
export const CROPS = Object.freeze({
  LETTUCE: { seed: 'SEED_LETTUCE', crop: 'CROP_LETTUCE', seedPrice: 20, name: '상추' },
  TOMATO: { seed: 'SEED_TOMATO', crop: 'CROP_TOMATO', seedPrice: 40, name: '토마토' },
  STRAWBERRY: { seed: 'SEED_STRAWBERRY', crop: 'CROP_STRAWBERRY', seedPrice: 60, name: '딸기' },
});
const SELLABLE = ['CROP_LETTUCE', 'CROP_TOMATO', 'CROP_STRAWBERRY', 'CROP_GOLDEN_STRAWBERRY'];
const REFRESH_MS = 5 * 60_000;

/** 무엇을 심을지: 모험심 · 지갑 */
export function cropFor(card, coins) {
  const risk = Number(card.risk) || 50;
  if (risk >= 70 && coins >= 1500) return 'STRAWBERRY';
  if (risk >= 40 && coins >= 800) return 'TOMATO';
  return 'LETTUCE';
}

export class Farm {
  constructor({ card, api, wander, log = () => {}, rng = Math.random, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => Date.now() }) {
    Object.assign(this, { card, api, wander, log, rng, sleep, now });
    this.state = null;      // GET /me/farms 응답 (farms · inventory)
    this.coins = null;      // 지갑 (GET /me)
    this.refreshedAt = 0;
    this.nextVisitAt = 0;   // 심은 게 있으면 다 자랄 때쯤 다시 간다
  }

  rand(a, b) { return a + (b - a) * this.rng(); }
  get farm() { return this.state?.farms?.[0] ?? null; }
  get inventory() { return this.state?.inventory ?? {}; }

  /** 텃밭 · 지갑 상태를 다시 읽는다 (5분에 한 번이면 충분) */
  async refresh(force = false) {
    if (!force && this.now() - this.refreshedAt < REFRESH_MS) return;
    const [f, me] = await Promise.all([
      this.api('GET', '/api/v1/me/farms').catch(() => null),
      this.api('GET', '/api/v1/me').catch(() => null),
    ]);
    if (f?.ok) this.state = f.json;
    if (me?.ok && Number.isFinite(Number(me.json?.player?.coinBalance))) this.coins = Number(me.json.player.coinBalance);
    this.refreshedAt = this.now();
    const times = (this.farm?.plots ?? []).flatMap((p) => [p.harvestAt, p.readyAt]).filter(Boolean).map((t) => Date.parse(t)).filter(Number.isFinite);
    this.nextVisitAt = times.length ? Math.min(...times) : 0;
  }

  /** 지금 농사하러 갈 만하면 그 후보, 아니면 null */
  candidate() {
    if (!this.state) return null;
    const farm = this.farm, coins = this.coins ?? 0;
    if (!farm) return coins >= LOT_PRICE + 100 ? { id: 'farming', about: '농장섬에서 텃밭을 분양받고 씨 심기' } : null;
    const plots = farm.plots ?? [];
    const ripe = plots.filter((p) => p.harvestable).length;
    const empty = plots.filter((p) => !p.cropCode).length;
    const thirsty = plots.filter((p) => p.needsWater).length;
    if (ripe) return { id: 'farming', about: `농장섬 텃밭에서 다 자란 작물 ${ripe}칸 거두기` };
    if (thirsty) return { id: 'farming', about: `농장섬 텃밭에 물 주기 (${thirsty}칸)` };
    if (empty && coins >= 100) return { id: 'farming', about: `농장섬 텃밭 빈 ${empty}칸에 씨 심기` };
    return null;
  }

  /** 농장섬에 다녀온다. travel(target, why) 는 걷기 · 차 · 지하철로 가는 함수 (life.mjs). 돌려주는 값: { summary, coins, count } */
  async session({ travel }) {
    const w = this.wander;
    if (!(await travel(FARM.pier, 'pier:jamwon'))) return { summary: '선착장 이동 실패', count: 0, ok: false, failure: 'TRAVEL_FAILED' };
    this.log('수상택시 → 농장섬');
    await this.sleep(this.rand(6000, 12_000));
    w.teleportRaw(FARM.plaza.x, FARM.plaza.z, 'taxi');
    await this.sleep(this.rand(1500, 2500));
    await this.refresh(true);
    let earned = 0, count = 0;
    const done = [];
    try {
      if (!this.farm) {
        const r = await this.api('POST', '/api/v1/me/farm-lots', undefined, { idem: true });
        if (!r?.ok) return { summary: `텃밭 분양 실패 (${r?.json?.code ?? r?.status})`, count: 0, ok: false, failure: failureCodeOf(r) };
        this.state = { ...this.state, farms: [r.json.farm] };
        if (Number.isFinite(Number(r.json.coinBalance))) this.coins = Number(r.json.coinBalance);
        earned -= Number(r.json.price) || LOT_PRICE;
        this.log(`텃밭 분양 ${r.json.farm?.name ?? ''} (-${r.json.price ?? LOT_PRICE}냥)`);
        done.push('텃밭 분양');
      }
      w.teleportRaw(FARM.field.x, FARM.field.z, null);
      w.anim = 'sit'; // 11단계: 밭 앞에 쪼그려 앉아 심고 · 물 주고 · 거두는 모습
      this.onShown?.('farm');
      const farmId = this.farm.farmId;
      // 1) 다 자란 것 거두기
      const harvested = {};
      for (const p of this.farm.plots.filter((x) => x.harvestable)) {
        const r = await this.api('POST', `/api/v1/me/farms/${farmId}/plots/${p.slot}/harvest`, undefined, { idem: true });
        if (r?.ok) {
          for (const h of r.json.harvested ?? []) harvested[h.itemCode] = (harvested[h.itemCode] ?? 0) + (Number(h.quantity) || 0);
          this.state = { ...this.state, farms: [r.json.farm], inventory: r.json.inventory ?? this.inventory };
          count++;
          if (r.json.rare) this.log(`✨ 희귀 작물! ${JSON.stringify(r.json.harvested)}`);
        }
        await this.sleep(this.rand(800, 2000));
      }
      if (count) done.push(`${count}칸 수확`);
      // 2) 빈 칸에 씨 심기 (씨앗이 모자라면 가게에서 산다) · 심자마자 물
      const empty = this.farm.plots.filter((x) => !x.cropCode);
      if (empty.length && (this.coins ?? 0) >= 100) {
        const code = cropFor(this.card, this.coins ?? 0), crop = CROPS[code];
        const have = Number(this.inventory[crop.seed]) || 0;
        if (have < empty.length) {
          const r = await this.api('POST', '/api/v1/me/farm-shop/seeds', { cropCode: code, quantity: empty.length - have }, { idem: true });
          if (r?.ok) {
            earned -= Number(r.json.price) || 0;
            if (Number.isFinite(Number(r.json.coinBalance))) this.coins = Number(r.json.coinBalance);
            this.state = { ...this.state, inventory: { ...this.inventory, [crop.seed]: Number(r.json.quantity) || empty.length } };
            this.log(`${crop.name} 씨앗 ${empty.length - have}개 삼 (-${r.json.price ?? '?'}냥)`);
          }
        }
        let planted = 0;
        for (const p of empty) {
          const r = await this.api('POST', `/api/v1/me/farms/${farmId}/plots/${p.slot}/plant`, { cropCode: code }, { idem: true });
          if (!r?.ok) break;
          this.state = { ...this.state, farms: [r.json.farm], inventory: r.json.inventory ?? this.inventory };
          planted++;
          await this.sleep(this.rand(700, 1500));
          const wr = await this.api('POST', `/api/v1/me/farms/${farmId}/plots/${p.slot}/water`, undefined, { idem: true });
          if (wr?.ok) this.state = { ...this.state, farms: [wr.json.farm] };
          await this.sleep(this.rand(500, 1200));
        }
        if (planted) { done.push(`${crop.name} ${planted}칸 심음`); count += planted; }
      }
      // 3) 목마른 칸에 물
      let watered = 0;
      for (const p of (this.farm?.plots ?? []).filter((x) => x.needsWater)) {
        const r = await this.api('POST', `/api/v1/me/farms/${farmId}/plots/${p.slot}/water`, undefined, { idem: true });
        if (r?.ok) { this.state = { ...this.state, farms: [r.json.farm] }; watered++; }
        await this.sleep(this.rand(500, 1200));
      }
      if (watered) { done.push(`${watered}칸 물 줌`); count += watered; }
      // 4) 거둔 작물은 농장 가게에 판다
      const toSell = Object.entries(this.inventory).filter(([item, q]) => SELLABLE.includes(item) && Number(q) > 0);
      w.anim = null;
      if (toSell.length) {
        w.teleportRaw(FARM.shop.x, FARM.shop.z, null);
        w.place = 'shop:farmshop'; // 농장 상점 안 (다른 화면: "🛍️ 농장 상점 안")
        await this.sleep(this.rand(1500, 3000));
        for (const [item, q] of toSell) {
          const r = await this.api('POST', '/api/v1/me/farm-shop/crops/sell', { itemCode: item, quantity: Number(q) }, { idem: true });
          if (r?.ok) {
            earned += Number(r.json.amount) || 0;
            if (Number.isFinite(Number(r.json.coinBalance))) this.coins = Number(r.json.coinBalance);
            this.state = { ...this.state, inventory: { ...this.inventory, [item]: Number(r.json.quantity) || 0 } };
            this.log(`${item} ${q}개 팔아 +${r.json.amount ?? 0}냥 (지갑 ${this.coins ?? '?'}냥)`);
          }
          await this.sleep(this.rand(600, 1500));
        }
        done.push('작물 팔기');
      }
      Object.assign(harvested, {});
    } finally {
      await this.refresh(true).catch(() => {});
      this.log('수상택시 → 잠원');
      await this.sleep(this.rand(6000, 12_000));
      w.anim = null;
      if (w.place !== 'world') w.place = 'world';
      w.teleport(FARM.pier, 'taxi');
    }
    const summary = done.length ? `농장섬: ${done.join(' · ')}` : '농장섬에 갔지만 할 일이 없었음';
    return { summary, coins: earned, count };
  }
}

// ============================================================
//  🌱 농사 (농장섬 텃밭): 수상택시로 농장섬에 가서 텃밭을 분양받고 → 씨 심고 → 물 주고 → 다 자라면 거두어 → 농장 가게에 판다.
//
//  서버 규칙은 FarmController (docs/designs/farming-mvp.md). 가격 · 성장은 서버가 정한다 (shared/crops.json).
//  농장섬은 걷기 지도(walkgrid) 밖이라 (한강 가운데 섬 · 배로만 오감) 잠원 선착장까지 걷고, 수상택시를 탄 것처럼
//  { t:warp, why:'taxi' } 로 알리고 농장섬 광장에 선다. 일을 마치면 같은 방법으로 돌아온다.
//  작물은 성격으로: 모험심이 높고 돈이 있으면 딸기(오래 걸리지만 비쌈) · 중간은 토마토 · 아니면 상추(싸고 빨리 자람).
//
//  2026-11-07 생활 동선 3: 농장 빌딩 안에서 실제로 일한다.
//    광장 → 농장 빌딩 문까지 걸음 → 빌딩 1층(pl 'shop:farmtower:1') 입구 → (내 텃밭이 위층이면 엘리베이터) →
//    흙길을 따라 내 텃밭 앞 → 칸마다 앞에 쪼그려 앉아 거두기 · 심기 · 물 주기 → 엘리베이터 · 출입문으로 나옴.
//    좌표는 브라우저 farmTowerLayout.js 와 같은 층 좌표라 같은 층에 들어온 사람 화면에 일하는 모습이 보인다.
//    층마다 수용 인원(같은 실행기 에이전트)을 두고, 꽉 차면 들어가지 않고 다른 일로.
//    거두기는 칸마다 고정 Idempotency-Key(농장 · 칸 · 심은 시각) — 다시 보내도 서버 원장에 한 번만. 이미 거둔 칸(409)은 진 경쟁으로 보고 넘어간다.
//    거둘 것 · 할 일이 없으면 잠깐 둘러보고 나온다 (멈추지 않음). 다 자랄 때쯤 · 가끔 둘러보러 가서 빌딩 안에 사람이 자주 보이게 한다.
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
const VISIT_GAP_MS = 40 * 60_000;     // 할 일이 없어도 이만큼 지나면 텃밭을 둘러보러 간다 (빌딩 안에 사람이 자주 보이게)
const FULL_RETRY_MS = 10 * 60_000;    // 층이 꽉 찼으면 이만큼 뒤에 다시
export const FLOOR_CAPACITY = 6;      // 한 층에 같이 일하는 에이전트 수 (같은 실행기 기준)

// ---------- 농장 빌딩 한 층 (frontend farmTowerLayout.js 와 같은 계산 · 테스트가 비교) ----------
const LOT_CELL_W = 1.5, LOT_CELL_D = 1.3, LOT_W = 4 * LOT_CELL_W, LOT_D = 4 * LOT_CELL_D, LOT_GAP = 2.0, LOTS_PER_FLOOR = 16;
const PITCH_X = LOT_W + LOT_GAP, PITCH_Z = LOT_D + LOT_GAP;
export const TOWER = Object.freeze({
  sites: Object.freeze(Array.from({ length: 16 }, (_, i) => Object.freeze({ index: i + 1, x: ((i % 4) - 1.5) * PITCH_X, z: (Math.floor(i / 4) - 1.5) * PITCH_Z + 1 }))),
  elevator: Object.freeze({ x: 0, z: -15.6 }), // 엘리베이터 문 앞 (모든 층)
  gate: Object.freeze({ x: 0, z: 15.9 }),      // 1층 출입문 안쪽 (밖에서 들어오면 서는 자리)
});
export const floorOf = (lotNo) => Math.floor((lotNo - 1) / LOTS_PER_FLOOR) + 1;
const indexOnFloor = (lotNo) => ((lotNo - 1) % LOTS_PER_FLOOR) + 1;
/** 텃밭(lotNo)의 slot 칸 바로 남쪽 흙길 (거기 쪼그려 앉아 일한다). 모르면 null */
export function cellFront(lotNo, slot) {
  const site = TOWER.sites[indexOnFloor(lotNo) - 1];
  const s = Number(slot);
  if (!site || !(s >= 0 && s < 16)) return null;
  return { x: +(site.x - LOT_W / 2 + LOT_CELL_W * ((s % 4) + 0.5)).toFixed(2), z: +(site.z + LOT_D / 2 + 0.55).toFixed(2) };
}
/** 가운데 세로 길(x=0) → 그 텃밭 남쪽 가로 길 → 텃밭 앞 */
function laneRoute(from, lotNo, to) {
  const site = TOWER.sites[indexOnFloor(lotNo) - 1];
  const laneZ = +(site.z + LOT_D / 2 + LOT_GAP / 2).toFixed(2);
  return [{ x: 0, z: from.z }, { x: 0, z: laneZ }, { x: to.x, z: laneZ }, to];
}

/** 무엇을 심을지: 모험심 · 지갑 */
export function cropFor(card, coins) {
  const risk = Number(card.risk) || 50;
  if (risk >= 70 && coins >= 1500) return 'STRAWBERRY';
  if (risk >= 40 && coins >= 800) return 'TOMATO';
  return 'LETTUCE';
}

export class Farm {
  constructor({ card, api, wander, log = () => {}, rng = Math.random, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => Date.now(),
    occupancy = null }) {
    Object.assign(this, { card, api, wander, log, rng, sleep, now, occupancy });
    this.lastVisitAt = 0;   // 마지막으로 빌딩에 들어간 시각
    this.fullUntil = 0;     // 층이 꽉 차서 쉬는 동안
    this.floor = null;      // 빌딩 안 지금 층 (밖이면 null)
    this.state = null;      // GET /me/farms 응답 (farms · inventory)
    this.coins = null;      // 지갑 (GET /me)
    this.refreshedAt = 0;
    this.nextVisitAt = 0;   // 심은 게 있으면 다 자랄 때쯤 다시 간다
  }

  rand(a, b) { return a + (b - a) * this.rng(); }
  get farm() { return this.state?.farms?.[0] ?? null; }
  /** 농사를 좋아하거나 돈벌이 목표면 농장에 더 자주 간다 (생활 루프 rulePick 가중치) */
  get keen() {
    const types = Array.isArray(this.card.goalTypes) ? this.card.goalTypes : [];
    return (this.card.likes ?? []).includes('farming') || Number(this.card.stats?.life) >= 60 || types.includes('RICH') || types.includes('HOME_OWNER');
  }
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
    if (!this.state || this.now() < this.fullUntil) return null;
    const farm = this.farm, coins = this.coins ?? 0, keen = this.keen ? 1.6 : 1;
    if (!farm) return coins >= LOT_PRICE + 100 ? { id: 'farming', about: '농장섬에서 텃밭을 분양받고 씨 심기', weight: keen } : null;
    const plots = (this.state.farms ?? []).flatMap((f) => f.plots ?? []);
    const ripe = plots.filter((p) => p.harvestable).length;
    const empty = plots.filter((p) => !p.cropCode).length;
    const thirsty = plots.filter((p) => p.needsWater).length;
    if (ripe) return { id: 'farming', about: `농장섬 텃밭에서 다 자란 작물 ${ripe}칸 거두기`, weight: 2 * keen };
    if (thirsty) return { id: 'farming', about: `농장섬 텃밭에 물 주기 (${thirsty}칸)`, weight: 1.5 * keen };
    if (empty && coins >= 100) return { id: 'farming', about: `농장섬 텃밭 빈 ${empty}칸에 씨 심기`, weight: keen };
    // 할 일이 없어도 자라는 작물이 있으면 가끔 둘러보러 (다 자랄 때쯤이면 더)
    if (plots.some((p) => p.cropCode) && this.now() - this.lastVisitAt >= VISIT_GAP_MS)
      return { id: 'farming', about: '농장 빌딩 텃밭 둘러보기', weight: (this.nextVisitAt && this.nextVisitAt - this.now() < 10 * 60_000 ? 1.2 : 0.6) * keen };
    return null;
  }

  // ---------- 빌딩 안 걷기 ----------
  /** 층 좌표로 곧장 한 점까지 (Wanderer.walkInside). 걷기가 없는 가짜 wander 면 그 자리에 선다 */
  async walkTo(point) {
    const w = this.wander;
    if (!w.walkInside) { w.x = point.x; w.z = point.z; return; }
    if (!w.walkInside([point.x, point.z])) return;
    const until = this.now() + 20_000;
    while (w.path && this.now() < until) await this.sleep(200);
  }

  async walkRoute(points) { for (const p of points) await this.walkTo(p); }

  /**
   * 섬 위 [x, z] 근처(maxDistance)까지 걸어가 실제로 닿았는가. 길이 없거나 15초 안에 못 닿으면 false — 순간이동하지 않는다 (2026-11-12).
   */
  async walkArrive([x, z], maxDistance) {
    const w = this.wander;
    if (!w.walkNear?.([x, z], maxDistance)) return false;
    const until = this.now() + 15_000;
    while (w.path && this.now() < until) await this.sleep(200);
    return Math.hypot(w.x - x, w.z - z) <= maxDistance + 2;
  }

  /** 층 바꾸기: 엘리베이터 앞에서 기다렸다가 다른 층 엘리베이터 앞에 선다 */
  async ride(floor) {
    const w = this.wander;
    w.anim = null;
    await this.walkRoute([{ x: 0, z: w.z }, TOWER.elevator]);
    await this.sleep(this.rand(2500, 5000));
    w.place = `shop:farmtower:${floor}`;
    w.teleportRaw(TOWER.elevator.x, TOWER.elevator.z, null);
    this.floor = floor;
    await this.sleep(this.rand(800, 1500));
  }

  /** 내 텃밭들이 있는 층 (+ 1층 입구) */
  floors() {
    return [...new Set([1, ...(this.state?.farms ?? []).map((f) => f.floor ?? (f.lotNo ? floorOf(f.lotNo) : 1))])];
  }

  /** 농장 빌딩 1층으로 들어간다. 내 텃밭 층이 꽉 찼으면 false (들어가지 않음) */
  enterTower() {
    const who = this.card.nickname;
    const floors = this.floors();
    if (this.occupancy && floors.some((f) => !this.occupancy.enter(`farmtower:${f}`, who, FLOOR_CAPACITY))) {
      for (const f of floors) this.occupancy.leave(`farmtower:${f}`, who);
      return false;
    }
    const w = this.wander;
    w.place = 'shop:farmtower:1';
    w.teleportRaw(TOWER.gate.x, TOWER.gate.z, null);
    w.yaw = Math.PI;
    this.floor = 1;
    this.lastVisitAt = this.now();
    return true;
  }

  async leaveTower() {
    const w = this.wander;
    w.anim = null;
    if (this.floor && this.floor !== 1) await this.ride(1);
    await this.walkRoute([{ x: 0, z: w.z }, TOWER.gate]);
    for (const f of this.floors()) this.occupancy?.leave(`farmtower:${f}`, this.card.nickname);
    w.place = 'world';
    w.teleportRaw(FARM.field.x, FARM.field.z, null);
    this.floor = null;
  }

  /** 텃밭 칸 앞으로 가서 쪼그려 앉는다 (위층이면 엘리베이터부터) */
  async goToCell(farm, slot) {
    const lotNo = Number(farm.lotNo) || 1, floor = farm.floor ?? floorOf(lotNo);
    if (this.floor !== floor) await this.ride(floor);
    const to = cellFront(lotNo, slot);
    if (!to) return;
    const w = this.wander;
    w.anim = null;
    const near = Math.abs(w.z - to.z) < 0.6; // 이미 그 텃밭 앞 흙길: 옆으로만
    await this.walkRoute(near ? [to] : laneRoute({ x: w.x, z: w.z }, lotNo, to));
    w.yaw = Math.PI; // 밭(북쪽, −z) 을 본다
    w.anim = 'sit';
  }

  /** 거두기 Idempotency-Key: 같은 칸 · 같은 작물(심은 시각)은 몇 번 보내도 한 번만 */
  harvestKey(farm, p) { return `harvest:${farm.farmId}:${p.slot}:${p.plantedAt ?? p.readyAt ?? p.cropCode ?? ''}`.slice(0, 120); }

  /** 내 텃밭 한 곳에서 거두기 · 심기 · 물 주기 (칸마다 그 앞에 가서). 돌려주는 값 { harvested, planted, watered, lost, spent } */
  async work(farm) {
    const out = { harvested: 0, planted: 0, watered: 0, lost: 0, spent: 0 };
    const farmId = farm.farmId;
    const setFarm = (f) => {
      if (!f) return;
      const farms = (this.state?.farms ?? []).map((x) => (x.farmId === f.farmId ? { ...x, ...f } : x));
      this.state = { ...this.state, farms: farms.length ? farms : [f] };
    };
    const current = () => (this.state?.farms ?? []).find((x) => x.farmId === farmId) ?? farm;
    // 1) 다 자란 것 거두기 — 서버 원장 기준 (이미 거둔 칸 · 덜 자란 칸은 409: 진 경쟁 · 넘어감)
    for (const p of (current().plots ?? []).filter((x) => x.harvestable)) {
      await this.goToCell(current(), p.slot);
      await this.sleep(this.rand(800, 2000));
      const r = await this.api('POST', `/api/v1/me/farms/${farmId}/plots/${p.slot}/harvest`, undefined, { idem: true, key: this.harvestKey(current(), p) }).catch(() => null);
      if (r?.ok) {
        setFarm(r.json.farm);
        this.state = { ...this.state, inventory: r.json.inventory ?? this.inventory };
        out.harvested++;
        if (r.json.rare) this.log(`✨ 희귀 작물! ${JSON.stringify(r.json.harvested)}`);
      } else if (r?.status === 409) {
        out.lost++;
        this.log(`${p.slot}번 칸은 이미 거뒀거나 덜 자람 (${r.json?.code ?? 409}) → 넘어감`);
      }
    }
    // 2) 빈 칸에 씨 심기 (씨앗이 모자라면 가게에서 산다) · 심자마자 물
    const empty = (current().plots ?? []).filter((x) => !x.cropCode);
    if (empty.length && (this.coins ?? 0) >= 100) {
      const code = cropFor(this.card, this.coins ?? 0), crop = CROPS[code];
      const have = Number(this.inventory[crop.seed]) || 0;
      if (have < empty.length) {
        const r = await this.api('POST', '/api/v1/me/farm-shop/seeds', { cropCode: code, quantity: empty.length - have }, { idem: true }).catch(() => null);
        if (r?.ok) {
          out.spent += Number(r.json.price) || 0;
          if (Number.isFinite(Number(r.json.coinBalance))) this.coins = Number(r.json.coinBalance);
          this.state = { ...this.state, inventory: { ...this.inventory, [crop.seed]: Number(r.json.quantity) || empty.length } };
          this.log(`${crop.name} 씨앗 ${empty.length - have}개 삼 (-${r.json.price ?? '?'}냥)`);
        }
      }
      for (const p of empty) {
        await this.goToCell(current(), p.slot);
        const r = await this.api('POST', `/api/v1/me/farms/${farmId}/plots/${p.slot}/plant`, { cropCode: code }, { idem: true }).catch(() => null);
        if (!r?.ok) break;
        setFarm(r.json.farm);
        this.state = { ...this.state, inventory: r.json.inventory ?? this.inventory };
        out.planted++;
        out.crop = crop.name;
        await this.sleep(this.rand(700, 1500));
        const wr = await this.api('POST', `/api/v1/me/farms/${farmId}/plots/${p.slot}/water`, undefined, { idem: true }).catch(() => null);
        if (wr?.ok) setFarm(wr.json.farm);
        await this.sleep(this.rand(500, 1200));
      }
    }
    // 3) 목마른 칸에 물
    for (const p of (current().plots ?? []).filter((x) => x.needsWater)) {
      await this.goToCell(current(), p.slot);
      const r = await this.api('POST', `/api/v1/me/farms/${farmId}/plots/${p.slot}/water`, undefined, { idem: true }).catch(() => null);
      if (r?.ok) { setFarm(r.json.farm); out.watered++; }
      await this.sleep(this.rand(500, 1200));
    }
    return out;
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
        const r = await this.api('POST', '/api/v1/me/farm-lots', undefined, { idem: true }).catch(() => null);
        if (!r?.ok) return { summary: `텃밭 분양 실패 (${r?.json?.code ?? r?.status ?? 'network'})`, count: 0, ok: false, failure: failureCodeOf(r) };
        this.state = { ...this.state, farms: [r.json.farm] };
        if (Number.isFinite(Number(r.json.coinBalance))) this.coins = Number(r.json.coinBalance);
        earned -= Number(r.json.price) || LOT_PRICE;
        this.log(`텃밭 분양 ${r.json.farm?.name ?? ''} (-${r.json.price ?? LOT_PRICE}냥)`);
        done.push('텃밭 분양');
      }
      // 광장에서 농장 빌딩 문 앞까지 걸어가서 들어간다 (층이 꽉 찼으면 다른 일로). 못 걸어가면 순간이동하지 않고 그만둔다 (돌아갈 때는 수상택시)
      if (!(await this.walkArrive([FARM.field.x, FARM.field.z], 14))) {
        return { summary: '농장 빌딩 앞까지 못 걸어감 (순간이동 없이 그만둠)', count: 0, ok: false, failure: 'TRAVEL_FAILED' };
      }
      if (!this.enterTower()) {
        this.fullUntil = this.now() + FULL_RETRY_MS;
        return { summary: '농장 빌딩 내 텃밭 층이 꽉 차서 다음에', count: 0, ok: false, failure: 'FARM_FULL' };
      }
      this.onShown?.('farm');
      let lost = 0;
      try {
        for (const farm of [...(this.state?.farms ?? [])]) {
          const r = await this.work(farm);
          earned -= r.spent;
          lost += r.lost;
          if (r.harvested) done.push(`${r.harvested}칸 수확`);
          if (r.planted) done.push(`${r.crop} ${r.planted}칸 심음`);
          if (r.watered) done.push(`${r.watered}칸 물 줌`);
          count += r.harvested + r.planted + r.watered;
        }
        if (!count) {
          // 할 일이 없음: 내 텃밭 앞에서 잠깐 둘러보고 나온다 (멈추지 않음)
          const farm = this.farm;
          if (farm) await this.goToCell(farm, 0);
          await this.sleep(this.rand(5000, 12_000));
          done.push(lost ? `${lost}칸은 이미 거둬져 있었음` : '텃밭 둘러봄');
        }
      } finally {
        await this.leaveTower();
      }
      // 거둔 작물은 농장 가게에 판다 (가게 안 방 좌표)
      const toSell = Object.entries(this.inventory).filter(([item, q]) => SELLABLE.includes(item) && Number(q) > 0);
      if (toSell.length && !(await this.walkArrive([FARM.shop.x, FARM.shop.z], 25))) {
        done.push('농장 가게까지 못 걸어가 판매는 다음에'); // 순간이동하지 않는다 (작물은 그대로 들고 있음)
      } else if (toSell.length) {
        w.place = 'shop:farmshop'; // 농장 상점 안 (다른 화면: "🛍️ 농장 상점 안")
        w.teleportRaw(0, 2.4, null);
        await this.walkTo({ x: 0, z: -1.25 }); // 주인 앞 계산대
        await this.sleep(this.rand(1500, 3000));
        for (const [item, q] of toSell) {
          const r = await this.api('POST', '/api/v1/me/farm-shop/crops/sell', { itemCode: item, quantity: Number(q) }, { idem: true }).catch(() => null);
          if (r?.ok) {
            earned += Number(r.json.amount) || 0;
            if (Number.isFinite(Number(r.json.coinBalance))) this.coins = Number(r.json.coinBalance);
            this.state = { ...this.state, inventory: { ...this.inventory, [item]: Number(r.json.quantity) || 0 } };
            this.log(`${item} ${q}개 팔아 +${r.json.amount ?? 0}냥 (지갑 ${this.coins ?? '?'}냥)`);
          }
          await this.sleep(this.rand(600, 1500));
        }
        await this.walkTo({ x: 0, z: 2.4 });
        w.place = 'world';
        w.teleportRaw(FARM.shop.x, FARM.shop.z, null);
        done.push('작물 팔기');
      }
    } finally {
      await this.refresh(true).catch(() => {});
      for (const f of this.floors()) this.occupancy?.leave(`farmtower:${f}`, this.card.nickname);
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

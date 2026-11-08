// ============================================================
//  🛍️ 상점 안에서 쇼핑 (2026-11-07 생활 동선 1)
//
//  가구가 필요하면 상점 문 앞까지 걸어가서 → 가게 안(pl 'shop:<kind>')으로 들어가 → 진열대를 둘러보고 →
//  계산대에서 기존 구매 API로 산다 → 잠시 머문 뒤 → 문으로 나와 섬으로 돌아간다.
//  가게 안에서는 브라우저 실내와 같은 방 좌표(가운데 0,0 · 입구 +z)로 움직여서, 같은 가게에 들어온 사람 화면에
//  쇼핑하는 모습이 그대로 보인다 (서버 IslandAoi: 같은 실내 장소끼리는 거리와 상관없이 보임).
//
//  서버 원장: GET /api/v1/customization/items · GET /api/v1/me/customization (지갑 · 집 가구)
//             POST /api/v1/me/customization/purchases (코인 차감 · 아이템 지급) → PUT /api/v1/me/customization/house (집에 놓기)
//  몰림 막기: 가게마다 수용 인원(같은 실행기 에이전트 + 그 가게 안에 보이는 사람) · 체류 시간은 가게마다 다른 범위에서 무작위.
//  실패: 닫힘 · 꽉 참 · 이동 실패 · 구매 실패는 바로 같은 요청을 되풀이하지 않고, 실패할 때마다 길어지는 쉼(백오프) 뒤에만 다시 고른다.
// ============================================================
import { FURNITURE_SPOTS, furnitureLimit, nextFurniture } from './lifestyle.mjs';
import { failureCodeOf } from './telemetry.mjs';
import { SpotLease } from './places.mjs';

const REFRESH_MS = 10 * 60_000;
const RETRY_BASE_MS = 15 * 60_000;   // 첫 실패 뒤 쉼 (실패할 때마다 두 배, 최대 RETRY_MAX_MS)
const RETRY_MAX_MS = 4 * 60 * 60_000;
const VISIT_GAP_MS = 45 * 60_000;    // 잘 산 뒤에도 바로 또 가지 않는다

/**
 * 에이전트가 걸어서 갈 수 있는 가게. spot: 걷기 지도(walkgrid) 의 문 앞 자리 id.
 * 방 좌표는 브라우저 interior.js 와 같음: 방 반폭 4.6 × 3.6 · 입구 (0, 2.6) · 계산대 앞 (0, -1.2).
 * hours: [여는 시, 닫는 시) — null 이면 늘 연다.
 */
export const SHOPS = Object.freeze({
  furniture: Object.freeze({
    id: 'furniture', spot: 'furniture', place: 'shop:furniture', title: '논현 가구점', kind: 'furniture',
    capacity: 3, stayMs: [40_000, 120_000], hours: null,
    entry: { x: 0, z: 2.6 }, counter: { x: 0, z: -1.15 },
    // 양옆 벽 진열 가구 앞 · 가운데 진열 둘 사이 (interior.js build_furniture 진열 자리를 피해서)
    browse: [[-2.3, -1.2], [-2.3, 0.6], [2.3, -1.2], [2.3, 0.6], [-0.6, 0.3], [0.6, 0.3]],
  }),
  // 작업지시 2번: 옷 · 얼굴 · 머리는 원격 구매가 아니라 가게에 실제로 들어가 사고 그 자리에서 입는다 → 나오면 다른 사람 화면에 새 외모.
  //  door: 걷기 지도 명소에 없는 가게(옷가게 · 미용실)는 지도 명소 문 좌표에서 가장 가까운 걷기 칸으로 간다 (seoulMap LANDMARKS door).
  //  방 좌표는 interior.js build_boutique · build_clinic · build_salon 의 비어 있는 통로.
  boutique: Object.freeze({
    id: 'boutique', spot: 'boutique', door: { x: 55.5, z: 14.1 }, place: 'shop:boutique', title: '성수 옷가게', kind: 'wear',
    slots: ['top', 'bottom', 'outer', 'onepiece', 'hat', 'faceAcc', 'backAcc', 'neckAcc', 'stocking', 'socks', 'shoes', 'bag', 'knit', 'belt', 'handAcc'],
    capacity: 3, stayMs: [30_000, 90_000], hours: null,
    entry: { x: 0, z: 2.6 }, counter: { x: 0, z: -1.15 },
    browse: [[-2.6, 0.3], [2.6, 0.3], [-1.2, -0.4], [1.2, -0.4]],
  }),
  clinic: Object.freeze({
    id: 'clinic', spot: 'clinic', door: { x: 44, z: 56.1 }, place: 'shop:clinic', title: '뷰티 성형외과', kind: 'face',
    slots: ['eyeItem', 'noseItem', 'mouthItem', 'browItem', 'cheekItem', 'faceDeco'],
    capacity: 2, stayMs: [40_000, 100_000], hours: null,
    entry: { x: 0, z: 2.6 }, counter: { x: 0, z: -1.15 },
    browse: [[-1.6, 0.6], [1.6, 0.6]], chairs: [[-2.9, 0.2], [2.9, 0.2]],
  }),
  salon: Object.freeze({
    id: 'salon', spot: 'salon', door: { x: -31.8, z: 4.8 }, place: 'shop:salon', title: '홍대 미용실', kind: 'hair',
    slots: ['hairItem'],
    capacity: 2, stayMs: [40_000, 100_000], hours: null,
    entry: { x: 0, z: 2.6 }, counter: { x: 0, z: -1.15 },
    browse: [[-1.5, 0.8], [1.5, 0.8]], chairs: [[-3.0, -0.2], [3.0, -0.2]],
  }),
});

/** 몸에 걸치는 물건 (가구 · 보상 · 무료 제외) 중 그 가게가 파는 칸 · 안 가진 것 · 안 입은 것 · 쓸 수 있는 냥 안에서 하나 */
export function wearableFor(shop, state, card, spendable) {
  if (!state || !Array.isArray(shop?.slots)) return null;
  const inventory = state.customization?.inventory ?? {};
  const equipped = state.customization?.equipped ?? {};
  const share = (card?.types ?? card?.goalTypes ?? []).includes?.('FASHIONISTA') ? 0.35 : 0.15;
  const pool = state.catalog.filter((item) => shop.slots.includes(item.slot) && item.kind !== 'furniture' && !item.reward
    && !inventory[item.id] && equipped[item.slot] !== item.id && Number(item.price) > 0 && Number(item.price) <= spendable * share);
  if (!pool.length) return null;
  return pool[Math.floor(((Number(card?.talk) || 50) / 101) * pool.length) % pool.length];
}

/** 여는 시간인가. hours 가 [9, 22] 면 9시 ~ 21:59 */
export function shopOpen(shop, now) {
  if (!shop?.hours) return true;
  const h = new Date(now).getHours();
  const [from, to] = shop.hours;
  return from <= to ? h >= from && h < to : h >= from || h < to;
}

/** 같은 실행기 안 에이전트들이 같이 쓰는 가게 자리 장부 (수용 인원) */
export class ShopOccupancy {
  constructor() { this.inside = new Map(); }
  count(shopId) { return this.inside.get(shopId)?.size ?? 0; }
  /** 자리가 있으면 들어가고 true. 이미 들어가 있으면 그대로 true */
  enter(shopId, who, capacity) {
    const set = this.inside.get(shopId) ?? new Set();
    if (set.has(who)) return true;
    if (set.size >= capacity) return false;
    set.add(who); this.inside.set(shopId, set);
    return true;
  }
  leave(shopId, who) { this.inside.get(shopId)?.delete(who); }
}

export class Shopping {
  constructor({ card, api, wander, occupancy = new ShopOccupancy(), shops = SHOPS, log = () => {}, rng = Math.random,
    sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => Date.now(), budget = null, spendable = (coin) => coin,
    peopleIn = () => 0, places = null, useSpots = false }) {
    Object.assign(this, { card, api, wander, occupancy, shops, log, rng, sleep, now, budget, spendable, peopleIn, places, useSpots });
    this.state = null;        // { coin, catalog, customization }
    this.refreshedAt = 0;
    this.blockedUntil = 0;    // 실패 백오프 · 방문 간격
    this.failures = 0;        // 연달아 실패한 횟수 (백오프 길이)
    this.lastVisit = null;    // 마지막 방문 결과 (관리자 · 테스트)
  }

  rand(a, b) { return a + (b - a) * this.rng(); }

  /** 가게 상품 · 지갑 · 집 가구를 서버 원장에서 다시 읽는다 (10분에 한 번이면 충분) */
  async refresh(force = false) {
    if (!force && this.now() - this.refreshedAt < REFRESH_MS) return this.state;
    const [cust, items] = await Promise.all([
      this.api('GET', '/api/v1/me/customization').catch(() => null),
      this.api('GET', '/api/v1/customization/items').catch(() => null),
    ]);
    this.refreshedAt = this.now();
    if (!cust?.ok || !items?.ok) return this.state;
    const customization = cust.json ?? {};
    this.state = { coin: Number(customization.coins) || 0, catalog: Array.isArray(items.json) ? items.json : [], customization };
    return this.state;
  }

  /** 지금 이 가게에서 살 만한 물건 (없으면 null) */
  wantAt(shop, state = this.state) {
    if (!state) return null;
    if (shop.kind !== 'furniture') {
      const spendable = Math.min(state.coin, Number(this.spendable(state.coin)) || 0);
      const item = wearableFor(shop, state, this.card, spendable);
      return item && (!this.budget || this.budget.canSpend(Number(item.price))) && this.wantsLook(shop) ? item : null;
    }
    const house = Array.isArray(state.customization?.house) ? state.customization.house : [];
    if (house.length >= furnitureLimit(this.card)) return null;
    const spendable = Math.min(state.coin, Number(this.spendable(state.coin)) || 0);
    const item = nextFurniture(state.catalog, house, this.card, spendable);
    if (!item || (this.budget && !this.budget.canSpend(Number(item.price)))) return null;
    return item;
  }

  /** 옷 · 얼굴 · 머리를 바꿀 때인가: 마지막으로 바꾼 지 오래됐거나(7일) 멋 내기 성향이면 더 자주 (하루) */
  wantsLook(shop) {
    const last = this.lastLook?.[shop.kind] ?? 0;
    const gap = (this.card?.types ?? this.card?.goalTypes ?? []).includes?.('FASHIONISTA') ? 24 * 60 * 60_000 : 3 * 24 * 60 * 60_000;
    return this.now() - last >= gap;
  }

  /** 열려 있고 자리가 남은 가게 중 살 물건이 있는 곳 */
  pickShop() {
    const open = Object.values(this.shops).filter((shop) => shopOpen(shop, this.now()) && this.wantAt(shop));
    // 같은 실행기 장부 + 서버 장소 목록(다른 실행기 · 사람 포함, 사람 몫은 비워 둠)
    const roomy = open.filter((shop) => this.occupancy.count(shop.id) + this.peopleIn(shop.place) < shop.capacity
      && (!this.places || this.places.admits(shop.place)));
    return roomy[Math.floor(this.rng() * roomy.length)] ?? null;
  }

  /** 쇼핑하러 갈 만하면 그 후보, 아니면 null */
  candidate() {
    if (this.now() < this.blockedUntil) return null;
    const shop = this.pickShop();
    if (!shop) return null;
    const item = this.wantAt(shop);
    return { id: 'shopping', about: `${shop.title}에 들어가 ${item.name ?? item.id}(${item.price}냥) 사기`, shop: shop.id };
  }

  /** 실패: 같은 요청을 바로 되풀이하지 않게 실패할 때마다 길어지는 쉼 */
  backoff() {
    this.failures++;
    this.blockedUntil = this.now() + Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** (this.failures - 1));
  }

  fail(failure, summary, shop = null) {
    this.backoff();
    this.lastVisit = { shop: shop?.id ?? null, ok: false, failure };
    this.log(`쇼핑 실패: ${summary}`);
    return { ok: false, failure, summary, count: 0 };
  }

  /** 걷기 지도 명소에 없는 가게: 문 좌표에서 가장 가까운 걷기 칸 (16칸 안) · 바라볼 곳은 문 */
  doorOf(shop) {
    const grid = this.wander?.grid;
    if (!shop.door || !grid?.nearest) return null;
    const p = grid.nearest(shop.door.x, shop.door.z, 16);
    if (!p || Math.hypot(p.x - shop.door.x, p.z - shop.door.z) > 16) return null;
    return { id: shop.spot, x: p.x, z: p.z, lx: shop.door.x, lz: shop.door.z - 2.6 };
  }

  /** 가게 안에서 방 좌표로 걷고 기다린다 (Wanderer.walkInside) */
  async walkInside(point, stop) {
    const w = this.wander;
    if (!w.walkInside?.([point.x ?? point[0], point.z ?? point[1]])) return;
    const until = this.now() + 20_000;
    while (w.path && this.now() < until && !stop()) await this.sleep(200);
  }

  /**
   * 가게에 다녀온다. travel(target, why): 걷기 · 차 · 지하철 (life.mjs) · spots: 걷기 지도 명소 · stop(): 그만둘 때 true
   * 돌려주는 값 { summary, coins, count } 또는 { ok:false, failure, summary }
   */
  async session({ travel, spots = [], stop = () => false, onShown = () => {} }) {
    await this.refresh(true);
    const shop = this.pickShop();
    if (!shop) {
      const any = Object.values(this.shops).find((s) => this.wantAt(s));
      if (any && !shopOpen(any, this.now())) return this.fail('SHOP_CLOSED', `${any.title} 문 닫음`, any);
      if (any) return this.fail('SHOP_FULL', `${any.title} 안이 꽉 참`, any);
      return this.fail('NOTHING_TO_BUY', '살 물건이 없음');
    }
    const door = spots.find((s) => s.id === shop.spot) ?? this.doorOf(shop);
    if (!door) return this.fail('INVALID_TARGET', `${shop.title} 문을 지도에서 못 찾음`, shop);
    if (!(await travel(door, `shop:${shop.id}`, { look: { x: door.lx, z: door.lz } }))) return this.fail('TRAVEL_FAILED', `${shop.title} 이동 실패`, shop);
    if (!shopOpen(shop, this.now())) return this.fail('SHOP_CLOSED', `${shop.title} 도착했지만 문 닫음`, shop);
    if (!this.occupancy.enter(shop.id, this.card.nickname, Math.max(0, shop.capacity - this.peopleIn(shop.place))))
      return this.fail('SHOP_FULL', `${shop.title} 안이 꽉 차서 못 들어감`, shop);
    const w = this.wander;
    const outside = { x: w.x, z: w.z };
    let earned = 0, bought = null, failure = null, summary = '';
    try {
      // 입장: 문 안쪽 입구에 선다 (다른 화면: 섬에서는 사라지고 가게 안 사람에게 보임)
      w.place = shop.place;
      w.teleportRaw(shop.entry.x, shop.entry.z, null);
      w.yaw = Math.PI;
      onShown('shop');
      this.log(`🛍️ ${shop.title} 들어감`);
      this.places?.bump(shop.place, 1);
      // 둘러보기: 진열대 2~3곳. 서버 자리 예약을 쓰면 다른 사람 · 에이전트가 선 진열대 앞은 피한다
      const points = [...shop.browse].sort(() => this.rng() - 0.5).slice(0, 2 + Math.floor(this.rng() * 2));
      for (const p of points) {
        if (stop() || this.places?.shouldYield(shop.place)) break; // 사람이 몰려 들어오면 먼저 나간다
        const lease = this.useSpots ? new SpotLease({ api: this.api, log: this.log }) : null;
        const got = lease ? await lease.reserve({ activity: 'shop_browse', place: shop.place, near: { x: p[0], z: p[1] }, leaseSeconds: 60 }) : null;
        if (lease && !got) { await this.sleep(this.rand(2000, 4000)); continue; } // 진열대가 다 찼으면 겹치지 않고 잠깐 기다림
        await this.walkInside(got ?? p, stop);
        await this.sleep(this.rand(4000, 9000));
        await lease?.release();
      }
      // 계산대: 원장을 다시 읽고 (그사이 돈 · 집이 바뀌었을 수 있음) 살 게 남았으면 산다
      await this.refresh(true);
      const item = !stop() && this.wantAt(shop);
      let counter = null;
      if (item && this.useSpots) {
        // 계산대는 한 명씩: 차 있으면 서버 줄에 서서 내 차례까지 (최대 90초) 계산대 뒤에 한 줄로 기다린다
        counter = new SpotLease({ api: this.api, log: this.log });
        const got = await counter.waitInLine({ activity: 'shop_counter', place: shop.place, leaseSeconds: 90, maxMs: 90_000, stop,
          walk: (p) => this.walkInside([p.x, p.z], stop), sleep: (ms) => this.sleep(ms), now: () => this.now(), rng: this.rng,
          onLine: (n) => this.log(`🧾 ${shop.title} 계산대 줄 ${n}번째`) });
        if (!got) counter = null;
      }
      if (item && this.useSpots && !counter) {
        summary = `${shop.title} 계산대가 계속 차 있어 이번엔 구경만`;
      } else if (item) {
        await this.walkInside(shop.counter, stop);
        await this.sleep(this.rand(1500, 3500));
        const r = await this.api('POST', '/api/v1/me/customization/purchases', { itemId: item.id, count: 1 }, { idem: true }).catch(() => null);
        if (r?.ok && shop.kind !== 'furniture') {
          // 옷 · 얼굴 · 머리: 그 자리에서 입고(의자에 앉아 시술), 섬에 새 외모를 알린다 → 나갈 때 다른 사람 화면에 바뀐 모습
          bought = item;
          earned -= Number(r.json?.price ?? item.price) || 0;
          if (shop.chairs) { const [cx, cz] = shop.chairs[Math.floor(this.rng() * shop.chairs.length)]; await this.walkInside({ x: cx, z: cz }, stop); await this.sleep(this.rand(6000, 12000)); }
          const worn = await this.api('PUT', '/api/v1/me/customization/equipment', { slot: item.slot, itemId: item.id }, { idem: true }).catch(() => null);
          if (worn?.ok) {
            this.lastLook = { ...(this.lastLook ?? {}), [shop.kind]: this.now() };
            this.onLook?.(item);
            summary = `${shop.title}에서 ${item.name ?? item.id} ${Number(r.json?.price ?? item.price) || 0}냥에 사서 ${shop.kind === 'wear' ? '입음' : '바꿈'}`;
          } else {
            summary = `${shop.title}에서 ${item.name ?? item.id} 샀지만 입기 실패 (${worn?.json?.code ?? worn?.status ?? 'network'})`;
          }
        } else if (r?.ok) {
          bought = item;
          earned -= Number(r.json?.price ?? item.price) || 0;
          const house = Array.isArray(this.state?.customization?.house) ? this.state.customization.house : [];
          const [x, z] = FURNITURE_SPOTS[house.length % FURNITURE_SPOTS.length];
          const placed = await this.api('PUT', '/api/v1/me/customization/house',
            { items: [...house, { itemId: item.id, x, z, rot: 0 }], revision: this.state?.customization?.revision ?? 0 }, { idem: true }).catch(() => null);
          if (!placed?.ok) this.log(`산 ${item.name ?? item.id} 집에 놓기는 다음에 (${placed?.json?.code ?? placed?.status ?? 'network'})`);
          summary = `${shop.title}에서 ${item.name ?? item.id} ${Number(r.json?.price ?? item.price) || 0}냥에 삼`;
        } else {
          failure = failureCodeOf(r);
          summary = `${shop.title}에서 ${item.name ?? item.id} 사기 실패 (${r?.json?.code ?? r?.status ?? 'network'})`;
        }
      } else {
        summary = `${shop.title} 구경만 함 (살 게 없어짐)`;
      }
      await counter?.release();
      // 잠시 머문다 (가게마다 다른 체류 시간)
      if (!stop()) await this.sleep(this.rand(...shop.stayMs));
      await this.walkInside(shop.entry, stop);
    } finally {
      this.occupancy.leave(shop.id, this.card.nickname);
      this.places?.bump(shop.place, -1);
      w.path = null;
      w.place = 'world';
      w.teleportRaw(outside.x, outside.z, null);
      w.rest = this.rand(3, 8);
      this.refreshedAt = 0; // 다음 후보는 새 원장으로
      this.log(`🛍️ ${shop.title} 나옴`);
    }
    if (failure) return this.fail(failure, summary, shop);
    this.failures = 0;
    this.blockedUntil = this.now() + VISIT_GAP_MS;
    this.lastVisit = { shop: shop.id, ok: true, item: bought?.id ?? null };
    // 터미널 1 증거 계약: 구매 원장(아이템 · 값) + 월드(가게 안 계산대)
    const proofs = bought ? { serverProof: { itemId: bought.id, price: -earned }, worldProof: { place: shop.place, at: 'counter' } } : {};
    return { summary, coins: earned, count: bought ? 1 : 0, ...proofs };
  }
}

// ============================================================
//  🏡 자기 집 사기 · 집에서 생활 (2026-11-07 생활 동선 2)
//
//  집 = 배치형 단독주택 (서버 HomeSiteService · 규칙 shared/home-sites.json). 섬 지도 위에 "OO의 집" 으로 서고 누구나 구경 간다.
//  사기:  지을 자리(data/homespots.json — 서버와 같은 칸 지도로 구움) 중 빈 곳을 골라 그 앞까지 실제로 걸어가서
//         POST /home-sites/purchase → PUT /me/properties/{id}/home-placement (서버가 자리 · 간격을 다시 확인)
//         자리가 막혔거나 남이 먼저 지었으면 다음 자리로 (최대 MAX_SPOT_TRIES 곳). 산 뒤 못 놓았으면 다음에 놓기부터 이어서 한다.
//  생활:  내 집(서버 원장 /me/properties 의 내 집 · /home-sites 의 주인 이름이 나와 같을 때만) 문 앞까지 걸어가서
//         POST /spaces/{id}/enter → 집 안(pl 'space:<id>', 방 좌표)에서 쉬기 · 가구 사서 놓기 → POST /spaces/{id}/exit
//         집에 놀러 온 사람 화면에 집주인 에이전트가 보인다 (서버가 들어온 기록으로 space: 자리를 허락).
//  재시작: 상태는 늘 서버 원장에서 다시 읽는다 (산 집 · 놓은 자리). 집 안에서 꺼졌으면 다음 시작 때 나가기부터 한다.
//  실패:  돈 부족 · 자리 실패 · 이동 실패 · 입장 실패는 갈수록 긴 쉼 뒤에만 다시 고른다 (같은 요청 되풀이 안 함).
// ============================================================
import { createHash } from 'node:crypto';
import { failureCodeOf } from './telemetry.mjs';
import { FURNITURE_SPOTS, wantsHome } from './lifestyle.mjs';

export const HOME_PRICE = 10_000;               // shared/home-sites.json price
export const HOME_RESERVE = 1_500;               // 집을 사고도 남겨 둘 생활비
const DOOR = { z: 2.6, retZ: 3.4 };              // shared/home-sites.json door (scale 1)
const LEVELS = { 1: [4.6, 3.6], 2: [5.4, 4.2], 3: [6.2, 4.8], 4: [6.2, 4.8], 5: [7.0, 5.4] }; // 단계 → 방 반폭 [x, z]
const ROOFS = ['pink', 'sky', 'leaf', 'orange', 'violet', 'brown', 'coral', 'yellow'];
const WALLS = ['cream', 'lemon', 'mint', 'sky', 'peach', 'stone'];
const STYLES = ['gable', 'round', 'scallop'];
export const MAX_SPOT_TRIES = 3;
const REFRESH_MS = 10 * 60_000;
const RETRY_BASE_MS = 20 * 60_000;
const RETRY_MAX_MS = 6 * 60 * 60_000;
const LIFE_GAP_MS = 2 * 60 * 60_000;             // 집에서 생활하고 나서 다음 귀가까지
const NEAR_TAKEN = 8;                            // 다른 집과 이보다 가까운 자리는 고르지 않는다 (서버가 마지막에 확인)

function taste(name, key) { return createHash('sha256').update(`${name}|${key}`).digest().readUInt32BE(0) / 0xffffffff; }

/** 집 문 앞 · 나올 자리 (frontend homeSites.homeDoor 와 같은 계산) */
export function homeDoor(x, z, rot) {
  const a = (((rot % 4) + 4) % 4) * Math.PI / 2, c = Math.round(Math.cos(a)), s = Math.round(Math.sin(a));
  const at = (lz) => ({ x: x + lz * s, z: z + lz * c });
  const e = at(DOOR.z), r = at(DOOR.retZ);
  return { x: e.x, z: e.z, retX: r.x, retZ: r.z, retYaw: a };
}

export function roomOf(level) { const [hx, hz] = LEVELS[level] ?? LEVELS[1]; return { halfX: hx, halfZ: hz }; }

export class Home {
  constructor({ card, api, wander, spots = [], log = () => {}, rng = Math.random, sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
    now = () => Date.now(), budget = null, coins = () => null }) {
    Object.assign(this, { card, api, wander, spots, log, rng, sleep, now, budget, coins });
    this.mine = null;       // 내 배치형 집 { propertyId, spaceId, placement, homeLevel } (서버 원장)
    this.homes = [];        // 섬 위 모든 집 (GET /home-sites)
    this.limits = null;     // { maxProperties, heldProperties }
    this.loaded = false;
    this.refreshedAt = 0;
    this.blockedUntil = 0;
    this.failures = 0;
    this.lastLifeAt = 0;
    this.badSpots = new Set(); // 서버가 막았다고 한 자리 (x,z)
  }

  rand(a, b) { return a + (b - a) * this.rng(); }
  get name() { return this.card.nickname; }

  async refresh(force = false) {
    if (!force && this.now() - this.refreshedAt < REFRESH_MS) return;
    const [mine, sites] = await Promise.all([
      this.api('GET', '/api/v1/me/properties').catch(() => null),
      this.api('GET', '/api/v1/home-sites').catch(() => null),
    ]);
    this.refreshedAt = this.now();
    if (mine?.ok) {
      const item = (mine.json?.items ?? []).find((p) => p.homeSite);
      this.mine = item ? { propertyId: item.propertyId, spaceId: item.spaceId, placement: item.placement ?? null, homeLevel: Number(item.homeLevel) || 1 } : null;
      this.limits = { maxProperties: Number(mine.json?.maxProperties) || null, heldProperties: Number(mine.json?.heldProperties) || 0 };
      this.loaded = true;
    }
    if (sites?.ok) this.homes = Array.isArray(sites.json?.items) ? sites.json.items : [];
  }

  /** 집 안에서 꺼졌으면(재시작) 먼저 나간다 — 서버 기록이 남아 있으면 다음 입장이 꼬이지 않게 */
  async recover() {
    const r = await this.api('GET', '/api/v1/me/space-presence').catch(() => null);
    if(!r?.ok)throw new Error('SPACE_RECOVERY_UNCONFIRMED');
    const spaceId = r?.ok ? r.json?.spaceId : null;
    if (!spaceId) return null;
    const exit=await this.api('POST', `/api/v1/spaces/${encodeURIComponent(spaceId)}/exit`).catch(() => null);
    if(!exit?.ok)throw new Error('SPACE_RECOVERY_UNCONFIRMED');
    const check=await this.api('GET','/api/v1/me/space-presence').catch(()=>null);
    if(!check?.ok || check.json?.spaceId)throw new Error('SPACE_RECOVERY_UNCONFIRMED');
    this.log('재시작: 들어가 있던 집에서 나옴');
    return spaceId;
  }

  wantsToBuy() {
    const types = Array.isArray(this.card.goalTypes) ? this.card.goalTypes : [];
    if (!wantsHome(this.card) && !this.card.profile?.homeGoal && !this.card.likes?.includes('home') && !types.includes('HOME_OWNER')) return false;
    const coin = Number(this.coins());
    if (!(coin >= HOME_PRICE + HOME_RESERVE)) return false;
    if (this.limits?.maxProperties && this.limits.heldProperties >= this.limits.maxProperties) return false;
    return !this.budget || (this.budget.canSpend(HOME_PRICE) && (this.budget.canBigPurchase?.() ?? true));
  }

  candidate() {
    if (!this.loaded || this.now() < this.blockedUntil) return null;
    if (this.mine && !this.mine.placement) return { id: 'home_buy', about: '산 집을 섬에 놓기 (자리 골라 세우기)' };
    if (!this.mine) return this.wantsToBuy() ? { id: 'home_buy', about: `섬에 내 집(${HOME_PRICE}냥) 사서 세우기` } : null;
    if (this.now() - this.lastLifeAt < LIFE_GAP_MS) return null;
    return { id: 'home_life', about: '내 집에 가서 쉬고 가구 정리하기' };
  }

  backoff() {
    this.failures++;
    this.blockedUntil = this.now() + Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** (this.failures - 1));
  }

  fail(failure, summary) {
    this.backoff();
    this.log(`집: ${summary}`);
    return { ok: false, failure, summary, count: 0 };
  }

  /** 빈 자리 후보: 서버가 막은 곳 · 다른 집 가까운 곳은 빼고, 가까운 순서 + 사람마다 다른 취향 */
  freeSpots() {
    const { x, z } = this.wander;
    return this.spots.filter((s) => !this.badSpots.has(`${s.x},${s.z}`)
      && !this.homes.some((h) => h.propertyId !== this.mine?.propertyId && Math.hypot(Number(h.x) - s.x, Number(h.z) - s.z) < NEAR_TAKEN))
      .map((s) => ({ s, score: Math.hypot(s.x - x, s.z - z) * (0.6 + 0.8 * taste(this.name, `${s.x},${s.z}`)) }))
      .sort((a, b) => a.score - b.score).map((e) => e.s);
  }

  /** 걷기 칸까지 간 뒤 마지막 몇 걸음은 잔디 위를 곧장 (집 문 앞은 걷기 지도 밖일 수 있음) */
  async goToDoor({ walk, ret }, travel, stop) {
    if (!(await travel(walk, `home:${ret.x},${ret.z}`))) return false;
    const w = this.wander;
    if (w.walkNear?.([ret.x, ret.z])) {
      const until = this.now() + 15_000;
      while (w.path && this.now() < until && !stop()) await this.sleep(200);
    }
    return Math.hypot(w.x - ret.x, w.z - ret.z) < 1.5;
  }

  /** 집 사서 세우기 (산 집이 아직 안 놓였으면 놓기부터) */
  async buy({ travel, stop = () => false }) {
    await this.refresh(true);
    if (!this.mine && !this.wantsToBuy()) return this.fail('INSUFFICIENT_COIN', `집 살 돈이 아직 모자람 (${HOME_PRICE + HOME_RESERVE}냥 필요)`);
    const look = { roof: ROOFS[Math.floor(taste(this.name, 'roof') * ROOFS.length)], wall: WALLS[Math.floor(taste(this.name, 'wall') * WALLS.length)],
      style: STYLES[Math.floor(taste(this.name, 'style') * STYLES.length)] };
    let tried = 0, last = null;
    const free = this.freeSpots();
    // 빈 자리가 없으면 사지 않고 보류 (돈 · 자리 시도 없음, 다음엔 backoff 뒤에)
    if (!free.length) return this.fail('NO_HOME_SPOT', '집 놓을 빈 자리가 없어 보류');
    for (const spot of free) {
      if (tried >= MAX_SPOT_TRIES || stop()) break;
      tried++;
      // 걸어가기 전 · 사기 전에 서버에 같은 규칙(선로 · 장애물 · 간격)으로 물어봄 — 최종 판정은 놓을 때 서버가 다시
      const ask = async () => {
        const c = await this.api('GET', `/api/v1/home-sites/spot-check?x=${spot.x}&z=${spot.z}&rot=${spot.rot}${this.mine?.propertyId ? `&ignore=${encodeURIComponent(this.mine.propertyId)}` : ''}`).catch(() => null);
        if (c?.ok && c.json?.ok === false) { this.badSpots.add(`${spot.x},${spot.z}`); last = c.json.reason === 'TAKEN' ? 'HOME_SPOT_TAKEN' : 'HOME_SPOT_BLOCKED'; return false; }
        return true; // 물어보기 실패(옛 서버 · 네트워크)는 놓기에서 서버가 막음
      };
      if (!(await ask())) continue;
      if (!(await this.goToDoor({ walk: spot.walk, ret: spot.ret }, travel, stop))) { last = 'TRAVEL_FAILED'; continue; }
      if (!this.mine && !(await ask())) continue; // 걷는 동안 누가 지었으면 사지 않음
      if (!this.mine) {
        const r = await this.api('POST', '/api/v1/home-sites/purchase', { roof: look.roof, wall: look.wall }, { idem: true }).catch(() => null);
        if (!r?.ok) return this.fail(failureCodeOf(r), `집 사기 실패 (${r?.json?.code ?? r?.status ?? 'network'})`);
        this.mine = { propertyId: r.json?.propertyId, spaceId: r.json?.spaceId, placement: null, homeLevel: 1 };
        this.log(`🏡 집 삼 (-${r.json?.price ?? HOME_PRICE}냥)`);
      }
      const p = await this.api('PUT', `/api/v1/me/properties/${encodeURIComponent(this.mine.propertyId)}/home-placement`,
        { x: spot.x, z: spot.z, rot: spot.rot, ...look }, { idem: true }).catch(() => null);
      if (p?.ok) {
        this.mine.placement = p.json?.placement ?? { x: spot.x, z: spot.z, rot: spot.rot };
        this.failures = 0;
        this.refreshedAt = 0;
        this.log(`🏡 집 세움 (${spot.x}, ${spot.z})`);
        return { summary: `섬 (${spot.x}, ${spot.z})에 내 집을 세움`, count: 1, coins: -HOME_PRICE, home: { ...this.mine } };
      }
      last = p?.json?.code ?? failureCodeOf(p);
      if (['HOME_SPOT_TAKEN', 'HOME_SPOT_BLOCKED', 'INVALID_HOME_SPOT'].includes(last)) {
        this.badSpots.add(`${spot.x},${spot.z}`);
        this.log(`집 자리 (${spot.x}, ${spot.z}) 안 됨 (${last}) → 다른 자리`);
        continue;
      }
      return this.fail(failureCodeOf(p), `집 놓기 실패 (${last})`);
    }
    return this.fail(last === 'TRAVEL_FAILED' ? 'TRAVEL_FAILED' : 'NO_HOME_SPOT', `집 놓을 자리를 못 찾음 (${tried}곳 시도, ${last ?? '빈 자리 없음'})`);
  }

  /** 내 집이 맞는지 서버 원장끼리 맞춰 본다 (남의 집을 내 집처럼 쓰지 않게) */
  ownHome() {
    const m = this.mine;
    if (!m?.spaceId || !m.placement) return null;
    const site = this.homes.find((h) => h.propertyId === m.propertyId || h.spaceId === m.spaceId);
    if (site && (site.ownerName !== this.name || site.spaceId !== m.spaceId)) return null;
    return m;
  }

  /** 집 안 걷기 (방 좌표) */
  async walkInside(x, z, stop) {
    const w = this.wander;
    if (!w.walkInside?.([x, z])) return;
    const until = this.now() + 15_000;
    while (w.path && this.now() < until && !stop()) await this.sleep(200);
  }

  /** 가구 하나 사서 빈 자리에 놓기 (서버 원장: /furniture 구매 → /spaces/{id}/placements). 놓았으면 그 자리 */
  async decorate(home, room) {
    const [catalog, layout] = await Promise.all([
      this.api('GET', '/api/v1/customization/items').catch(() => null),
      this.api('GET', `/api/v1/spaces/${encodeURIComponent(home.spaceId)}/placements`).catch(() => null),
    ]);
    if (!layout?.ok) return null;
    const items = Array.isArray(layout.json?.items) ? layout.json.items : [];
    const allowance = layout.json?.furnitureAllowance ?? {};
    const placed = (id) => items.filter((i) => i.itemId === id).length;
    let itemId = Object.keys(allowance).find((id) => Number(allowance[id]) > placed(id)); // 사 두고 안 놓은 가구부터
    if (!itemId) {
      const coin = Number(this.coins()) || 0;
      const pick = (Array.isArray(catalog?.json) ? catalog.json : [])
        .filter((i) => i.kind === 'furniture' && !i.reward && Number(i.price) > 0 && Number(i.price) <= coin * 0.1 && !placed(i.id))
        .sort((a, b) => taste(this.name, a.id) - taste(this.name, b.id))[0];
      if (!pick || (this.budget && !this.budget.canSpend(Number(pick.price)))) return null;
      const r = await this.api('POST', `/api/v1/furniture/${encodeURIComponent(pick.id)}/purchase`, undefined, { idem: true }).catch(() => null);
      if (!r?.ok) { this.log(`가구 사기 실패 (${r?.json?.code ?? r?.status ?? 'network'})`); return null; }
      itemId = pick.id;
    }
    const spot = FURNITURE_SPOTS.find(([x, z]) => Math.abs(x) <= room.halfX - 1 && Math.abs(z) <= room.halfZ - 1
      && !items.some((i) => Math.hypot(Number(i.x) - x, Number(i.z) - z) < 1));
    if (!spot) return null;
    const save = await this.api('PUT', `/api/v1/spaces/${encodeURIComponent(home.spaceId)}/placements`, {
      layoutVersion: layout.json?.layoutVersion ?? 0,
      items: [...items.map((i) => ({ itemId: i.itemId, x: i.x, z: i.z, rot: i.rot ?? 0, floor: i.floor ?? 0, shelf: i.shelf ?? 0 })), { itemId, x: spot[0], z: spot[1], rot: 0, floor: 0, shelf: 0 }],
    }).catch(() => null);
    if (!save?.ok) { this.log(`가구 놓기 실패 (${save?.json?.code ?? save?.status ?? 'network'})`); return null; }
    return { itemId, x: spot[0], z: spot[1] };
  }

  /** 내 집에 가서 생활하고 나온다 */
  async live({ travel, stop = () => false, onShown = () => {} }) {
    await this.refresh(true);
    const home = this.ownHome();
    if (!home) {
      this.refreshedAt = 0;
      return this.fail(this.mine?.placement ? 'OWNERSHIP_MISMATCH' : 'NO_HOME', this.mine?.placement ? '집 주인 · 자리가 원장과 안 맞아 들어가지 않음' : '세운 집이 없음');
    }
    const { x, z, rot } = home.placement;
    const d = homeDoor(Number(x), Number(z), Number(rot) || 0);
    const walk = this.wander.grid?.nearest?.(d.retX, d.retZ, 6) ?? { x: d.retX, z: d.retZ };
    if (!(await this.goToDoor({ walk, ret: { x: d.retX, z: d.retZ } }, travel, stop))) return this.fail('TRAVEL_FAILED', '집 앞까지 못 감');
    const enter = await this.api('POST', `/api/v1/spaces/${encodeURIComponent(home.spaceId)}/enter`,
      { returnPosition: { x: d.retX, z: d.retZ, ry: d.retYaw } }).catch(() => null);
    if (!enter?.ok) return this.fail(failureCodeOf(enter), `집에 못 들어감 (${enter?.json?.code ?? enter?.status ?? 'network'})`);
    if (enter.json?.canEdit === false) {
      await this.api('POST', `/api/v1/spaces/${encodeURIComponent(home.spaceId)}/exit`).catch(() => null);
      return this.fail('OWNERSHIP_MISMATCH', '서버가 내 집이 아니라고 함');
    }
    const w = this.wander, room = roomOf(Number(enter.json?.homeLevel) || home.homeLevel);
    const done = [];
    try {
      w.place = `space:${home.spaceId}`;
      w.teleportRaw(0, room.halfZ - 1.2, null);
      w.yaw = Math.PI;
      onShown('home');
      this.log('🏡 집에 들어감');
      // 쉬기: 방 안을 천천히 돌아다니다 멈춰 선다
      for (let k = 0; k < 2 && !stop(); k++) {
        await this.walkInside(this.rand(-room.halfX + 1.2, room.halfX - 1.2), this.rand(-room.halfZ + 1.2, room.halfZ - 1.5), stop);
        await this.sleep(this.rand(15_000, 40_000));
      }
      done.push('쉬기');
      // 가구 정리: 사 두고 안 놓은 가구나 새 가구 하나
      const put = !stop() ? await this.decorate(home, room) : null;
      if (put) {
        await this.walkInside(put.x, put.z + 0.9, stop);
        await this.sleep(this.rand(4000, 9000));
        done.push(`가구 ${put.itemId} 놓기`);
      }
      await this.walkInside(0, room.halfZ - 1.2, stop);
    } finally {
      await this.api('POST', `/api/v1/spaces/${encodeURIComponent(home.spaceId)}/exit`).catch(() => null);
      w.path = null;
      w.place = 'world';
      w.teleportRaw(d.retX, d.retZ, null);
      w.yaw = d.retYaw;
      w.rest = this.rand(3, 8);
      this.log('🏡 집에서 나옴');
    }
    this.failures = 0;
    this.lastLifeAt = this.now();
    return { summary: `내 집에서 ${done.join(' · ')}`, count: done.length };
  }
}

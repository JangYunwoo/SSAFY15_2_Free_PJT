// ============================================================
//  저장: 서버(Spring Boot)가 기준, 서버가 꺼져 있으면 브라우저(localStorage)에 임시 저장
//  ctx.save 모양은 예전 그대로 { name, look, coins, best, dex, stamps } — 미니게임(낚시 도감 등)이 그대로 씀
// ============================================================
import { api } from '../api/client.js';
import { validLook, defaultLook, normalizeLook } from './character.js';
import { ITEMS, isFree, sellPrice, SERVICES } from '../data/catalog.js';
import { ui } from './ui.js';

// ?slot=2 처럼 주소에 붙이면 저장 칸이 따로 생김 (한 브라우저에서 주민 여럿으로 멀티플레이 해 보기)
const SLOT = new URLSearchParams(location.search).get('slot');
const KEY = `seoul-island-save-v2${SLOT ? `-${SLOT}` : ''}`;

export class Save {
  constructor() {
    let local = {};
    try { local = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* 무시 */ }
    this.data = Object.assign({ playerId: null, name: '', look: null, coins: 0, best: {}, dex: {}, stamps: {}, inventory: {}, house: [], pos: null }, local);
    this.data.look = validLook(this.data.look) ? normalizeLook(this.data.look) : defaultLook();
    this.online = false;
    this.patchT = 0;
  }
  get playerId() { return this.data.playerId; }

  writeLocal() { try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch { /* 무시 */ } }
  fromServer(p) {
    Object.assign(this.data, {
      playerId: p.id, name: p.nickname, look: validLook(p.look) ? normalizeLook(p.look) : this.data.look,
      coins: p.coins, best: p.best || {}, dex: p.dex || {}, stamps: p.stamps || {},
      inventory: p.inventory || {}, house: p.house || [],
    });
    this.online = true;
    this.writeLocal();
    this.publish();
  }
  publish() { const d = this.data; ui.set({ player: { id: d.playerId, nickname: d.name, coins: d.coins, look: d.look, inventory: d.inventory, house: d.house }, server: this.online ? 'online' : 'offline' }); }

  // 다시 들어왔을 때: 저장된 주민 id로 서버에서 불러오기
  async resume() {
    if (!this.data.playerId) { this.publish(); return false; }
    try { this.fromServer(await api.getPlayer(this.data.playerId)); return true; }
    catch { this.online = false; this.publish(); return !!this.data.name; }
  }

  // 주민 등록 (같은 이름이 있으면 그 주민으로 이어서)
  async login(name, look) {
    this.data.name = name; this.data.look = look;
    try { this.fromServer(await api.login(name, look)); }
    catch { this.online = false; this.writeLocal(); this.publish(); }
  }

  // 서버가 알려 준 벨 잔액 반영 (퀘스트 보상 등)
  setCoins(balance) { if (!Number.isFinite(balance)) return; this.data.coins = balance; this.writeLocal(); this.publish(); }

  // 마지막 위치 (섬 위 자리): 이어하기 하면 여기서 시작
  //  지금은 이 브라우저에만 저장. 서버 API(PUT /api/v1/me/world-position)가 생기면 여기서 같이 보냄
  //  다른 주민으로 바꾸면 쓰지 않게 이름을 같이 적어 둠
  savePosition(x, z, ry) {
    this.data.pos = { name: this.data.name, x: +x.toFixed(2), z: +z.toFixed(2), ry: +ry.toFixed(2) };
    this.writeLocal();
  }
  lastPosition() {
    const p = this.data.pos;
    return p && p.name === this.data.name && Number.isFinite(p.x) && Number.isFinite(p.z) ? p : null;
  }

  // 도감·생김새 바뀜 → 잠깐 모았다가 서버에 저장
  persist() {
    this.writeLocal();
    if (!this.online) return;
    clearTimeout(this.patchT);
    this.patchT = setTimeout(() => { api.update(this.data.playerId, { dex: this.data.dex }).catch(() => {}); }, 800);
  }

  // 미니게임 결과
  async submit(gameId, score, coins) {
    const d = this.data, prev = d.best[gameId] || 0;
    if (this.online) {
      try {
        const r = await api.submitRecord(d.playerId, { gameId, score, coins });
        this.fromServer(r.player);
        return { best: r.bestScore, isBest: r.newBest, myRank: r.rank };
      } catch { this.online = false; }
    }
    d.best[gameId] = Math.max(prev, score); d.coins += coins;
    this.writeLocal(); this.publish();
    return { best: d.best[gameId], isBest: score > prev, myRank: null };
  }

  async spend(amount, reason) {
    const d = this.data;
    if (amount > d.coins) return false;
    if (this.online) {
      try { this.fromServer(await api.spend(d.playerId, amount, reason)); return true; }
      catch (e) { if (e.status === 400) return false; this.online = false; }
    }
    d.coins -= amount; this.writeLocal(); this.publish();
    return true;
  }

  // 처음 한 번만 받는 도장 → 받았으면 보상 벨 수, 이미 받았으면 0
  async stamp(stampId, reward) {
    const d = this.data;
    if (d.stamps[stampId]) return 0;
    if (this.online) {
      try { const r = await api.stamp(d.playerId, stampId); this.fromServer(r.player); return r.reward; }
      catch { this.online = false; }
    }
    d.stamps[stampId] = true; d.coins += reward; this.writeLocal(); this.publish();
    return reward;
  }

  // ---------- 상점 ----------
  owned(id) { return isFree(id) ? 1 : (this.data.inventory[id] || 0); }
  inUse(id) {
    const it = ITEMS[id]; if (!it) return 0;
    if (it.kind === 'furniture') return this.data.house.filter((h) => h.itemId === id).length;
    return this.data.look[it.kind] === id ? 1 : 0;
  }
  // 서버가 거절하면 { ok:false, message }, 성공하면 { ok:true }
  async trade(fn, local) {
    if (this.online) {
      try { this.fromServer(await fn()); return { ok: true }; }
      catch (e) { if (e.status) return { ok: false, message: e.message }; this.online = false; }
    }
    const msg = local();
    this.writeLocal(); this.publish();
    return msg ? { ok: false, message: msg } : { ok: true };
  }
  buy(itemId, count = 1) {
    const it = ITEMS[itemId], d = this.data;
    return this.trade(() => api.buy(d.playerId, itemId, count), () => {
      if (it.price * count > d.coins) return '벨이 모자라요';
      d.coins -= it.price * count; d.inventory[itemId] = (d.inventory[itemId] || 0) + count; return null;
    });
  }
  sell(itemId, count = 1) {
    const it = ITEMS[itemId], d = this.data;
    return this.trade(() => api.sell(d.playerId, itemId, count), () => {
      if ((d.inventory[itemId] || 0) - this.inUse(itemId) < count) return this.inUse(itemId) ? (it.kind === 'furniture' ? '집에 놓인 가구는 팔 수 없어요. 먼저 치워 주세요' : '입고 있는 옷은 팔 수 없어요') : '가진 물건이 모자라요';
      d.inventory[itemId] -= count; d.coins += sellPrice(it) * count; return null;
    });
  }
  // service: wear(무료) · clinic(얼굴) · salon(머리)
  changeLook(patch, service) {
    const d = this.data;
    return this.trade(() => api.look(d.playerId, patch, service), () => {
      let cost = 0;
      if (service === 'clinic' && ['eyes', 'mouth', 'brows', 'cheek'].some((k) => k in patch && patch[k] !== d.look[k])) cost = SERVICES.face.price;
      if (service === 'salon') {
        if ('hairStyle' in patch && patch.hairStyle !== d.look.hairStyle) cost += SERVICES.hair.price;
        const ck = d.look.type === 'human' ? 'hair' : 'fur';
        if (ck in patch && patch[ck] !== d.look[ck]) cost += SERVICES.dye.price;
      }
      if (service === 'wear' && Object.entries(patch).some(([, id]) => !this.owned(id))) return '가지고 있지 않은 옷이에요';
      if (cost > d.coins) return '벨이 모자라요';
      d.coins -= cost; d.look = { ...d.look, ...patch }; return null;
    });
  }
  saveHouse(items) {
    const d = this.data;
    d.house = items.map((h) => ({ ...h }));
    this.writeLocal(); this.publish();
    if (!this.online) return;
    clearTimeout(this.houseT);
    this.houseT = setTimeout(() => { api.house(d.playerId, d.house).catch(() => {}); }, 600);
  }

  async ranking(gameId) {
    if (!this.online) return null;
    try { return await api.ranking(gameId); } catch { return null; }
  }
}

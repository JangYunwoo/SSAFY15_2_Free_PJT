// ============================================================
//  회원 경제는 서버 기준. 손님 체험과 회원별 외모·위치는 별도 로컬 저장.
//  ctx.save 모양은 예전 그대로 { name, look, coins, best, dex, stamps } — 미니게임(낚시 도감 등)이 그대로 씀
// ============================================================
import { authApi } from '../api/authApi.js';
import { validLook, defaultLook, normalizeLook } from './character.js';
import { ITEMS, isFree, sellPrice, SERVICES } from '../data/catalog.js';
import { ui, toast } from './ui.js';

// ?slot=2 처럼 주소에 붙이면 저장 칸이 따로 생김 (한 브라우저에서 주민 여럿으로 멀티플레이 해 보기)
const SLOT = new URLSearchParams(location.search).get('slot');
const MEMBER = 'seoul-island-member-v1';
const LIMITED = '회원의 상점·이동 비용·미니게임 보상은 아직 연결 중이에요. 과일 퀘스트로 벨을 모아 주세요.';
const blank = () => ({ playerId: null, name: '', look: defaultLook(), coins: 0, best: {}, dex: {}, stamps: {}, inventory: {}, house: [], pos: null });
const KEY = `seoul-island-save-v2${SLOT ? `-${SLOT}` : ''}`;

export class Save {
  constructor() {
    let local = {};
    try { local = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* 무시 */ }
    this.data = Object.assign({ playerId: null, name: '', look: null, coins: 0, best: {}, dex: {}, stamps: {}, inventory: {}, house: [], pos: null }, local);
    this.data.look = validLook(this.data.look) ? normalizeLook(this.data.look) : defaultLook();
    this.online = false;
    this.member = false; this.authenticated = false; this.owner = 0;
    try {
      const last = JSON.parse(localStorage.getItem(MEMBER));
      if (last?.id) { this.adoptMember({ player: { ...last, coinBalance: 0 } }); this.authenticated = false; this.online = false; }
    } catch { /* 저장소를 쓸 수 없어도 세션으로 확인 */ }
  }
  get playerId() { return this.data.playerId; }

  writeLocal() {
    try {
      if (this.member) {
        const d = this.data;
        localStorage.setItem(`${MEMBER}:${d.playerId}`, JSON.stringify({ look: d.look, pos: d.pos, best: d.best, dex: d.dex, house: d.house }));
      } else localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch { /* 저장소 용량/권한 */ }
  }
  adoptMember(me) {
    const p = me.player;
    let local = {};
    try { local = JSON.parse(localStorage.getItem(`${MEMBER}:${p.id}`)) || {}; } catch { /* 무시 */ }
    this.owner++; this.member = true; this.authenticated = true; this.online = true;
    Object.assign(this.data, blank(), local, { playerId: p.id, name: p.nickname, coins: p.coinBalance, inventory: {}, stamps: {} });
    this.data.look = validLook(this.data.look) ? normalizeLook(this.data.look) : defaultLook();
    try { localStorage.setItem(MEMBER, JSON.stringify({ id: p.id, nickname: p.nickname })); } catch { /* 무시 */ }
    this.publish();
  }
  guest() {
    this.owner++; this.member = false; this.authenticated = false; this.online = false;
    let local = {};
    try { local = JSON.parse(localStorage.getItem(KEY)) || {}; localStorage.removeItem(MEMBER); } catch { /* 무시 */ }
    Object.assign(this.data, blank(), local);
    this.data.look = validLook(this.data.look) ? normalizeLook(this.data.look) : defaultLook();
    this.publish();
  }
  expire() {
    this.owner++; this.authenticated = false; this.online = false;
    this.data.coins = 0; this.data.inventory = {}; this.publish();
  }
  publish() {
    const d = this.data;
    ui.set({ player: { id: d.playerId, nickname: d.name, coins: d.coins, look: d.look, inventory: d.inventory, house: d.house },
      account: this.member ? { id: d.playerId, nickname: d.name, authenticated: this.authenticated } : null, server: this.online ? 'online' : 'offline' });
  }
  async resume() {
    try { this.adoptMember(await authApi.me()); }
    catch (e) {
      // 연결 실패는 로그아웃이 아니다. 이전 회원은 잠긴 상태로 보존한다.
      if (e.status === 401 && this.member) this.expire();
      this.publish();
    }
    return !!this.data.name;
  }
  async login(name, look) {
    if (this.member) {
      if (!this.authenticated) throw new Error('다시 로그인해 주세요.');
      this.data.look = look;
    } else { this.data.name = name; this.data.look = look; }
    this.writeLocal(); this.publish();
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
  }

  // 미니게임 결과
  async submit(gameId, score, coins) {
    const d = this.data, prev = d.best[gameId] || 0;
    if (this.member) { d.best[gameId] = Math.max(prev, score); this.writeLocal(); return { best: d.best[gameId], isBest: score > prev, myRank: null, grantedCoins: 0, message: LIMITED }; }
    d.best[gameId] = Math.max(prev, score); d.coins += coins;
    this.writeLocal(); this.publish();
    return { best: d.best[gameId], isBest: score > prev, myRank: null };
  }

  async spend(amount) {
    if (this.member) { toast(LIMITED); return false; }
    const d = this.data;
    if (amount > d.coins) return false;
    d.coins -= amount; this.writeLocal(); this.publish();
    return true;
  }

  // 처음 한 번만 받는 도장 → 받았으면 보상 벨 수, 이미 받았으면 0
  async stamp(stampId, reward) {
    if (this.member) { toast(LIMITED); return 0; }
    const d = this.data;
    if (d.stamps[stampId]) return 0;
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
  async trade(local) {
    if (this.member) return { ok: false, message: LIMITED };
    const msg = local();
    this.writeLocal(); this.publish();
    return msg ? { ok: false, message: msg } : { ok: true };
  }
  buy(itemId, count = 1) {
    const it = ITEMS[itemId], d = this.data;
    return this.trade(() => {
      if (it.price * count > d.coins) return '벨이 모자라요';
      d.coins -= it.price * count; d.inventory[itemId] = (d.inventory[itemId] || 0) + count; return null;
    });
  }
  sell(itemId, count = 1) {
    const it = ITEMS[itemId], d = this.data;
    return this.trade(() => {
      if ((d.inventory[itemId] || 0) - this.inUse(itemId) < count) return this.inUse(itemId) ? (it.kind === 'furniture' ? '집에 놓인 가구는 팔 수 없어요. 먼저 치워 주세요' : '입고 있는 옷은 팔 수 없어요') : '가진 물건이 모자라요';
      d.inventory[itemId] -= count; d.coins += sellPrice(it) * count; return null;
    });
  }
  // service: wear(무료) · clinic(얼굴) · salon(머리)
  changeLook(patch, service) {
    const d = this.data;
    if (this.member && service === 'wear') {
      if (Object.entries(patch).some(([, id]) => !this.owned(id))) return { ok: false, message: '가지고 있지 않은 옷이에요' };
      d.look = { ...d.look, ...patch }; this.writeLocal(); this.publish(); return { ok: true };
    }
    return this.trade(() => {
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
  }

  async ranking() { return null; }
}

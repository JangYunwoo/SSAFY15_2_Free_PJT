// ============================================================
//  회원 경제·외모·위치·기록은 서버 기준 (브라우저 저장소는 쓰지 않음).
//  손님은 로그인하지 않았으니 이번 판 메모리에만 둠 (새로고침하면 처음부터)
//  ctx.save 모양은 예전 그대로 { name, look, coins, best, dex, stamps } — 미니게임(낚시 도감 등)이 그대로 씀
// ============================================================
import { authApi } from '../api/authApi.js';
import { profileApi } from '../api/profileApi.js';
import { walletApi } from '../api/walletApi.js';
import { call, newKey } from '../api/v1.js';
import { gameApi } from '../api/gameApi.js';
import { MinigameTickets } from './minigameTickets.js';
import { validLook, defaultLook, normalizeLook } from './character.js';
import { ITEMS, isFree, sellPrice, SERVICES } from '../data/catalog.js';
import { prefs } from './prefs.js';
import { ui, toast } from './ui.js';
import { customizationApi } from '../api/customizationApi.js';
import { CLINIC_PARTS, clinicItem, CUSTOM_ITEMS } from '../data/customization.js';

const LIMITED = '회원의 미니게임 보상은 아직 연결 중이에요. 과일 퀘스트로 벨을 모아 주세요.';
const SUBMIT_FAILED = '이번 판 기록을 서버에 보내지 못했어요. 잠시 뒤 다시 해 주세요.';
const blank = () => ({ playerId: null, name: '', look: defaultLook(), coins: 0, best: {}, dex: {}, stamps: {}, inventory: {}, house: [], pos: null });
const SAVE_DELAY = 1000; // 바뀐 칸을 이만큼 모았다가 한 번에 서버로

export class Save {
  constructor() {
    this.data = blank();
    this.guestData = null; // 회원으로 들어가는 동안 손님 기록을 잠깐 맡아 둠 (로그아웃하면 돌려줌)
    this.online = false;
    this.customReady = false; this.customBusy = false; this.pendingCustom = new Map();
    this.member = false; this.authenticated = false; this.owner = 0;
    this.role = null;
    this.coinRevision = 0;
    this.loaded = false; // 서버 프로필을 읽었을 때만 저장 (못 읽었는데 기본값으로 덮어쓰지 않게)
    this.dirty = new Set(); this.timer = null;
    this.tickets = new MinigameTickets(gameApi); // 섬 미니게임 판 티켓 (회원)
    prefs.onChange(() => this.store('settings'));
  }
  get playerId() { return this.data.playerId; }

  // ---------- 서버 저장 ----------
  fields(names) {
    const d = this.data, out = {};
    for (const k of names) {
      if (k === 'position') out.position = d.pos ? { x: d.pos.x, z: d.pos.z, ry: d.pos.ry } : null;
      else if (k === 'settings') out.settings = prefs.all();
      else out[k] = d[k];
    }
    return out;
  }
  // 회원이면 바뀐 칸을 기억해 뒀다가 조금 뒤 한 번에 보냄. 손님은 메모리에만
  store(...names) {
    if (!this.member || !this.authenticated || !this.loaded) return;
    names.forEach((k) => this.dirty.add(k));
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), SAVE_DELAY);
  }
  async flush(exiting = false) {
    clearTimeout(this.timer); this.timer = null;
    if (!this.dirty.size || !this.member || !this.authenticated || !this.loaded) return;
    const names = [...this.dirty], owner = this.owner;
    this.dirty.clear();
    if (exiting) { profileApi.patchOnExit(this.fields(names)); return; }
    try { await profileApi.patch(this.fields(names)); }
    catch {
      // 실패한 칸은 다음 저장 때 다시 보냄 (그사이 다른 회원으로 바뀌었으면 버림)
      if (owner === this.owner) { names.forEach((k) => this.dirty.add(k)); this.timer = setTimeout(() => this.flush(), SAVE_DELAY * 5); }
    }
  }
  reset() { clearTimeout(this.timer); this.timer = null; this.dirty.clear(); this.loaded = false; }

  async adoptMember(me) {
    const p = me.player;
    if (!this.member) this.guestData = { ...this.data, prefs: prefs.all() };
    // 로그인 응답 이후에는 쿠키가 새 계정 소유이므로 이전 계정의 저장을 보내지 않는다.
    this.reset();
    const owner = ++this.owner;
    this.member = true; this.authenticated = true; this.online = true;
    this.role = me.account?.role ?? 'USER';
    this.customReady = false; this.customBusy = false; this.pendingCustom.clear();
    this.configured = false; this.customRevision = 0;
    this.profileLook = null; this.printLook = null; this.customLook = null;
    this.coinRevision += 1;
    Object.assign(this.data, blank(), { playerId: p.id, name: p.nickname, coins: p.coinBalance });
    prefs.replace({});
    try {
      const pr = await profileApi.get();
      if (owner !== this.owner) return;
      Object.assign(this.data, { look: pr.look, best: pr.best || {}, dex: pr.dex || {}, house: pr.house || [], pos: pr.position ? { name: p.nickname, ...pr.position } : null });
      this.profileLook = validLook(pr.look) ? normalizeLook(pr.look) : null;
      // Generated clothing is restored only from design_applications via customization state.
      this.printLook = null;
      prefs.replace(pr.settings || {});
      this.loaded = true;
    } catch { /* 프로필을 못 읽으면 이번 판은 저장하지 않음 (서버의 기록을 기본값으로 덮지 않게) */ }
    if (owner !== this.owner) return;
    this.data.look = validLook(this.data.look) ? normalizeLook(this.data.look) : defaultLook();
    this.publish();
  }
  guest() {
    this.reset();
    this.owner++; this.coinRevision += 1; this.member = false; this.authenticated = false; this.online = false; this.role = null;
    this.customReady = false; this.customBusy = false; this.pendingCustom.clear();
    this.configured = false; this.profileLook = null; this.printLook = null; this.customLook = null;
    const { prefs: kept = {}, ...back } = this.guestData || {};
    this.guestData = null;
    Object.assign(this.data, blank(), back);
    prefs.replace(kept);
    this.data.look = validLook(this.data.look) ? normalizeLook(this.data.look) : defaultLook();
    this.publish();
  }
  expire() {
    this.reset();
    this.owner++; this.coinRevision += 1; this.authenticated = false; this.online = false; this.role = null;
    this.customReady = false; this.customBusy = false;
    this.data.coins = 0; this.data.inventory = {}; this.publish();
  }
  publish() {
    const d = this.data;
    ui.set({ player: { id: d.playerId, nickname: d.name, coins: d.coins, look: d.look, inventory: d.inventory, house: d.house,
      member: this.member, customReady: this.customReady, customBusy: this.customBusy },
      account: this.member ? { id: d.playerId, nickname: d.name, role: this.role, authenticated: this.authenticated } : null, server: this.online ? 'online' : 'offline' });
  }
  async resume() {
    try { await this.adoptMember(await authApi.me()); await this.loadCustomization(); }
    catch (e) {
      // 연결 실패는 로그아웃이 아니다. 이미 회원이었으면 잠긴 상태로 보존한다.
      if (e.status === 401 && this.member) this.expire();
      this.publish();
    }
    return !!this.data.name;
  }
  async login(name, look) {
    if (this.member) {
      const owner = this.owner;
      if (!this.authenticated) throw new Error('다시 로그인해 주세요.');
      const nickname = name.trim();
      if (nickname !== this.data.name) {
        const me = await call('PATCH', '/me/onboarding/nickname', { nickname });
        if (owner !== this.owner || !this.authenticated) throw new Error('로그인 상태가 바뀌었어요.');
        this.data.name = me.player.nickname;
        if (this.data.pos) this.data.pos = { ...this.data.pos, name: me.player.nickname };
      }
      if (!this.customReady) await this.loadCustomization();
      if (owner !== this.owner || !this.authenticated) throw new Error('로그인 상태가 바뀌었어요.');
      if (!this.configured) {
        const state = await customizationApi.initialize(look);
        if (owner !== this.owner) throw new Error('로그인 상태가 바뀌었어요.');
        this.applyCustomization(state); this.store('look');
      }
    } else { this.data.name = name; this.data.look = look; }
    this.publish();
  }

  // 서버가 알려 준 벨 잔액 반영 (퀘스트 보상 등)
  setCoins(balance) { if (!Number.isFinite(balance)) return; this.coinRevision += 1; this.data.coins = balance; this.publish(); }
  async refreshCoins() {
    if (!this.member || !this.authenticated) return;
    const owner = this.owner, revision = this.coinRevision;
    const wallet = await walletApi.wallet();
    if (owner !== this.owner || revision !== this.coinRevision) return;
    this.setCoins(wallet?.coinBalance);
  }

  async renameNickname(nickname) {
    if (!this.member || !this.authenticated) return { ok: false, message: '로그인해 주세요.' };
    const owner = this.owner;
    try {
      const me = await authApi.renameNickname(nickname.trim());
      if (owner !== this.owner || !this.authenticated) return { ok: false, message: '로그인 상태가 바뀌었어요.' };
      this.data.name = me.player.nickname;
      this.data.coins = me.player.coinBalance;
      this.coinRevision += 1;
      if (this.data.pos) this.data.pos = { ...this.data.pos, name: me.player.nickname };
      this.publish();
      return { ok: true, nickname: me.player.nickname, coinBalance: me.player.coinBalance };
    } catch (error) {
      if (error?.details?.coinBalance != null) this.setCoins(error.details.coinBalance);
      return { ok: false, message: error?.message || '닉네임을 바꾸지 못했어요.' };
    }
  }

  // 마지막 위치 (섬 위 자리): 이어하기 하면 여기서 시작
  //  회원은 서버(players.last_position)에 저장 · 다른 주민으로 바꾸면 쓰지 않게 이름을 같이 적어 둠
  savePosition(x, z, ry) {
    this.data.pos = { name: this.data.name, x: +x.toFixed(2), z: +z.toFixed(2), ry: +ry.toFixed(2) };
    this.store('position');
  }
  lastPosition() {
    const p = this.data.pos;
    return p && p.name === this.data.name && Number.isFinite(p.x) && Number.isFinite(p.z) ? p : null;
  }

  // 도감·생김새 바뀜 → 잠깐 모았다가 서버에 저장
  persist() {
    this.store('dex', 'look');
  }

  // 미니게임 한 판 시작 (base.js start → engine onStart): 회원이면 서버 판 티켓을 받아 둠
  startGame(gameId, inputMode = null) {
    if (this.member && this.authenticated) this.tickets.start(gameId, inputMode);
    else this.tickets.clear();
  }

  // 미니게임 결과. 회원: 티켓 + 점수를 서버로 → 서버가 벨 계산(하루 한도) · 검증. 손님: 이번 접속 메모리에만 (coins = 화면 공식)
  async submit(gameId, score, coins) {
    const d = this.data, prev = d.best[gameId] || 0;
    if (this.member) {
      d.best[gameId] = Math.max(prev, score); this.store('best');
      if (!this.authenticated) return { best: d.best[gameId], isBest: score > prev, myRank: null, grantedCoins: 0, message: '다시 로그인하면 미니게임 벨을 받을 수 있어요.' };
      const owner = this.owner;
      try {
        const r = await this.tickets.submit(gameId, score);
        if (owner !== this.owner) return { best: d.best[gameId], isBest: false, myRank: null, grantedCoins: 0 };
        this.setCoins(r.coinBalance);
        if (r.best > d.best[gameId]) { d.best[gameId] = r.best; this.store('best'); }
        return { best: Math.max(d.best[gameId], r.best || 0), isBest: score > prev, myRank: null, grantedCoins: r.coins || 0, message: r.message || null };
      } catch {
        return { best: d.best[gameId], isBest: score > prev, myRank: null, grantedCoins: 0, message: SUBMIT_FAILED };
      }
    }
    d.best[gameId] = Math.max(prev, score); d.coins += coins;
    this.publish();
    return { best: d.best[gameId], isBest: score > prev, myRank: null };
  }

  async spend(amount) {
    if (this.member) { toast(LIMITED); return false; }
    const d = this.data;
    if (amount > d.coins) return false;
    d.coins -= amount; this.publish();
    return true;
  }

  // 택시 요금 → { ok } 또는 { ok:false, message }
  //  회원은 서버 원장에서 빠지고 남은 벨을 받아 옴. 응답을 못 받은 같은 요청은 같은 키로 다시 보내 두 번 빠지지 않게
  // at: 내릴 자리 { x, z } (일반 목적지) — 서버가 요금을 다시 계산하는 데 씀
  async rideTaxi(destination, fare, parcelId, at, placeCode) {
    if (!this.member) return (await this.spend(fare)) ? { ok: true } : { ok: false, message: '벨이 모자라요' };
    if (!this.authenticated) return { ok: false, message: '다시 로그인해 주세요.' };
    const spot = parcelId || !at ? null : { x: Math.round(at.x * 100) / 100, z: Math.round(at.z * 100) / 100 };
    const owner = this.owner, req = `${owner}:${destination}:${fare}:${parcelId || ""}:${spot ? `${spot.x},${spot.z}` : ''}`;
    if (this.taxiPending?.req !== req) this.taxiPending = { req, key: newKey() };
    try {
      const r = await walletApi.rideTaxi(destination, fare, this.taxiPending.key, parcelId, spot, placeCode);
      this.taxiPending = null;
      if (owner !== this.owner) return { ok: false };
      this.setCoins(r.coinBalance);
      return { ok: true };
    } catch (e) {
      if (e.status) this.taxiPending = null; // 서버가 답한 거절은 다시 보내도 같음
      if (e.code === 'INSUFFICIENT_COIN') {
        if (owner === this.owner) this.setCoins(e.details?.coinBalance);
        return { ok: false, message: '벨이 모자라요' };
      }
      return { ok: false, message: e.message || '택시를 부르지 못했어요' };
    }
  }

  // 처음 한 번만 받는 도장 → 받았으면 보상 벨 수, 이미 받았으면 0
  async stamp(stampId, reward) {
    if (this.member) { toast(LIMITED); return 0; }
    const d = this.data;
    if (d.stamps[stampId]) return 0;
    d.stamps[stampId] = true; d.coins += reward; this.publish();
    return reward;
  }

  // ---------- 상점 ----------
  applyCustomization(state) {
    this.customLook = normalizeLook(state.look);
    Object.assign(this.data, { look: this.customLook, coins: state.coins, inventory: state.inventory, house: state.house });
    this.configured = state.configured; this.customRevision = state.revision; this.customReady = true;
    this.publish();
  }
  async loadCustomization() {
    const owner = this.owner;
    let state = await customizationApi.state();
    if (owner !== this.owner || !this.member || !this.authenticated) return;
    if (!state.configured && this.profileLook) {
      state = await customizationApi.initialize(this.profileLook);
      if (owner !== this.owner || !this.member || !this.authenticated) return;
    }
    this.applyCustomization(state);
  }
  async memberAction(signature, action) {
    if (!this.authenticated) return { ok: false, message: '다시 로그인해 주세요.' };
    if (this.customBusy) return { ok: false, message: '처리 중이에요. 잠시 기다려 주세요.' };
    this.customBusy = true; this.publish(); const owner = this.owner;
    const key = this.pendingCustom.get(signature) || newKey(); this.pendingCustom.set(signature, key);
    try {
      if (!this.customReady) await this.loadCustomization();
      if (owner !== this.owner || !this.authenticated) return { ok: false, message: '로그인 상태가 바뀌었어요.' };
      await action(key);
      // Replayed purchase responses can contain an older snapshot. Reload current state.
      if (owner !== this.owner) return { ok: false, message: '로그인 상태가 바뀌었어요.' };
      await this.loadCustomization(); this.pendingCustom.delete(signature);
      return { ok: true };
    } catch (e) {
      if (owner === this.owner && e.status && e.status !== 0) this.pendingCustom.delete(signature);
      if (['LAYOUT_CHANGED', 'CUSTOMIZATION_CHANGED'].includes(e.code) && owner === this.owner) await this.loadCustomization().catch(() => {});
      return { ok: false, code: e.code, message: e.message || '저장하지 못했어요. 다시 시도해 주세요.' };
    } finally { if (owner === this.owner) { this.customBusy = false; this.publish(); } }
  }
  async applyDrawnHair(creationId) {
    return this.memberAction(`drawn-hair:${creationId}`, (key) => customizationApi.applyDrawnHair(creationId, this.customRevision, key));
  }
  async applyDrawnTop(creationId) {
    return this.memberAction(`drawn-top:${creationId}`, (key) => customizationApi.applyDrawnTop(creationId, this.customRevision, key));
  }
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
    this.publish();
    return msg ? { ok: false, message: msg } : { ok: true };
  }
  buy(itemId, count = 1) {
    if (this.member) return this.memberAction(`buy:${itemId}:${count}`, (key) => customizationApi.buy(itemId, count, key));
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
  // 👗 피팅룸 한 번에 구매 (회원): 없는 것을 사고 착장 그대로 장착 · 벨이 모자라면 서버가 아무것도 안 바꾸고 부족한 벨을 알려 줌
  checkout(outfit) {
    if (!this.member) return Promise.resolve({ ok: false, message: '피팅룸 구매는 회원만 할 수 있어요.' });
    const sorted = Object.fromEntries(Object.entries(outfit).sort(([a], [b]) => a.localeCompare(b)));
    return this.memberAction(`checkout:${JSON.stringify(sorted)}`, (key) => customizationApi.checkout(sorted, key)).then((result) => {
      if (result.ok && (('top' in outfit && outfit.top !== 'tee') || ('onepiece' in outfit && outfit.onepiece !== 'none'))) {
        this.printLook = null; this.data.look = { ...this.customLook }; this.store('look'); this.publish();
      }
      return result;
    });
  }
  // 🎁 세트 구매 (회원): 없는 것을 할인가로 사고 세트 전체를 장착 · 세트에 윗옷 · 한벌옷이 있으면 그려 입던 앞판은 벗음
  buySet(set) {
    if (!this.member) return Promise.resolve({ ok: false, message: '세트 구매는 회원만 할 수 있어요.' });
    return this.memberAction(`set:${set.id}`, (key) => customizationApi.buySet(set.id, key)).then((result) => {
      if (result.ok && set.items.some((id) => ['top', 'onepiece'].includes(CUSTOM_ITEMS[id]?.slot))) {
        this.printLook = null; this.data.look = { ...this.customLook }; this.store('look'); this.publish();
      }
      return result;
    });
  }
  // service: wear(무료) · clinic(얼굴) · salon(머리)
  changeLook(patch, service) {
    const d = this.data;
    if (this.member) {
      const entries = Object.entries(patch);
      if (entries.length !== 1 || service !== 'wear') return { ok: false, message: '상점에서 아이템을 구매한 뒤 장착해 주세요.' };
      const [slot, itemId] = entries[0];
      return this.memberAction(`equip:${slot}:${itemId}`, (key) => customizationApi.equip(slot, itemId, key)).then((result) => {
        if (result.ok && (slot === 'top' || slot === 'onepiece')) { // 그려 입던 앞판(반팔 티)은 다른 윗옷 · 한벌옷을 입으면 벗음
          this.printLook = null; d.look = { ...this.customLook }; this.store('look'); this.publish();
        }
        return result;
      });
    }
    return this.trade(() => {
      let cost = 0;
      // 성형외과(손님): 바뀐 눈썹 · 눈 · 코 · 입 · 볼마다 그 모양 값 · 기본 코로 돌아가기는 무료 (기본 눈썹 · 눈 · 입 · 볼은 옷장에서)
      if (service === 'clinic') {
        for (const [, k] of CLINIC_PARTS) {
          if (!(k in patch) || patch[k] === d.look[k] || (k === 'nose' && patch[k] === 'base')) continue;
          const it = clinicItem(k, patch[k]);
          if (!it) return '성형외과에서 고를 수 없는 모양이에요';
          cost += it.price;
        }
      }
      if (service === 'salon') {
        if ('hairStyle' in patch && patch.hairStyle !== d.look.hairStyle) cost += SERVICES.hair.price;
        const ck = d.look.type === 'human' ? 'hair' : 'fur';
        if (ck in patch && patch[ck] !== d.look[ck]) cost += SERVICES.dye.price;
      }
      if (service === 'wear' && Object.entries(patch).some(([, id]) => !this.owned(id))) return '가지고 있지 않은 옷이에요';
      if (cost > d.coins) return '벨이 모자라요';
      d.coins -= cost; d.look = wearing(d.look, patch); return null;
    });
  }
  // 👕 옷장: 기본 모습 무료로 바꾸기 (얼굴 부위 · 머리 모양 · 피부/털/머리/신발/바지 색)
  //  눈썹 · 눈 · 입 · 볼을 고르면 그 부위 성형외과 아이템을, 머리 모양을 고르면 헤어 아이템을 벗음 (서버와 같은 규칙)
  changeBase(patch) {
    if (this.member) return this.memberAction(`base:${JSON.stringify(patch)}`, (key) => customizationApi.base(patch, key));
    const d = this.data, next = { ...d.look, ...patch };
    if ('brows' in patch) next.browItem = 'none';
    if ('eyes' in patch) next.eyeItem = 'none';
    if ('mouth' in patch) next.mouthItem = 'none';
    if ('cheek' in patch) next.cheekItem = 'none';
    if ('hairStyle' in patch) next.hairItem = 'none';
    d.look = next; this.store('look'); this.publish();
    return Promise.resolve({ ok: true });
  }
  // 👕 코디: 회원은 서버에 (10개까지), 손님은 이번 판에만
  //  outfit = 회원 { top, bottom, onepiece, outer, neckAcc, hat, faceAcc, backAcc, shoe, pants } · 손님 { top, bottom, hat, acc, shoe, pants }
  async outfits() {
    if (this.member) return customizationApi.outfits();
    return { items: [...(this.guestOutfits ||= [])], limit: 10 };
  }
  async saveOutfit(name) {
    if (this.member) {
      try { const r = await customizationApi.saveOutfit(name); return { ok: true, outfit: r }; }
      catch (e) { return { ok: false, message: e.message || '저장하지 못했어요' }; }
    }
    const list = (this.guestOutfits ||= []), l = this.data.look;
    if (list.length >= 10) return { ok: false, message: '코디는 10개까지 저장할 수 있어요. 안 쓰는 코디를 지워 주세요.' };
    const outfit = { id: `g${Date.now()}`, name: name.trim().slice(0, 20), at: new Date().toISOString(),
      outfit: { top: l.top || 'tee', bottom: l.bottom || 'pants', hat: l.hat || 'none', acc: l.acc || 'none', shoe: l.shoe, pants: l.pants } };
    list.push(outfit);
    return { ok: true, outfit };
  }
  async deleteOutfit(id) {
    if (this.member) { try { await customizationApi.deleteOutfit(id); return { ok: true }; } catch (e) { return { ok: false, message: e.message }; } }
    this.guestOutfits = (this.guestOutfits || []).filter((o) => o.id !== id);
    return { ok: true };
  }
  async wearOutfit(o) {
    if (this.member) {
      let missing = [];
      const r = await this.memberAction(`outfit:${o.id}`, async (key) => { missing = (await customizationApi.wearOutfit(o.id, key)).missing || []; });
      if (r.ok) this.printLook = null, this.data.look = { ...this.customLook }, this.store('look'), this.publish();
      return { ...r, missing };
    }
    const d = this.data, f = o.outfit, patch = {}, missing = [];
    for (const slot of ['top', 'bottom', 'hat', 'acc']) {
      const id = f[slot]; if (!id) continue;
      if (this.owned(id)) patch[slot] = id; else missing.push(id);
    }
    for (const c of ['shoe', 'pants']) if (f[c]) patch[c] = f[c];
    d.look = wearing(d.look, patch); this.store('look'); this.publish();
    return { ok: true, missing };
  }
  // 직접 그린(또는 산) 윗옷 입기: 반팔 티 + 바탕색 + 앞판 그림 (거래소 디자인 버전 id) · 돈 안 듦
  async wearPrint(print, shirt) {
    if (this.member) {
      const signature = `design:TOP:${print || 'none'}:${shirt || ''}`;
      return this.memberAction(signature, (key) => print
        ? customizationApi.applyDesign('TOP', print, this.customRevision, shirt, key)
        : customizationApi.removeDesign('TOP', this.customRevision, key));
    }
    this.printLook = { print, shirt };
    this.data.look = { ...this.data.look, top: 'tee', shirt, print };
    this.store('look'); this.publish();
    return { ok: true };
  }
  // 거래소 헤어 작품 쓰기 (헤어살롱): 머리 모양은 서버가 그림에 맞춰 바꿈 · 회원만 (그림은 서버에서 받아 옴)
  async wearHairPrint(print) {
    if (!this.member) return { ok: false };
    const signature = `design:HAIR:${print || 'none'}`;
    return this.memberAction(signature, (key) => print
      ? customizationApi.applyDesign('HAIR', print, this.customRevision, undefined, key)
      : customizationApi.removeDesign('HAIR', this.customRevision, key));
  }
  async saveHouse(items) {
    if (this.member) {
      const snapshot = items.map((h) => ({ ...h }));
      return this.memberAction(`house:${JSON.stringify(snapshot)}`, (key) => customizationApi.house(snapshot, this.customRevision, key));
    }
    const d = this.data;
    d.house = items.map((h) => ({ ...h }));
    this.publish();
    return { ok: true };
  }

  // 미니게임 랭킹 (손님도 · 회원이면 내 순위도) → { list: [{ rank, nickname, score }], me, season, seasonEndsAt } · 못 불러오면 null
  //  period: 'all' (전체 최고 기록) | 'season' (이번 게임 시즌)
  async ranking(gameId, period = 'all') {
    try {
      const r = period === 'season' ? await gameApi.ranking(gameId, 10, 'season') : await gameApi.ranking(gameId);
      return { list: r?.items || [], me: r?.me || null, season: r?.season ?? null, seasonEndsAt: r?.seasonEndsAt ?? null };
    } catch { return null; }
  }
}

// 다른 윗옷으로 갈아입으면 그려 입던 앞판은 벗음
function wearing(look, patch) {
  const next = { ...look, ...patch };
  if ('top' in patch) delete next.print;
  return next;
}

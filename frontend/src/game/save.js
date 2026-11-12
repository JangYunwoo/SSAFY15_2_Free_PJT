// ============================================================
//  회원 경제·외모·위치·기록은 서버 기준 (브라우저 저장소는 쓰지 않음).
//  손님은 로그인하지 않았으니 이번 판 메모리에만 둠 (새로고침하면 처음부터)
//  ctx.save 모양은 예전 그대로 { name, look, coins, best, dex, stamps } — 미니게임(낚시 도감 등)이 그대로 씀
// ============================================================
import { authApi } from '../api/authApi.js';
import { profileApi } from '../api/profileApi.js';
import { walletApi } from '../api/walletApi.js';
import { COFFEE_MENU, COFFEE_PRICE } from './coffeeBuff.js';
import { call, newKey } from '../api/v1.js';
import { gameApi } from '../api/gameApi.js';
import { MinigameTickets } from './minigameTickets.js';
import { validLook, defaultLook, normalizeLook } from './character.js';
import { isFree } from '../data/catalog.js';
import { prefs } from './prefs.js';
import { ui, toast } from './ui.js';
import { customizationApi } from '../api/customizationApi.js';
import { isSwim } from '../data/customization.js';
import { rememberSwim } from './swimChange.js';

const LIMITED = '회원의 미니게임 보상은 아직 연결 중이에요. 과일 퀘스트로 냥을 모아 주세요.';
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
    this.role = null; this.nicknamePending = false;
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
    this.role = me.account?.role ?? 'USER'; this.nicknamePending = p.nicknamePending === true;
    this.customReady = false; this.customBusy = false; this.pendingCustom.clear();
    this.configured = false; this.customRevision = 0;
    this.profileLook = null; this.printLook = null; this.customLook = null;
    this.coinRevision += 1;
    Object.assign(this.data, blank(), { playerId: p.id, name: p.nickname, coins: p.coinBalance });
    this.playSeconds = Number(p.playSeconds) || 0; // 누적 플레이 시간 (서버가 섬 접속 중 1분마다 더함 · 시작 화면 이어하기 카드)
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
    this.owner++; this.coinRevision += 1; this.member = false; this.authenticated = false; this.online = false; this.role = null; this.nicknamePending = false; this.playSeconds = 0;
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
    ui.set({ player: { id: d.playerId, nickname: d.name, coins: d.coins, playSeconds: this.playSeconds || 0, look: d.look, inventory: d.inventory, house: d.house,
      member: this.member, customReady: this.customReady, customBusy: this.customBusy },
      account: this.member ? { id: d.playerId, nickname: d.name, nicknamePending: this.nicknamePending, role: this.role, authenticated: this.authenticated } : null, server: this.online ? 'online' : 'offline' });
  }
  async resume() {
    // 저장된 모습으로 캐릭터를 자동 생성하는 건 login() 에서 이름을 바꾼 뒤로 미룬다 (먼저 만들면 무료 이름 변경이 막힘)
    try {
      const session = await authApi.session(this.member);
      if (!session.authenticated) {
        if (this.member) this.expire();
        this.publish();
        return false;
      }
      await this.adoptMember(await authApi.me());
      await this.loadCustomization({ autoInit: false });
    }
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
        try {
          const me = await call('PATCH', '/me/onboarding/nickname', { nickname });
          if (owner !== this.owner || !this.authenticated) throw new Error('로그인 상태가 바뀌었어요.');
          this.data.name = me.player.nickname;
          this.nicknamePending = me.player.nicknamePending === true;
          if (this.data.pos) this.data.pos = { ...this.data.pos, name: me.player.nickname };
        } catch (e) {
          // 이미 캐릭터가 있는 계정은 무료 변경이 막힌다. 입장은 막지 않고 원래 이름으로 들어간다 (마이페이지에서 변경)
          if (e.code !== 'INVALID_STATE_TRANSITION') throw e;
        }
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

  // 서버가 알려 준 냥 잔액 반영 (퀘스트 보상 등)
  setCoins(balance) { if (!Number.isFinite(balance)) return; this.coinRevision += 1; this.data.coins = balance; this.publish(); }
  // 시작 화면으로 돌아올 때 누적 플레이 시간 다시 받기
  async refreshPlayTime() {
    if (!this.member || !this.authenticated) return;
    const owner = this.owner;
    const me = await authApi.me();
    if (owner !== this.owner || !Number.isFinite(me?.player?.playSeconds)) return;
    this.playSeconds = me.player.playSeconds;
    this.publish();
  }
  async refreshCoins() {
    if (!this.member || !this.authenticated) return;
    const owner = this.owner, revision = this.coinRevision;
    const wallet = await walletApi.wallet();
    if (owner !== this.owner || revision !== this.coinRevision) return;
    this.setCoins(wallet?.coinBalance);
  }

  async renameNickname(nickname) {
    if (!this.member || !this.authenticated) return { ok: false, message: '로그인해 주세요.' };
    const owner = this.owner, req = `${owner}:${nickname.trim()}`;
    // 응답을 못 받은 같은 변경은 같은 키로 다시 보내 10,000냥이 두 번 빠지지 않게
    if (this.renamePending?.req !== req) this.renamePending = { req, key: newKey() };
    try {
      const me = await authApi.renameNickname(nickname.trim(), this.renamePending.key);
      this.renamePending = null;
      if (owner !== this.owner || !this.authenticated) return { ok: false, message: '로그인 상태가 바뀌었어요.' };
      this.data.name = me.player.nickname;
      this.nicknamePending = me.player.nicknamePending === true;
      this.data.coins = me.player.coinBalance;
      this.coinRevision += 1;
      if (this.data.pos) this.data.pos = { ...this.data.pos, name: me.player.nickname };
      this.publish();
      return { ok: true, nickname: me.player.nickname, coinBalance: me.player.coinBalance };
    } catch (error) {
      if (error?.status) this.renamePending = null; // 서버가 답한 거절은 다시 보내도 같음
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
    const taste = this.tasteGameId === gameId;
    this.tasteGameId = null;
    if (this.member && this.authenticated) this.tickets.start(gameId, inputMode, taste);
    else this.tickets.clear();
  }

  startTaste(gameId) { this.tasteGameId = gameId; }

  // 미니게임 결과. 회원: 티켓 + 점수를 서버로 → 서버가 냥 계산(하루 한도) · 검증. 손님: 이번 접속 메모리에만 (coins = 화면 공식)
  async submit(gameId, score, coins) {
    const d = this.data, prev = d.best[gameId] || 0;
    if (this.member) {
      if (!this.authenticated) return { best: prev, isBest: false, myRank: null, grantedCoins: 0, message: '다시 로그인하면 미니게임 냥을 받을 수 있어요.' };
      const owner = this.owner;
      try {
        const r = await this.tickets.submit(gameId, score);
        if (owner !== this.owner) return { best: d.best[gameId], isBest: false, myRank: null, grantedCoins: 0 };
        this.setCoins(r.coinBalance);
        // 거절·맛보기·기존 비정상 최고점도 서버가 확인한 정상 기록으로 맞춘다.
        d.best[gameId] = Number.isSafeInteger(r.best) && r.best >= 0 ? r.best : prev;
        return { best: d.best[gameId], isBest: r.accepted === true && !r.taste && r.reason !== 'taste' && r.newBest === true, myRank: null, grantedCoins: r.coins || 0, message: r.message || null, taste: !!r.taste || r.reason === 'taste' };
      } catch {
        return { best: prev, isBest: false, myRank: null, grantedCoins: 0, message: SUBMIT_FAILED };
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
  //  회원은 서버 원장에서 빠지고 남은 냥을 받아 옴. 응답을 못 받은 같은 요청은 같은 키로 다시 보내 두 번 빠지지 않게
  // at: 내릴 자리 { x, z } (일반 목적지) — 회원 요금은 서버가 이 자리까지 거리로 정함 (fare 는 손님 · 화면 표시용)
  async rideTaxi(destination, fare, parcelId, at, placeCode) {
    if (!this.member) return (await this.spend(fare)) ? { ok: true } : { ok: false, message: '냥이 모자라요' };
    if (!this.authenticated) return { ok: false, message: '다시 로그인해 주세요.' };
    const spot = parcelId || !at ? null : { x: Math.round(at.x * 100) / 100, z: Math.round(at.z * 100) / 100 };
    const owner = this.owner, req = `${owner}:${destination}:${parcelId || ""}:${spot ? `${spot.x},${spot.z}` : ''}`;
    if (this.taxiPending?.req !== req) this.taxiPending = { req, key: newKey() };
    try {
      const r = await walletApi.rideTaxi(destination, this.taxiPending.key, parcelId, spot, placeCode);
      this.taxiPending = null;
      if (owner !== this.owner) return { ok: false };
      this.setCoins(r.coinBalance);
      return { ok: true, fare: r.fare };
    } catch (e) {
      if (e.status) this.taxiPending = null; // 서버가 답한 거절은 다시 보내도 같음
      if (e.code === 'INSUFFICIENT_COIN') {
        if (owner === this.owner) this.setCoins(e.details?.coinBalance);
        return { ok: false, message: '냥이 모자라요' };
      }
      return { ok: false, message: e.message || '택시를 부르지 못했어요' };
    }
  }

  // 남산 카페 커피 (coffeeBuff.js) → { ok } 또는 { ok:false, message }
  //  회원은 서버 원장에서 값(서버가 정함)이 빠지고 남은 냥을 받아 옴. 응답을 못 받은 주문은 다음 주문 때 같은 키로 다시 보내 두 번 빠지지 않게
  async buyCoffee() {
    if (!this.member) return (await this.spend(COFFEE_PRICE)) ? { ok: true } : { ok: false, message: '냥이 모자라요' };
    if (!this.authenticated) return { ok: false, message: '다시 로그인해 주세요.' };
    const owner = this.owner;
    if (this.cafePending?.owner !== owner) this.cafePending = { owner, key: newKey() };
    try {
      const r = await walletApi.orderCafe(COFFEE_MENU, this.cafePending.key);
      this.cafePending = null;
      if (owner !== this.owner) return { ok: false };
      this.setCoins(r.coinBalance);
      return { ok: true };
    } catch (e) {
      if (e.status) this.cafePending = null; // 서버가 답한 거절은 다시 보내도 같음
      if (e.code === 'INSUFFICIENT_COIN') {
        if (owner === this.owner) this.setCoins(e.details?.coinBalance);
        return { ok: false, message: '냥이 모자라요' };
      }
      return { ok: false, message: e.message || '커피를 사지 못했어요' };
    }
  }

  // 처음 한 번만 받는 도장 → 받았으면 보상 냥 수, 이미 받았으면 0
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
  async loadCustomization({ autoInit = true } = {}) {
    const owner = this.owner;
    let state = await customizationApi.state();
    if (owner !== this.owner || !this.member || !this.authenticated) return;
    if (autoInit && !state.configured && this.profileLook) {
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
  // 서버가 거절하면 { ok:false, message }, 성공하면 { ok:true }
  buy(itemId, count = 1) {
    if (!this.member) return Promise.resolve({ ok: false, message: '로그인해 주세요.' });
    return this.memberAction(`buy:${itemId}:${count}`, (key) => customizationApi.buy(itemId, count, key)).then((result) => {
      if (result.ok) rememberSwim(this.data.playerId, itemId); // 수영장 자동 갈아입기: 마지막에 산 수영복
      return result;
    });
  }
  // 👗 피팅룸 한 번에 구매 (회원): 없는 것을 사고 착장 그대로 장착 · 냥이 모자라면 서버가 아무것도 안 바꾸고 부족한 냥을 알려 줌
  checkout(outfit) {
    if (!this.member) return Promise.resolve({ ok: false, message: '피팅룸 구매는 회원만 할 수 있어요.' });
    const sorted = Object.fromEntries(Object.entries(outfit).sort(([a], [b]) => a.localeCompare(b)));
    return this.memberAction(`checkout:${JSON.stringify(sorted)}`, (key) => customizationApi.checkout(sorted, key)).then((result) => {
      if (result.ok) for (const id of Object.values(outfit)) rememberSwim(this.data.playerId, id);
      if (result.ok && (('top' in outfit && outfit.top !== 'tee') || ('onepiece' in outfit && outfit.onepiece !== 'none') || Object.values(outfit).some(isSwim))) {
        this.printLook = null; this.data.look = { ...this.customLook }; this.store('look'); this.publish();
      }
      return result;
    });
  }
  // 회원 옷 입기 (service = wear) · 서버가 가진 아이템인지 확인
  changeLook(patch, service) {
    const d = this.data;
    if (!this.member) return Promise.resolve({ ok: false, message: '로그인해 주세요.' });
    const entries = Object.entries(patch);
    if (entries.length !== 1 || service !== 'wear') return Promise.resolve({ ok: false, message: '상점에서 아이템을 구매한 뒤 장착해 주세요.' });
    const [slot, itemId] = entries[0];
    return this.memberAction(`equip:${slot}:${itemId}`, (key) => customizationApi.equip(slot, itemId, key)).then((result) => {
      if (result.ok) rememberSwim(this.data.playerId, itemId); // 수영장 자동 갈아입기: 마지막에 입은 수영복
      if (result.ok && (slot === 'top' || slot === 'onepiece' || isSwim(itemId))) { // 그려 입던 앞판(반팔 티)은 다른 윗옷 · 한벌옷 · 수영복을 입으면 벗음
        this.printLook = null; d.look = { ...this.customLook }; this.store('look'); this.publish();
      }
      return result;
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
  // 거래소 헤어 작품 쓰기 (미용실): 머리 모양은 서버가 그림에 맞춰 바꿈 · 회원만 (그림은 서버에서 받아 옴)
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

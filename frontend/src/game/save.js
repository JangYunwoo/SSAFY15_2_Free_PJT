// ============================================================
//  저장: 서버(Spring Boot)가 기준, 서버가 꺼져 있으면 브라우저(localStorage)에 임시 저장
//  ctx.save 모양은 예전 그대로 { name, look, coins, best, dex, stamps } — 미니게임(낚시 도감 등)이 그대로 씀
// ============================================================
import { api } from '../api/client.js';
import { validLook, defaultLook } from './character.js';
import { ui } from './ui.js';

const KEY = 'seoul-island-save-v2';

export class Save {
  constructor() {
    let local = {};
    try { local = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* 무시 */ }
    this.data = Object.assign({ playerId: null, name: '', look: null, coins: 0, best: {}, dex: {}, stamps: {} }, local);
    if (!validLook(this.data.look)) this.data.look = defaultLook();
    this.online = false;
    this.patchT = 0;
  }
  get playerId() { return this.data.playerId; }

  writeLocal() { try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch { /* 무시 */ } }
  fromServer(p) {
    Object.assign(this.data, {
      playerId: p.id, name: p.nickname, look: validLook(p.look) ? p.look : this.data.look,
      coins: p.coins, best: p.best || {}, dex: p.dex || {}, stamps: p.stamps || {},
    });
    this.online = true;
    this.writeLocal();
    this.publish();
  }
  publish() { ui.set({ player: { id: this.data.playerId, nickname: this.data.name, coins: this.data.coins }, server: this.online ? 'online' : 'offline' }); }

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

  // 도감·생김새 바뀜 → 잠깐 모았다가 서버에 저장
  persist() {
    this.writeLocal();
    if (!this.online) return;
    clearTimeout(this.patchT);
    this.patchT = setTimeout(() => { api.update(this.data.playerId, { look: this.data.look, dex: this.data.dex }).catch(() => {}); }, 800);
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

  async ranking(gameId) {
    if (!this.online) return null;
    try { return await api.ranking(gameId); } catch { return null; }
  }
}

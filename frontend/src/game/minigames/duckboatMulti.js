import * as THREE from 'three';
import { DuckBoatGame, rivalName, seatRider } from './duckboat.js';
import { DuckboatClient } from './duckboatClient.js';
import { toBot } from './duckboatRace.js';
import { RULES } from './duckboatPedal.js';
import { Avatar, validLook } from '../character.js';
import { npcSkin, HAIRS, TONES } from './npc.js';
import { miniHud, countdown } from '../ui.js';
import { sfx } from '../sfx.js';
import { i18n } from '../../i18n.js';
import '../../styles/duckboatMulti.css';

// ============================================================
//  오리배 레이스 · 같이 하기 (최대 6명 · 빈자리는 봇) — 서버(DuckboatMatch)가 정본
//   들어오면 바로 빠른 참가 → 대기실 (2명 되면 30초 · 6명 차면 5초 뒤 출발 · 방장은 지금 출발)
//   내 배는 내 화면에서 같은 규칙(duckboatRace)으로 먼저 움직이고 서버 값으로 살살 맞춤, 다른 배는 서버 값을 따라감
// ============================================================
const node = (tag, text = '', className = '') => { const el = document.createElement(tag); el.textContent = text; el.className = className; return el; };
const SNAP = 4;       // 내 배가 서버와 이만큼(m) 넘게 벌어지면 바로 맞춤
const PULL = 0.15;    // 그보다 작으면 상태 받을 때마다 이 비율만큼 서버 쪽으로
// 아이템 · 충돌 소식은 서버(room.feed)가 정본 — 이 화면 계산에서 나온 같은 종류는 말풍선을 안 띄움 (DuckboatMatch.FEED_TYPES)
const SERVER_EVENTS = new Set(['pickup', 'curse', 'splash', 'pigeon', 'squash', 'dive', 'rocket', 'banana', 'giant', 'slip', 'fake', 'ship', 'tow']);
// 배마다 걸린 효과 (서버 값을 그대로 · 내 배도 — 남이 건 비둘기 · 물대포는 서버만 앎)
const EFFECTS = ['dive', 'giant', 'curse', 'spin', 'peck', 'tow'];

export class DuckBoatMultiGame extends DuckBoatGame {
  static meta = {
    ...DuckBoatGame.meta, id: 'duckboatmulti', title: '오리배 레이스 · 같이 하기', duration: 0,
    hint: 'Space · W · ↑ 연타 = 페달 · A/D · ←/→ = 방향 · F = 아이템 — 최대 6명, 빈자리는 친구가 달려요',
  };

  // 손(웹캠)도 혼자 하기와 같은 규칙: 첨벙 = 페달(tap), 두 손 위치 = 방향. 경기 중에 바꿔도 다시 시작하지 않음 (live)
  build() { super.build(); this.camCtl.live = true; this.labels = node('div', '', 'duck-names'); this.riders = new Map(); }
  onInputSource() { this.lastDir = null; }

  start() { void this.openLobby(); }
  async openLobby() {
    const epoch = this.epoch = (this.epoch || 0) + 1;
    this.state = 'lobby'; this.snapshot = null; this.busy = false; this.error = ''; this.status = 'off'; this.signature = ''; this.raceSeed = null;
    this.meta = this.constructor.meta; this.n = RULES.maxBoats; this.humans = 1; this.myIndex = 0; this.setRiders(null);
    this.reset(); countdown(null); this.camCtl.stop();
    this.setupHud(); miniHud({ title: this.meta.title, showTimer: false, maxHearts: 0, score: 0, combo: '', hint: this.meta.hint });
    if (this.client) { await this.client.leave().catch(() => {}); if (epoch !== this.epoch) return; }
    this.client = new DuckboatClient({
      onRoom: (r) => { if (epoch === this.epoch) this.receive(r); },
      onStatus: (s) => { if (epoch !== this.epoch) return; this.status = s; if (this.state === 'lobby') this.paintLobby(); },
      onError: (m) => { if (epoch !== this.epoch) return; this.error = m; this.paintLobby(true); },
    });
    this.paintLobby();
    try {
      const room = await this.client.mine(); if (epoch !== this.epoch) return;
      if (room && room.phase !== 'finished') this.client.connect(room);
      else { if (room) { this.client.room = room; await this.client.leave(); } await this.client.quick({ look: this.ctx.save.look }); }
    } catch (e) { if (epoch === this.epoch) { this.error = e.message; this.paintLobby(true); } }
  }

  // ---------- 대기실 ----------
  paintLobby(force = false) {
    if (this.state !== 'lobby') return;
    const room = this.snapshot, wait = room?.fillIn == null ? null : Math.ceil(room.fillIn);
    const signature = JSON.stringify([room?.id, room?.players, room?.host, wait, this.status, this.error]);
    if (!force && signature === this.signature) return; this.signature = signature;
    const panel = node('section', '', 'panel game-intro duck-lobby'); panel.setAttribute('aria-label', i18n.t('miniDuckboatLobbyAria'));
    panel.append(node('h2', room?.name || i18n.t('miniTitle_duckboatmulti')));
    if (!room) panel.append(node('p', this.error ? '' : i18n.t('miniDuckboatLobbySearching')));
    else {
      const people = room.players.filter((p) => !p.left), list = node('ol', '', 'duck-seats');
      for (const p of people) list.append(node('li', `${p.id === room.host ? '♛ ' : ''}${p.name}${p.id === room.you ? i18n.t('miniDuckboatMe') : ''}${p.connected ? '' : i18n.t('miniDuckboatConnecting')}`));
      for (let i = people.length; i < room.capacity; i++) list.append(node('li', i18n.t('miniDuckboatEmptySeat'), 'duck-seat-bot'));
      panel.append(list);
      panel.append(node('p', wait != null ? i18n.t('miniDuckboatStartIn', { seconds: wait }) : i18n.t('miniDuckboatStartWhenOneMore'), 'duck-wait'));
      if (room.host === room.you) {
        const go = node('button', i18n.t('miniDuckboatStartNow'), 'btn green'); go.disabled = this.status !== 'online'; go.onclick = () => { sfx.click(); this.client.start(); };
        panel.append(go);
        if (people.length < 2) panel.append(node('p', i18n.t('miniDuckboatSoloWarning'), 'duck-note'));
      }
      const leave = node('button', i18n.t('miniDuckboatLeaveRoom'), 'btn'); leave.onclick = () => void this.leaveRoom(); panel.append(leave);
      panel.append(node('p', this.status === 'online' ? i18n.t('miniDuckboatLobbyNote') : i18n.t('miniDuckboatConnectingServer'), 'duck-note'));
    }
    if (this.error) { const e = node('p', this.error, 'duck-error'); e.setAttribute('role', 'alert'); panel.append(e); const again = node('button', i18n.t('miniDuckboatSearchAgain'), 'btn'); again.onclick = () => void this.openLobby(); panel.append(again); }
    document.getElementById('miniOverlay').replaceChildren(panel);
  }
  async leaveRoom() {
    const epoch = ++this.epoch; await this.client?.leave().catch(() => {}); if (epoch !== this.epoch) return;
    this.client = null; this.snapshot = null; this.state = 'lobby'; this.error = '';
    const panel = node('section', '', 'panel game-intro duck-lobby');
    panel.append(node('h2', i18n.t('miniDuckboatLeftRoom')));
    const again = node('button', i18n.t('miniDuckboatJoinAgain'), 'btn green'); again.onclick = () => void this.openLobby(); panel.append(again);
    panel.append(node('p', i18n.t('miniDuckboatSoloHint'), 'duck-note'));
    document.getElementById('miniOverlay').replaceChildren(panel);
  }

  // ---------- 서버 상태 받기 ----------
  receive(room) {
    this.snapshot = room;
    const me = room.players.find((p) => p.id === room.you); if (!me) return;
    if (room.phase === 'waiting') { this.state = 'lobby'; this.paintLobby(); return; }
    if (this.raceSeed !== room.seed) this.setupRace(room, me);
    this.correct(room);
    this.readFeed(room);
    if (room.phase === 'countdown') { this.state = 'countdown'; countdown(Math.max(1, Math.ceil(room.countdown))); }
    else if (room.phase === 'playing') {
      if (this.state !== 'play') { this.state = 'play'; countdown(i18n.t('miniDuckboatGo')); setTimeout(() => { if (this.state === 'play') countdown(null); }, 600); this.race.t = room.t; }
    } else if (room.phase === 'finished' && this.state !== 'done') { this.goal?.remove(); this.goal = null; this.endRace(room); return; }
    // 내가 먼저 들어오면: 다른 배가 다 들어올 때까지 (또는 시간 끝까지) 결과 대신 이 표시
    const mine = room.boats?.[this.myBoat];
    if (mine?.done && this.state === 'play' && !this.goal) {
      this.goal = node('div', i18n.t('miniDuckboatGoalWaiting', { rank: mine.rank }), 'duck-goal');
      document.getElementById('miniOverlay').append(this.goal);
    }
  }
  // 출발할 때 한 번: 서버 seed 로 같은 부표 배치 · 같은 배 수 · 같은 사람 배
  setupRace(room, me) {
    this.raceSeed = room.seed; this.nextSeed = room.seed;
    this.humans = room.players.filter((p) => p.boat >= 0).length; this.myIndex = me.boat;
    this.reset();
    this.setRiders(room);
    const overlay = document.getElementById('miniOverlay'); overlay.replaceChildren(this.labels);
    this.camCtl.mount(); // 오른쪽 위 '손으로 하기 / 키보드로 하기' 버튼 (켜져 있으면 카메라도)
    miniHud({ title: this.meta.title, showTimer: true, maxHearts: 0, hint: this.meta.hint });
    this.lastDir = 0; this.steerAt = 0; this.goal = null;
    this.feedSeen = Math.max(0, ...(room.feed || []).map((f) => f.id)); // 들어오기 전 소식은 다시 안 띄움
  }
  // 서버 소식 (물벼락 · 비둘기 · 바나나 · 아이템 획득 …) → 말풍선
  readFeed(room) {
    if (!room.feed || this.state !== 'play') return;
    for (const f of room.feed) {
      if (f.id <= (this.feedSeen || 0)) continue;
      this.feedSeen = f.id;
      this.raceEvent({ type: f.type, i: f.i, item: f.v, target: f.v }, 'server');
    }
  }
  raceEvent(e, src) { if (src === 'local' && SERVER_EVENTS.has(e.type)) return; super.raceEvent(e); }
  get myBoat() { return this.myIndex ?? 0; }
  // 배마다 탈 사람: 내 배엔 내 아바타, 다른 사람 배엔 그 사람 모습, 나머지는 봇 (room 이 없으면 0번이 나)
  setRiders(room) {
    const mine = room ? this.myIndex : 0;
    for (const r of this.riders.values()) { r.av.root.removeFromParent(); r.av.dispose?.(); }
    this.riders.clear(); this.labels.replaceChildren();
    this.boats.forEach((b, i) => {
      b.user = i === mine;
      b.npc ||= b.av !== this.avatar ? b.av : null;
      if (b.npc) b.npc.root.visible = !b.user;
      b.av = b.user ? this.avatar : b.npc;
    });
    this.me = this.boats[mine];
    this.onAvatar();
    if (!room) return;
    for (const p of room.players) {
      if (p.boat < 0 || p.boat === mine) continue;
      const b = this.boats[p.boat];
      const av = new Avatar(validLook(p.look) ? p.look : npcSkin({ hair: HAIRS[p.boat % HAIRS.length], skin: TONES[p.boat % TONES.length] }), { height: 1.4 });
      b.g.add(av.root); seatRider(b.g, av);
      if (b.npc) b.npc.root.visible = false;
      b.av = av; this.riders.set(p.boat, { av });
    }
    if (!this.boats[0].npc && mine !== 0 && !this.riders.has(0)) { // 0번 배가 봇이 됐는데 봇 사람이 없으면
      const av = new Avatar(npcSkin({ hair: HAIRS[0], skin: TONES[0] }), { height: 1.4 });
      this.boats[0].g.add(av.root); seatRider(this.boats[0].g, av); this.boats[0].av = av; this.riders.set(0, { av });
    }
    this.names = this.boats.slice(0, this.n).map((b, i) => {
      const p = room.players.find((q) => q.boat === i);
      const el = node('span', p ? `${p.name}${i === mine ? i18n.t('miniDuckboatMe') : ''}` : rivalName(i - this.humans), `duck-name${p ? '' : ' bot'}${i === mine ? ' me' : ''}`);
      this.labels.append(el); return el;
    });
  }
  // 서버 값으로 맞추기: 내 배는 살살 (크게 벌어지면 바로), 다른 배는 그대로
  correct(room) {
    if (!this.race || !room.boats) return;
    for (const sb of room.boats) {
      const lb = this.race.boats[sb.i]; if (!lb) continue;
      if (!sb.human && lb.human) toBot(this.race, sb.i);
      if (sb.i === this.myBoat && lb.human) {
        if (Math.abs(sb.z - lb.z) > SNAP) { lb.z = sb.z; lb.x = sb.x; lb.v = sb.v; }
        else { lb.z += (sb.z - lb.z) * PULL; lb.x += (sb.x - lb.x) * PULL; lb.v += (sb.v - lb.v) * PULL; }
        lb.bump = Math.max(lb.bump, sb.bump);
        if (sb.item !== undefined) lb.item = sb.item; // 아이템은 서버가 정본 (주움 · 씀)
      } else Object.assign(lb, { x: sb.x, z: sb.z, v: sb.v, steer: sb.steer, bump: sb.bump, boost: sb.boost, item: sb.item ?? lb.item });
      for (const k of EFFECTS) if (sb[k] !== undefined) lb[k] = sb[k];
      if (sb.done && !lb.done) { lb.done = true; lb.rank = sb.rank; }
      if (sb.done) lb.rank = sb.rank;
    }
    // 바나나 껍질도 서버 것 그대로
    if (room.drops) this.race.drops = room.drops.map(([x, z]) => ({ x, z, t: this.race.t, by: -1 }));
  }

  // ---------- 진행 ----------
  update(dt, t, keys) {
    this.keysRef = keys;
    const room = this.snapshot;
    if (!room || room.phase === 'waiting' || room.phase === 'countdown' || !this.race) { this.idle(dt, t); this.placeNames(); return; }
    this.time = room.remaining;
    this.step(dt, t);
    this.placeNames();
    miniHud({ timer: room.remaining / RULES.duration * 100, combo: this.extraText() });
  }
  tapped(foot) { if (this.state === 'play') this.client?.tap(foot); }
  used() { if (this.state === 'play') this.client?.use(); }
  steered(dir) {
    if (this.state !== 'play') return;
    const now = performance.now();
    if (dir !== this.lastDir || now - this.steerAt > 1000) { this.client?.steer(dir); this.lastDir = dir; this.steerAt = now; }
  }
  // 순위는 서버 기준 (결승한 배는 서버 순위, 나머지는 앞에 있는 순서)
  liveRank() {
    const room = this.snapshot; if (!room?.boats) return 1;
    const me = room.boats[this.myBoat]; if (me.done) return me.rank;
    return 1 + room.boats.filter((b) => b.i !== me.i && (b.done || b.z < me.z)).length;
  }
  extraText() { const room = this.snapshot; if (!room?.boats) return ''; const people = room.players.filter((p) => p.boat >= 0 && !p.left).length; return `${i18n.t('miniDuckboatExtraMulti', { rank: this.liveRank(), boats: room.boats.length, people })}${this.boatExtras()}`; }
  placeNames() {
    if (!this.names) return;
    this.names.forEach((el, i) => {
      const b = this.boats[i]; if (!b?.g.visible) { el.hidden = true; return; }
      const at = b.g.position.clone().add(new THREE.Vector3(0, 2.3, 0)).project(this.camera);
      el.hidden = at.z > 1; el.style.left = `${(at.x * 0.5 + 0.5) * 100}%`; el.style.top = `${(-at.y * 0.5 + 0.5) * 100}%`;
    });
  }
  // 혼자 하기의 '결승 1.6초 뒤 결과'는 쓰지 않음 — 결과는 서버가 끝을 알려 줄 때
  finish() {}
  endRace(room) {
    this.state = 'done'; countdown(null); sfx.end();
    this.cannonButton(false);
    const panel = node('section', '', 'panel game-intro duck-result');
    const mine = room.results?.find((r) => r.player === room.you);
    panel.append(node('h2', mine?.finished ? (mine.rank === 1 ? i18n.t('miniResultDuckboatFirst') : i18n.t('miniResultDuckboatPlace', { place: mine.rank })) : i18n.t('miniResult_duckboat')));
    const table = node('ol', '', 'duck-ranks');
    const rows = room.boats.map((b) => ({ b, p: room.players.find((q) => q.boat === b.i) })).sort((x, y) => this.rankOf(room, x.b) - this.rankOf(room, y.b));
    for (const { b, p } of rows) {
      const name = p ? `${p.name}${p.id === room.you ? i18n.t('miniDuckboatMe') : ''}${p.bot ? i18n.t('miniDuckboatBotTookOver') : ''}` : rivalName(b.i - this.humans);
      const row = node('li', `${i18n.t('miniDuckboatRankRow', { rank: this.rankOf(room, b), name })}${b.done ? '' : i18n.t('miniDuckboatDnf')}`, p?.id === room.you ? 'me' : '');
      table.append(row);
    }
    panel.append(table);
    if (mine?.coins) panel.append(node('p', i18n.t('miniDuckboatReward', { coins: mine.coins }), 'duck-reward'));
    else if (room.results?.length && room.players.filter((p) => p.boat >= 0).length < RULES.rewards.minHumans) panel.append(node('p', i18n.t('miniDuckboatNoRewardSolo'), 'duck-note'));
    const again = node('button', i18n.t('miniDuckboatPlayAgain'), 'btn green'); again.onclick = () => void this.openLobby(); panel.append(again);
    document.getElementById('miniOverlay').append(panel);
  }
  rankOf(room, b) { const r = room.results?.find((x) => x.boat === b.i); if (r) return r.rank; if (b.done) return b.rank; return 1 + room.boats.filter((o) => o.i !== b.i && (o.done || o.z < b.z)).length; }
  leave() { this.epoch = (this.epoch || 0) + 1; void this.client?.leave().catch(() => {}); this.client = null; this.snapshot = null; countdown(null); super.leave(); }
}

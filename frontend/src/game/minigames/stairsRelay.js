import * as THREE from 'three';
import { StairsGame } from './stairs.js';
import { StairsRelayClient, companionRelayInviteOrder } from './stairsRelayClient.js';
import { stairLayout, buildStairMeshes, TOP } from './stairsLayout.js';
import { Avatar, validLook } from '../character.js';
import { npcSkin, HAIRS, TONES } from './npc.js';
import { rng } from '../textures.js';
import { miniHud, countdown } from '../ui.js';
import { sfx } from '../sfx.js';
import { i18n } from '../../i18n.js';
import '../../styles/stairsRelay.css';

// ============================================================
//  63빌딩 무한의 계단 · 팀 이어달리기 (2:2 · 3:3 · 빈자리는 자동 주자) — 서버(StairsRelayMatch)가 정본
//   2:2 방장은 같은 섬의 AI 주민 세 명을 불러 함께 달릴 수 있음 (4-1: 오는 중 · 도착 · 못 온 이유 · 다른 주민으로 바꾸기)
//   대기실: 빠른 참가 · 2:2/3:3 방 만들기 · 방 목록에서 팀 골라 참가 · 팀 바꾸기 · 방장은 지금 출발
//   경기: 두 팀이 같은 계단(서버 seed)을 나란히 오름 — 왼쪽 우리 팀 탑 · 오른쪽 상대 팀 탑 · 위에 63층 진행 막대
//   3명이면 21층씩 (2명이면 32 · 31층) 바통 — 앞 구간 주자는 바통 칸에서 응원, 다음 주자는 자기 구간 첫 칸에서 기다림
//   내 차례: 내 화면에서 바로 오르고 (방향이 맞으면 서버에 step) · 틀리면 탈락 없이 0.5초 휘청
// ============================================================
const node = (tag, text = '', className = '') => { const el = document.createElement(tag); el.textContent = text; el.className = className; return el; };
const ME = 0.5;               // 캐릭터 크기 (혼자 하기와 같음)
const LIMIT = 3;              // 계단이 탑 가운데에서 벗어나는 칸 (두 탑이 겹치지 않게 혼자 하기 5칸보다 좁게)
const GAP = 4.5;              // 탑 가운데 사이 반 (왼쪽 -GAP · 오른쪽 +GAP)
const SLIP = 0.5;             // 미끄러지면 쉬는 시간 (서버 bot.slipSeconds 와 같은 느낌)
const HOP_T = 0.09;
const TEAM_COLORS = ['#3d8bff', '#ff5a6e'];
const SNAP_MS = 700;          // 내 화면 층이 서버보다 이만큼 오래 앞서 있으면 (빠르기 제한에 걸린 칸) 서버 층으로

export class StairsRelayGame extends StairsGame {
  static meta = {
    id: 'stairsrelay', title: '63빌딩 계단 이어달리기', duration: 0, hearts: 0, fov: 44, sky: '#9fd8f5',
    hint: 'Space = 오르기 · F = 방향 바꾸기 — 팀이 바통을 이어 63층까지! 빈자리는 자동 주자가 달려요',
  };

  build() {
    super.build();
    this.towers = [new THREE.Group(), new THREE.Group()]; // 화면 왼쪽(우리 팀) · 오른쪽(상대 팀)
    for (const g of this.towers) this.scene.add(g);
    this.runners = []; this.labels = node('div', '', 'sr-names');
  }
  onAvatar() { this.player.scale.setScalar(ME); }
  reset() {} // 혼자 하기의 계단 · 힘 막대는 쓰지 않음 (setupRace 가 두 탑을 지음)
  finish() {} // 결과는 서버가 끝을 알려 줄 때 (endRace)

  start() { void this.openLobby(); }
  async openLobby() {
    const epoch = this.epoch = (this.epoch || 0) + 1;
    this.busy=false;
    this.state = 'lobby'; this.snapshot = null; this.error = ''; this.status = 'off'; this.signature = ''; this.raceSeed = null; this.rooms = null; this.autoInvite = null;
    this.clearRace(); countdown(null);
    this.setupHud(); miniHud({ title: i18n.t('miniTitle_stairsrelay'), showTimer: false, maxHearts: 0, score: 0, combo: '', hint: i18n.t('miniHint_stairsrelay') });
    if (this.client) { await this.client.leave().catch(() => {}); if (epoch !== this.epoch) return; }
    this.client = new StairsRelayClient({
      onRoom: (r) => { if (epoch === this.epoch) this.receive(r); },
      onStatus: (s) => { if (epoch !== this.epoch) return; this.status = s; if (this.state === 'lobby') this.paintLobby(); },
      onError: (m) => { if (epoch !== this.epoch) return; this.error = m; this.paintLobby(true); },
    });
    this.paintLobby(true);
    try {
      const room = await this.client.mine(); if (epoch !== this.epoch) return;
      if (room && room.phase !== 'finished') { this.client.connect(room); return; }
      if (room) { this.client.room = room; await this.client.leave(); }
      this.rooms = await this.client.list(); if (epoch === this.epoch) this.paintLobby(true);
    } catch (e) { if (epoch === this.epoch) { this.error = e.message; this.rooms ??= []; this.paintLobby(true); } }
  }
  async enter(action, { followingCompanion = false } = {}) {
    if (this.busy) return; this.busy = true; this.error = ''; sfx.click();
    const epoch=this.epoch;
    try {
      await action({ look: this.ctx.save.look });
      // 동행 중인 AI 주민은 방을 만든 직후 같은 방의 자동 주자로만 한 번 합류한다.
      // 일반 AI 주민 초대(cohort)와 동시에 실행하지 않아, 뒤에 들어올 유저 자리를 막지 않는다.
      const room=this.client?.room;
      const companion=this.ctx?.followingCompanion?.();
      if(followingCompanion && room?.id && this.scriptedRoom!==room.id && companion?.kind==='agent') {
        const updated=await this.ctx.followingStairs?.();
        if(updated?.id===room.id) {
          this.scriptedRoom=room.id;
          this.client?.accept({ t: 'roster', room: updated });
        }
      }
    } catch (e) { if(epoch===this.epoch)this.error=e.message; } finally { if(epoch===this.epoch){this.busy=false;this.paintLobby(true);} }
  }

  // ---------- 대기실 ----------
  paintLobby(force = false) {
    if (this.state !== 'lobby') return;
    const room = this.snapshot;
    const cohort = room?.cohort && [room.cohort.ready, (room.cohort.seats ?? []).map((x) => [x.playerId, x.state, x.reason, x.note, Math.ceil(x.remaining ?? 0)])];
    const signature = JSON.stringify([room?.id, room?.players, room?.host, cohort, this.status, this.error, this.rooms]);
    if (!force && signature === this.signature) return; this.signature = signature;
    const t = i18n.t, panel = node('section', '', 'panel game-intro sr-lobby'); panel.setAttribute('aria-label', t('miniStairsRelayLobbyAria'));
    panel.append(node('h2', room?.name || t('miniTitle_stairsrelay')));
    if (!room) this.paintMenu(panel); else this.paintRoom(panel, room);
    if (this.error) { const e = node('p', this.error, 'sr-error'); e.setAttribute('role', 'alert'); panel.append(e); }
    document.getElementById('miniOverlay').replaceChildren(panel);
  }
  // 방에 들어가기 전: 빠른 참가 · 방 만들기 · 기다리는 방 목록 (팀 골라 참가)
  paintMenu(panel) {
    const t = i18n.t, c = this.client;
    panel.append(node('p', t('miniStairsRelayRule'), 'sr-note'));
    const row = node('div', '', 'btn-row');
    const quick = node('button', t('miniStairsRelayQuick'), 'btn big green'); quick.onclick = () => this.enter((p) => c.quick(p));
    const two = node('button', t('miniStairsRelayCreate', { size: 2 }), 'btn big'); two.onclick = () => this.enter((p) => c.create({ ...p, size: 2 }), { followingCompanion: true });
    const three = node('button', t('miniStairsRelayCreate', { size: 3 }), 'btn big'); three.onclick = () => this.enter((p) => c.create({ ...p, size: 3 }), { followingCompanion: true });
    row.append(quick, two, three); panel.append(row);
    const list = node('ul', '', 'sr-rooms');
    if (this.rooms == null) list.append(node('li', t('miniStairsRelayLoading'), 'sr-empty'));
    else if (!this.rooms.length) list.append(node('li', t('miniStairsRelayNoRooms'), 'sr-empty'));
    for (const r of this.rooms || []) {
      const filled=r.reserved ?? r.count;
      const li = node('li'); li.append(node('span', `${r.name} · ${r.size}:${r.size} · ${filled}/${r.capacity}`));
      [0, 1].forEach((team) => {
        const b = node('button', t('miniStairsRelayJoinTeam', { team: t(team ? 'miniStairsRelayTeamB' : 'miniStairsRelayTeamA'), count: r.teams?.[team] ?? 0, size: r.size }), 'btn');
        b.disabled = filled >= r.capacity || (r.teams?.[team] ?? 0) >= r.size; b.onclick = () => this.enter((p) => c.join(r.id, { ...p, team })); li.append(b);
      });
      list.append(li);
    }
    panel.append(list);
    const again = node('button', t('miniStairsRelayRefresh'), 'btn'); again.onclick = () => void this.openLobby(); panel.append(again);
  }
  // 방 안: 팀마다 구간 자리 (빈 자리 = 봇) · 팀 바꾸기 · 방장은 지금 출발
  paintRoom(panel, room) {
    const t = i18n.t, me = room.players.find((p) => p.id === room.you), legs = room.size === 2 ? [32, 31] : [21, 21, 21];
    const cols = node('div', '', 'sr-teams');
    [0, 1].forEach((team) => {
      const col = node('div', '', `sr-team${me?.team === team ? ' mine' : ''}`); col.style.setProperty('--team', TEAM_COLORS[team]);
      col.append(node('h3', t(team ? 'miniStairsRelayTeamB' : 'miniStairsRelayTeamA')));
      const people = room.players.filter((p) => !p.left && p.team === team), ol = node('ol');
      for (let i = 0; i < room.size; i++) {
        const p = people[i];
        const label = p ? `${p.id === room.host ? '♛ ' : ''}${p.name}${p.id === room.you ? t('miniStairsRelayMe') : ''}${p.connected ? '' : t('miniStairsRelayConnecting')}` : t('miniStairsRelayBotSeat');
        ol.append(node('li', `${t('miniStairsRelayLeg', { n: i + 1, floors: legs[i] })} ${label}`, p ? '' : 'bot'));
      }
      col.append(ol); cols.append(col);
    });
    panel.append(cols);
    const autoInviting = this.autoInviteCompanion(room);
    if (room.cohort) this.paintCohort(panel, room);
    else if (autoInviting) panel.append(node('p', t('miniStairsRelayCompanionCalling'), 'sr-note'));
    else if (room.host === room.you && room.size === 2 && this.residentSlots(room) > 0) this.paintResidents(panel, room, this.residentSlots(room));
    const row = node('div', '', 'btn-row');
    const swap = node('button', t('miniStairsRelaySwitchTeam'), 'btn'); swap.disabled = this.status !== 'online'; swap.onclick = () => { sfx.click(); this.client.switchTeam(); }; row.append(swap);
    if (room.host === room.you) { const go = node('button', t('miniStairsRelayStartNow'), 'btn green'); go.disabled = this.status !== 'online' || Boolean(room.cohort && !room.cohort.ready); go.onclick = () => { sfx.click(); this.client.start(); }; row.append(go); }
    const leave = node('button', t('miniStairsRelayLeaveRoom'), 'btn'); leave.onclick = () => void this.openLobby(); row.append(leave);
    panel.append(row);
    if (room.players.filter((p) => !p.left).length < 2) panel.append(node('p', t('miniStairsRelayPracticeNote'), 'sr-note'));
    panel.append(node('p', this.status === 'online' ? t('miniStairsRelayLobbyNote') : t('miniStairsRelayConnectingServer'), 'sr-note'));
  }

  // 동행 중인 실제 AI 주민은 2:2 방을 만들면 자동으로 같은 편에 초대한다.
  // 일반 지도 NPC는 서버 경기 참가 계정이 아니므로 기존 선택 화면을 그대로 보여 준다.
  autoInviteCompanion(room) {
    const companion = this.ctx?.followingCompanion?.();
    // 동행 중인 AI는 create() 직후 전용 자동 주자로 넣는다. cohort 초대를 함께 하면
    // 같은 주민을 두 번 예약해 이후 유저 참가가 막힐 수 있다.
    if (companion?.kind === 'agent') return false;
    const alone = room.host === room.you && room.size === 2 && room.players.filter((player) => !player.left).length === 1;
    if (!alone || room.cohort || !companion?.publicId) return false;
    if (this.autoInvite?.roomId === room.id) return this.autoInvite.pending;
    const attempt = { roomId: room.id, pending: true };
    this.autoInvite = attempt;
    void (async () => {
      try {
        const residents = await this.client.residents();
        if (this.autoInvite !== attempt || this.snapshot?.id !== room.id) return;
        const agents = companionRelayInviteOrder(residents, companion.publicId);
        if (!agents) throw Error(i18n.t('miniStairsRelayCompanionUnavailable'));
        await this.client.inviteResidents(agents, crypto.randomUUID());
      } catch (error) {
        if (this.autoInvite !== attempt) return;
        this.autoInvite = null;
        this.error = error?.message || i18n.t('miniStairsRelayCompanionUnavailable');
        this.paintLobby(true);
      } finally {
        if (this.autoInvite === attempt) attempt.pending = false;
      }
    })();
    return true;
  }

  // 부른 AI 주민: 오는 중(남은 시간 · 늦는 이유) · 도착 · 못 옴(이유). 못 온 자리는 다른 주민으로 바꿔 부름 (자동 주자로 채우지 않음)
  residentSlots(room) {
    const players=room.players.filter((player)=>!player.left);
    const seats=room.cohort?.seats?.filter((seat)=>seat.state!=='FAILED') ?? [];
    const joined=new Set(players.map((player)=>player.id));
    const reserved=players.length+seats.filter((seat)=>!joined.has(seat.playerId)).length;
    return Math.max(0,Math.min(3-seats.length,room.size*2-reserved));
  }
  paintCohort(panel, room) {
    const t = i18n.t, c = room.cohort, seats = c.seats ?? [];
    panel.append(node('p', c.ready ? t('miniStairsRelayResidentsReady') : t('miniStairsRelayResidentsWaiting', { minutes: Math.round((c.waitSeconds ?? 180) / 60) }), 'sr-note'));
    const list = node('ul', '', 'sr-rooms sr-seats');
    for (const seat of seats) {
      const text = seat.state === 'FAILED' ? t('miniStairsRelayResidentFailed', { name: seat.name, reason: seat.reason || '' })
        : seat.state === 'ARRIVED' ? t('miniStairsRelayResidentArrived', { name: seat.name })
          : t('miniStairsRelayResidentComing', { name: seat.name, seconds: Math.ceil(seat.remaining ?? 0) }) + (seat.note ? ` (${seat.note})` : '');
      list.append(node('li', text, seat.state === 'FAILED' ? 'sr-failed' : ''));
    }
    panel.append(list);
    const need=this.residentSlots(room);
    if (room.host === room.you && room.phase === 'waiting' && need > 0) this.paintResidents(panel, room, need);
  }
  // 같은 섬의 AI 주민 (63빌딩에서 가까운 순): 바쁜 주민 · 조건이 안 맞는 주민은 이유와 함께 보이고 고를 수 없음
  paintResidents(panel, room, need = 3) {
    const t = i18n.t, hasFailed = room.cohort?.seats?.some((seat) => seat.state === 'FAILED');
    const label = hasFailed ? 'miniStairsRelayReplaceResidents' : room.cohort ? 'miniStairsRelayAddResidents' : 'miniStairsRelayInviteResidents';
    const refresh = node('button', t(label), 'btn');
    refresh.disabled = this.busy;
    refresh.onclick = () => this.enter(async () => {
      const epoch=this.epoch, id=room.id, residents=await this.client.residents();
      if(this.epoch!==epoch || this.snapshot?.id!==id)return;
      this.residentRoom=id;this.residents=residents;this.residentSelection=new Set();this.residentRequest=null;this.paintLobby(true);
    });
    panel.append(refresh);
    if(this.residentRoom!==room.id || !this.residents)return;
    const free=this.residents.filter((r)=>(r.state??'available')==='available');
    panel.append(node('p', free.length === 0 ? t('miniStairsRelayResidentsNeeded') : t('miniStairsRelayChooseResidents', { count: need }), 'sr-note'));
    const field=node('fieldset', '', 'sr-residents');field.append(node('legend',t('miniStairsRelayResidentSelection')));
    const picked=[...this.residentSelection].filter((id)=>free.some((r)=>r.playerId===id));
    for(const resident of this.residents){
      const state=resident.state??'available', label=node('label'), check=node('input');check.type='checkbox';
      check.checked=state==='available' && this.residentSelection.has(resident.playerId);
      check.disabled=state!=='available' || !check.checked && picked.length>=need;
      check.onchange=()=>{if(check.checked)this.residentSelection.add(resident.playerId);else this.residentSelection.delete(resident.playerId);this.residentRequest=null;this.paintLobby(true);};
      const parts=[resident.name];
      if(Number.isFinite(resident.distance))parts.push(t('miniStairsRelayResidentDistance',{meters:resident.distance}));
      if(resident.withMe)parts.push(t('miniStairsRelayResidentWithMe'));
      if(state==='busy')parts.push(`${t('miniStairsRelayResidentBusy')}: ${resident.reason ?? ''}`);
      else if(state!=='available' && resident.reason)parts.push(resident.reason);
      label.append(check,document.createTextNode(parts.join(' · ')));field.append(label);
    }
    const invite=node('button',t('miniStairsRelayInviteSelected',{count:picked.length}),'btn green');invite.disabled=this.busy || picked.length===0 || picked.length>need || picked.length!==this.residentSelection.size || this.status!=='online';
    invite.onclick=()=>this.enter(async()=>{
      this.residentRequest??=crypto.randomUUID();
      await this.client.inviteResidents(picked,this.residentRequest);
      if(this.residentRoom===room.id){this.residents=null;this.residentSelection=new Set();this.residentRequest=null;}
    });
    field.append(invite);panel.append(field);
  }

  // ---------- 서버 상태 받기 ----------
  receive(room) {
    this.snapshot = room; this.rooms = null;
    const me = room.players.find((p) => p.id === room.you); if (!me) return;
    if (room.phase === 'waiting') { this.state = 'lobby'; this.paintLobby(); return; }
    if (this.raceSeed !== room.seed) this.setupRace(room, me);
    this.serverAt = performance.now();
    const mine = room.race[this.myTeam];
    if (mine) this.batonUntil = performance.now() + (mine.baton || 0) * 1000;
    if (room.phase === 'countdown') { this.state = 'countdown'; countdown(Math.max(1, Math.ceil(room.countdown))); }
    else if (room.phase === 'playing' && this.state !== 'play' && this.state !== 'done') {
      this.state = 'play'; countdown(i18n.t('miniCountdownGo')); sfx.go(); setTimeout(() => { if (this.state === 'play') countdown(null); }, 600);
    } else if (room.phase === 'finished' && this.state !== 'done') { this.endRace(room); return; }
    // 바통: 우리 팀 구간이 바뀌면 알림 (다음이 나면 내 차례)
    if (mine && this.lastLeg !== undefined && mine.leg !== this.lastLeg && !mine.done) this.batonCheer(mine.leg);
    if (mine) this.lastLeg = mine.leg;
  }
  get myTurn() {
    const room = this.snapshot, mine = room?.race?.[this.myTeam];
    return !!mine && room.phase === 'playing' && this.state === 'play' && !mine.done && mine.leg === this.myLeg && performance.now() >= (this.batonUntil || 0);
  }
  legStart(leg) { return leg <= 0 ? 0 : this.legs[leg - 1]; }
  legEnd(leg) { return this.legs[Math.min(leg, this.legs.length - 1)]; }

  // 출발할 때 한 번: 서버 seed 로 같은 계단 두 탑 · 구간마다 주자 (나 · 다른 사람 모습 · 봇)
  setupRace(room, me) {
    this.clearRace();
    this.raceSeed = room.seed; this.legs = room.legs; this.myTeam = me.team; this.myLeg = me.leg; this.lastLeg = 0;
    this.layout = stairLayout(rng(room.seed), { limit: LIMIT, top: TOP });
    this.stairGroup.clear();
    const marks = this.legs.slice(0, -1);
    this.sideOf = (team) => (team === this.myTeam ? 0 : 1);
    [0, 1].forEach((team) => {
      const g = this.towers[this.sideOf(team)]; g.position.x = this.sideOf(team) ? GAP : -GAP;
      buildStairMeshes(this.layout, g, { marks: marks.map((floor) => ({ floor, color: TEAM_COLORS[team] })) });
    });
    let botNo = 0;
    for (const team of [0, 1]) for (let leg = 0; leg < this.legs.length; leg++) {
      const p = room.players.find((q) => q.team === team && q.leg === leg);
      const isMe = p?.id === room.you;
      let av = null;
      if (isMe) av = this.avatar;
      else {
        av = new Avatar(p && validLook(p.look) ? p.look : npcSkin({ hair: HAIRS[(team * 3 + leg) % HAIRS.length], skin: TONES[(team * 3 + leg) % TONES.length] }), { height: 1.6 });
        av.root.scale.setScalar(ME); this.scene.add(av.root);
      }
      const name = p ? p.name : i18n.t('miniStairsRelayBotName', { n: ++botNo });
      const label = node('span', `${name}${isMe ? i18n.t('miniStairsRelayMe') : ''}`, `sr-name${isMe ? ' me' : ''}${p ? '' : ' bot'}`); label.style.setProperty('--team', TEAM_COLORS[team]);
      this.labels.append(label);
      const start = this.legStart(leg);
      this.runners.push({ team, leg, id: p?.id || null, isMe, av, label, shown: start, facing: this.layout[start + 1]?.dir || 1, hopT: 1 });
    }
    this.local = { idx: 0, facing: 1, aheadAt: 0 }; this.stumble = 0; this.slips = 0; this.steps = 0;
    const o = document.getElementById('miniOverlay'); o.replaceChildren(this.labels);
    this.race = node('div', '', 'sr-race'); o.append(this.race);
    this.statusEl = node('div', '', 'sr-status'); o.append(this.statusEl);
    const keys = node('div', '', 'st-keys'); keys.innerHTML = `<div class="turn"><b>F</b>${i18n.t('miniStairsKeyTurn')}</div><div class="up"><b>Space</b>${i18n.t('miniStairsKeyUp')}</div>`; o.append(keys);
    miniHud({ title: i18n.t('miniTitle_stairsrelay'), showTimer: false, maxHearts: 0, hint: i18n.t('miniHint_stairsrelay') });
    this.camPos = new THREE.Vector3(0, 2.5, 13); this.camLook = new THREE.Vector3(0, 1.5, 0);
  }
  clearRace() {
    for (const r of this.runners || []) if (!r.isMe) { r.av.root.removeFromParent(); r.av.dispose?.(); }
    this.runners = []; this.labels?.replaceChildren();
    for (const g of this.towers || []) g.clear();
    for (const f of this.fx || []) this.scene.remove(f.m); this.fx = [];
    if (this.player) { this.player.position.set(-GAP, 0, 0); this.player.rotation.set(0, Math.PI / 2, 0); }
  }
  batonCheer(leg) {
    sfx.coin();
    const mineNext = leg === this.myLeg;
    this.statusFlash = { text: mineNext ? i18n.t('miniStairsRelayYourTurn', { floor: this.legStart(leg) + 1 }) : i18n.t('miniStairsRelayBaton'), until: performance.now() + 1600 };
    if (mineNext) { this.local.idx = this.legStart(leg); const r = this.runners.find((x) => x.isMe); if (r) this.local.facing = r.facing; }
  }

  // ---------- 오르기 (내 차례만) ----------
  climb(turn) {
    if (!this.myTurn || this.stumble > 0 || !this.layout) return;
    const end = this.legEnd(this.myLeg);
    if (this.local.idx < this.legStart(this.myLeg)) this.local.idx = this.legStart(this.myLeg);
    if (this.local.idx >= end) return;
    const want = turn ? -this.local.facing : this.local.facing, next = this.layout[this.local.idx + 1];
    if (next.dir === want) {
      this.local.facing = want; this.local.idx++; this.steps++;
      this.client?.step(); sfx.step();
      const r = this.runners.find((x) => x.isMe); if (r) { r.facing = want; r.hopT = 0; }
      if (this.local.idx % 10 === 0) this.float(this.worldAt(this.myTeam, this.local.idx, 2), i18n.t('miniStairsFloorReached', { floor: this.local.idx }), 'gold');
      if (this.local.idx >= end && end < TOP) this.float(this.worldAt(this.myTeam, end, 2), i18n.t('miniStairsRelayHandOff'), 'gold');
    } else {
      this.stumble = SLIP; this.slips++; sfx.hurt();
      this.float(this.worldAt(this.myTeam, this.local.idx, 2), turn ? i18n.t('miniStairsWrongWay') : i18n.t('miniStairsSlip'), 'bad');
    }
  }
  // 그 팀 탑에서 floor 칸 자리 (위로 up 만큼)
  worldAt(team, floor, up = 0) {
    const st = this.layout[Math.max(0, Math.min(TOP, Math.round(floor)))];
    return new THREE.Vector3(st.x + (this.sideOf(team) ? GAP : -GAP), st.y + up, 0);
  }

  // ---------- 진행 ----------
  update(dt, t) {
    const room = this.snapshot;
    if (!room || room.phase === 'waiting' || !this.layout) { this.avatar?.animate(dt, t, {}); return; }
    if (this.stumble > 0) this.stumble -= dt;
    const now = performance.now(), race = room.race;
    // 내 화면이 서버보다 오래 앞서 있으면 (서버가 버린 칸) 서버 층으로 맞춤
    if (this.myTurn) {
      const server = race[this.myTeam].floor;
      if (this.local.idx > server + 1) { this.local.aheadAt ||= now; if (now - this.local.aheadAt > SNAP_MS) { this.local.idx = server + 1; this.local.aheadAt = 0; } } else this.local.aheadAt = 0;
      if (this.local.idx < server) this.local.idx = server;
    }
    for (const r of this.runners) this.moveRunner(r, race[r.team], dt, t);
    this.paintRace(room);
    this.view(dt, t);
    miniHud({ combo: this.extraText() });
  }
  // 주자 자리: 앞 구간이면 자기 구간 첫 칸에서 대기 · 지금 구간이면 층을 따라 오름 · 끝난 구간이면 바통 칸에서 응원
  moveRunner(r, team, dt, t) {
    const start = this.legStart(r.leg), end = this.legEnd(r.leg);
    let target = team.leg < r.leg ? start : team.leg > r.leg || team.done ? end : team.floor;
    if (r.isMe && this.myTurn) target = this.local.idx;
    target = Math.max(start, Math.min(end, target));
    const diff = target - r.shown;
    if (Math.abs(diff) > 0.001) r.shown += Math.sign(diff) * Math.min(Math.abs(diff), dt * Math.max(9, Math.abs(diff) * 8));
    const lo = Math.floor(r.shown), k = r.shown - lo, a = this.worldAt(r.team, lo), b = this.worldAt(r.team, Math.min(TOP, lo + 1));
    const pos = a.lerp(b, k); pos.y += Math.sin(k * Math.PI) * 0.18;
    if (team.leg < r.leg) pos.z -= 0.32; else if (team.leg > r.leg || (team.done && r.leg < this.legs.length - 1)) pos.z += 0.32; // 바통 칸에서 기다리는 다음 주자 · 끝낸 앞 주자가 겹치지 않게
    if (!r.isMe || !this.myTurn) { const nx = this.layout[Math.min(TOP, Math.ceil(r.shown) + (diff > 0 ? 0 : 1))]; if (nx?.dir) r.facing = nx.dir; }
    r.av.root.position.copy(pos);
    r.av.root.rotation.y = r.facing > 0 ? Math.PI / 2 : -Math.PI / 2;
    r.av.root.rotation.z = r.isMe && this.stumble > 0 ? Math.sin(this.stumble * 40) * 0.25 * (this.stumble / SLIP) : 0;
    const running = team.leg === r.leg && !team.done && Math.abs(diff) > 0.05;
    const finished = team.done && r.leg === this.legs.length - 1;
    r.av.animate(dt, t, { moving: running, run: true, armsUp: finished || (team.leg > r.leg && team.done), wave: team.leg > r.leg && !team.done });
  }
  // 위쪽 진행 막대 (팀마다 63층 · 바통 칸 표시) · 이름표 · 지금 할 일
  paintRace(room) {
    const t = i18n.t, race = room.race, rows = [this.myTeam, 1 - this.myTeam].map((team) => {
      const s = race[team], pct = (s.floor / TOP) * 100, ticks = this.legs.slice(0, -1).map((f) => `<b style="left:${(f / TOP) * 100}%"></b>`).join('');
      return `<div class="sr-row${team === this.myTeam ? ' me' : ''}" style="--team:${TEAM_COLORS[team]}"><span>${t(team === this.myTeam ? 'miniStairsRelayUs' : 'miniStairsRelayThem')}</span><div class="sr-bar"><i style="width:${pct}%"></i>${ticks}</div><em>${s.done ? '🏁' : `${s.floor}F`}</em></div>`;
    }).join('');
    if (rows !== this.raceHtml) { this.raceHtml = rows; this.race.innerHTML = rows; }
    for (const r of this.runners) {
      const s = race[r.team], active = s.leg === r.leg && !s.done;
      r.label.hidden = !active && !r.isMe;
      const at = r.av.root.position.clone().add(new THREE.Vector3(0, 1.1, 0)).project(this.camera);
      r.label.hidden ||= at.z > 1;
      r.label.style.left = `${(at.x * 0.5 + 0.5) * 100}%`; r.label.style.top = `${(-at.y * 0.5 + 0.5) * 100}%`;
    }
    const mine = race[this.myTeam], now = performance.now();
    let text;
    if (this.statusFlash && now < this.statusFlash.until) text = this.statusFlash.text;
    else if (room.phase === 'countdown') text = t('miniStairsRelayGetReady', { floor: this.legStart(this.myLeg) + 1 });
    else if (mine.done) text = t('miniStairsRelayTeamDone');
    else if (this.myTurn) text = t('miniStairsRelayGo', { floor: this.legEnd(this.myLeg) });
    else if (mine.leg < this.myLeg) text = t('miniStairsRelayWait', { name: this.runners.find((r) => r.team === this.myTeam && r.leg === mine.leg)?.label.textContent || '', floor: this.legStart(this.myLeg) + 1 });
    else text = t('miniStairsRelayCheer');
    if (text !== this.statusText) { this.statusText = text; this.statusEl.textContent = text; this.statusEl.classList.toggle('go', this.myTurn); }
  }
  // 카메라: 두 탑 가운데에서 두 팀 지금 주자 사이 높이를 보고, 벌어질수록 뒤로 빠져 둘 다 보이게
  //  너무 벌어지면 (뒤로 빠져도 못 담음) 우리 팀 주자가 화면 안에 남도록 그쪽으로 (상대는 위쪽 진행 막대로)
  view(dt, t) {
    const room = this.snapshot, active = (team) => {
      const s = room?.race?.[team], r = this.runners.find((x) => x.team === team && x.leg === Math.min(s?.leg ?? 0, this.legs.length - 1));
      return r ? r.av.root.position.y : 0;
    };
    const yMe = active(this.myTeam), yThem = active(1 - this.myTeam), done = this.state === 'done';
    const z = done ? 19 : Math.min(24, 13 + Math.abs(yThem - yMe) * 0.9), reach = z * 0.3;
    const y = yMe + Math.max(-reach, Math.min(reach, (yThem - yMe) / 2));
    const pos = new THREE.Vector3(0, y + (done ? 3 : 2.4), z), look = new THREE.Vector3(0, y + 0.9, 0);
    const k = 1 - Math.exp(-dt * (done ? 1.5 : 5));
    this.camPos.lerp(pos, k); this.camLook.lerp(look, k);
    this.camera.position.copy(this.camPos); this.camera.lookAt(this.camLook);
    this.back.position.y = 4 + this.camPos.y * 0.82; this.back.position.x = this.camPos.x * 0.9;
    for (const c of this.clouds) c.position.x += Math.sin(t * 0.2 + c.position.y) * dt * 0.3;
    this.sun.position.set(-4, y + 14, 10); this.sunTarget.position.set(0, y, 0);
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i]; f.t += dt;
      if (f.t < 0) { f.m.visible = false; continue; }
      f.m.visible = true; f.vy -= 2.5 * dt; f.m.position.x += f.vx * dt; f.m.position.y += f.vy * dt;
      if (f.t > 1.6) { this.scene.remove(f.m); f.m.geometry.dispose(); this.fx.splice(i, 1); }
    }
  }
  extraText() {
    const room = this.snapshot; if (!room?.race) return '';
    return i18n.t('miniStairsRelayExtra', { us: room.race[this.myTeam].floor, them: room.race[1 - this.myTeam].floor, top: TOP });
  }

  // ---------- 결과 ----------
  endRace(room) {
    this.state = 'done'; countdown(null); sfx.end();
    const t = i18n.t, won = room.winner === this.myTeam, draw = room.winner < 0;
    if (won) { this.stairs = this.layout.map((s) => ({ ...s, x: s.x - GAP })); this.fireworks(); sfx.gold(); }
    const panel = node('section', '', 'panel game-intro sr-result');
    panel.append(node('h2', draw ? t('miniStairsRelayDraw') : won ? t('miniStairsRelayWin') : t('miniStairsRelayLose')));
    const cols = node('div', '', 'sr-teams');
    for (const team of [this.myTeam, 1 - this.myTeam]) {
      const s = room.race[team], col = node('div', '', `sr-team${team === this.myTeam ? ' mine' : ''}`); col.style.setProperty('--team', TEAM_COLORS[team]);
      col.append(node('h3', `${t(team === this.myTeam ? 'miniStairsRelayUs' : 'miniStairsRelayThem')} · ${s.done ? t('miniStairsRelayTime', { seconds: Number(s.time).toFixed(1) }) : `${s.floor}F`}`));
      const ol = node('ol');
      for (const r of this.runners.filter((x) => x.team === team)) ol.append(node('li', `${t('miniStairsRelayLeg', { n: r.leg + 1, floors: this.legEnd(r.leg) - this.legStart(r.leg) })} ${r.label.textContent}`, r.isMe ? 'me' : ''));
      col.append(ol); cols.append(col);
    }
    panel.append(cols);
    const mine = room.results?.find((r) => r.player === room.you);
    if (mine?.coins) panel.append(node('p', t('miniStairsRelayReward', { coins: mine.coins }), 'sr-reward'));
    else if (room.players.filter((p) => p.leg >= 0 && !p.bot).length < 2) panel.append(node('p', t('miniStairsRelayNoRewardSolo'), 'sr-note'));
    panel.append(node('p', t('miniStairsRelayMyStats', { steps: this.steps || 0, slips: this.slips || 0 }), 'sr-note'));
    const again = node('button', t('miniStairsRelayPlayAgain'), 'btn green'); again.onclick = () => void this.openLobby(); panel.append(again);
    document.getElementById('miniOverlay').append(panel);
  }
  leave() {
    this.epoch = (this.epoch || 0) + 1; void this.client?.leave().catch(() => {}); this.client = null; this.snapshot = null;
    this.clearRace(); countdown(null); super.leave();
  }
}

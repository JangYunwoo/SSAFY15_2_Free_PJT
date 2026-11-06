import * as THREE from 'three';
import { SoccerGame } from './soccer.js';
import { SoccerClient, soccerChatMode } from './soccerClient.js';
import { Avatar, npcLook, validLook } from '../character.js';
import { miniHud, countdown, toast } from '../ui.js';
import { sfx } from '../sfx.js';
import { BALL_RADIUS } from './soccerPhysics.js';
import { SoccerChat } from './soccerChat.js';
import { soccerReadiness, soccerPlayerReadiness } from './soccerLobby.js';
import '../../styles/battle-chat.css';
import rules from '../../../../shared/soccer-multiplayer.json' with { type: 'json' };
import '../../styles/soccerMultiplayer.css';

const node = (tag, text = '', className = '') => { const el = document.createElement(tag); el.textContent = text; el.className = className; return el; };
const TEAM = { B: '블루', R: '레드' }, ROLE = { fw: '공격', df: '수비', gk: '골키퍼' };
export class SoccerMultiplayerGame extends SoccerGame {
  static meta = { ...SoccerGame.meta, id: 'soccermulti', title: '3:3 멀티 축구', duration: 0, hint: 'WASD 이동 · Shift 달리기 · Space 슛 · E 패스 · Q 태클 · 90초 · 빈자리는 AI' };
  build() { super.build(); this.remoteActors = new Map(); this.labels = node('div', '', 'soccer-player-labels'); this.chat = new SoccerChat(text => this.client?.chat(text), { label: '멀티 축구 채팅', mode: (room, me) => soccerChatMode(room, me, this.status === 'online'), passKeyUp: true, onFocus: () => this.cancelInput(), onDone: () => document.getElementById('view')?.focus({ preventScroll: true }) }); this.chat.root.classList.add('soccer-chat'); }
  /** 채팅 입력 중이면 이동 · 슛 키를 경기에 보내지 않는다 */
  get typing() { return !!this.chat?.input && typeof document !== 'undefined' && document.activeElement === this.chat.input; }
  /** 채팅 창을 지금 화면(대기실 · 경기)에 붙이고 연결 상태를 반영 */
  paintChat() { const overlay = typeof document !== 'undefined' && document.getElementById('miniOverlay'); if (!overlay || !this.chat) return; const room = this.snapshot, me = room?.players?.find(p => p.id === room.you); if (!room || !me) { this.chat.root.remove(); return; } this.chat.root.dataset.screen = this.state === 'lobby' ? 'lobby' : 'play'; this.chat.mount(overlay, room, me); }
  onChatEvent(m) { if (m?.t === 'muted') { toast(m.message || '채팅을 보낼 수 없어요.'); return; } if (m?.t === 'chat' || m?.t === 'chat-history') this.chat?.accept(m); }
  onAvatar() { super.onAvatar(); this.player.visible = false; }
  start() { void this.openLobby(); }
  async openLobby() {
    const epoch = this.epoch = (this.epoch || 0) + 1;
    this.state = 'lobby'; this.snapshot = null; this.busy = false; this.error = ''; this.status = 'off'; this.items = []; this.signature = ''; this.lastEvent = null; this.inputState = { x: 0, z: 0, sprint: false };
    this.player.visible = false; for (const p of this.ai) p.root.visible = false; this.clearRemotes(); this.ring.visible = this.facingArrow.visible = false; countdown(null); this.lobbyPanel = null;
    if (this.client) { await this.client.leave().catch(() => {}); if (epoch !== this.epoch) return; }
    this.client = new SoccerClient({ onRoom: r => { if (epoch === this.epoch) this.receive(r); }, onMessage: m => { if (epoch === this.epoch) this.onChatEvent(m); }, onStatus: s => { if (epoch !== this.epoch) return;this.status = s;if (s !== 'online') this.inputState = { x: 0, z: 0, sprint: false };if (this.state === 'lobby') this.paintLobby();else this.paintScore();this.paintChat(); }, onError: message => { if (epoch !== this.epoch) return;this.error = message;if (this.state === 'lobby') this.paintLobby();else toast(message); } });
    miniHud({ title: this.meta.title, showTimer: false, maxHearts: 0, score: 0, combo: '', hint: '2~6명 · 3:3 경기 · 같은 팀으로 모이면 AI 상대와 협동할 수 있어요' });
    this.paintLobby();
    try { const room = await this.client.mine(); if (epoch !== this.epoch) return;if (room && room.phase !== 'finished') this.client.connect(room);else { if (room) { this.client.room = room;await this.client.leave(); } await this.refresh(); } }
    catch (e) { if (epoch === this.epoch) { this.error = e.message;this.paintLobby(); } }
  }
  async refresh() { const client = this.client, epoch = this.epoch;this.busy = true;this.paintLobby();try { const items = await client.list();if (epoch === this.epoch) this.items = items; } catch (e) { if (epoch === this.epoch) this.error = e.message; } finally { if (epoch === this.epoch) { this.busy = false;this.paintLobby(); } } }
  async roomAction(work) { if (this.busy) return;const epoch = this.epoch;this.busy = true;this.error = '';this.paintLobby();try { await work(); } catch (e) { if (epoch === this.epoch) this.error = e.message; } finally { if (epoch === this.epoch) { this.busy = false;if (this.state === 'lobby') this.paintLobby(); } } }
  paintLobby() {
    if (this.state !== 'lobby') return;
    const room = this.snapshot, signature = JSON.stringify([room?.id, room?.players, room?.host, this.status, this.busy, this.error, this.items]);if (signature === this.signature) return;this.signature = signature;
    const panel = node('section', '', 'panel game-intro soccer-lobby');panel.setAttribute('aria-label', '멀티 축구 대기실');panel.dataset.room = String(!!room);panel.append(node('h2', room?.name || '월드컵 경기장 · 멀티 축구'), node('p', '2~6명 · 90초 3:3 경기 · 빈자리는 AI가 맡아요.'), node('p', '블루는 오른쪽, 레드는 왼쪽 골대를 공격해요. 경기 보상은 없는 연습 경기예요.'));
    if (room) {
      const me = room.players.find(p => p.id === room.you), teams = node('div', '', 'soccer-lobby-teams');
      const readiness = soccerReadiness(room), summary = node('div', '', 'soccer-ready-summary');
      summary.dataset.ready = String(readiness.canStart); summary.setAttribute('role', 'status');
      summary.append(node('strong', '준비 완료 ' + readiness.ready + '/' + readiness.total + '명'), node('span', readiness.hint)); panel.append(summary);
      for (const team of ['B', 'R']) {
        const col = node('div', '', `soccer-team ${team}`);col.append(node('h3', `${TEAM[team]} ${team === 'B' ? '→' : '←'}`));
        const members = room.players.filter(p => p.team === team);
        for (const p of members) {
          const state = soccerPlayerReadiness(p), row = node('div', '', 'soccer-player-card'), info = node('div');
          row.dataset.ready = state.state;
          info.append(node('strong', (p.id === room.host ? '♛ ' : '') + p.name + (p.id === room.you ? ' (나)' : '')), node('small', ROLE[p.slot.split('-')[1]]));
          row.append(info, node('span', [state.icon, state.label].filter(Boolean).join(' '), 'soccer-ready-badge')); col.append(row);
        }
        for (let i = members.length; i < 3; i++) col.append(node('p', 'AI 선수', 'soccer-ai-slot'));
        const choose = node('button', me?.team === team ? '내 팀' : `${TEAM[team]}로 이동`, 'btn');choose.disabled = this.status !== 'online' || me?.team === team || members.length >= 3;choose.onclick = () => this.client.send({ t: 'team', team });col.append(choose);teams.append(col);
      }
      const actions = node('div', '', 'soccer-lobby-actions'); panel.append(teams, actions);
      const ready = node('button', me?.ready ? '✓ 준비 완료 · 취소' : '준비하기', 'btn green soccer-ready-button');ready.setAttribute('aria-pressed', String(!!me?.ready));ready.disabled = this.status !== 'online';ready.onclick = () => this.client.send({ t: 'ready', ready: !me?.ready });actions.append(ready);
      if (room.host === room.you) { const start = node('button', '경기 시작', 'btn');start.disabled = this.status !== 'online' || !readiness.canStart;start.onclick = () => this.client.send({ t: 'start' });actions.append(start); }
      const leave = node('button', '방 나가기', 'btn');leave.onclick = () => this.roomAction(async () => { await this.client.leave();this.snapshot = null;this.status = 'off';await this.refresh(); });actions.append(leave);
      panel.append(node('p', this.status === 'online' ? '팀을 고르고 모두 준비한 뒤 방장이 시작해요.' : '서버 연결 중… 끊기면 최대 30초 동안 재접속해요.'));
    } else {
      const name = node('input');name.placeholder = '방 이름 (선택)';name.maxLength = 30;name.setAttribute('aria-label', '축구 게임방 이름');
      const capacity = node('select');capacity.setAttribute('aria-label', '최대 참가 인원');for (const n of [2,4,6]) { const option = node('option', `${n}명`);option.value = n;capacity.append(option); }capacity.value = '6';panel.append(name, capacity);
      const create = node('button', '방 만들기', 'btn green');create.disabled = this.busy;create.onclick = () => this.roomAction(() => this.client.create({ name: name.value, capacity: Number(capacity.value), look: this.ctx.save.look }));panel.append(create);
      const refresh = node('button', '목록 새로고침', 'btn');refresh.disabled = this.busy;refresh.onclick = () => this.refresh();panel.append(refresh);
      const list = node('div', '', 'soccer-room-list');for (const item of this.items) { const join = node('button', `${item.name} · ${item.count}/${item.capacity}명`, 'btn');join.disabled = this.busy || item.count >= item.capacity;join.onclick = () => this.roomAction(() => this.client.join(item.id, { look: this.ctx.save.look }));list.append(join); }if (!this.items.length) list.append(node('p', '대기 중인 방이 없어요. 친구와 새 방을 만들어 보세요.'));panel.append(list);
    }
    if (this.error) { const e = node('p', this.error, 'soccer-room-error');e.setAttribute('role', 'alert');panel.append(e); }
    // 채팅 창은 그대로 두고 패널만 바꾼다 (입력 중인 글 · 포커스 유지)
    if (this.lobbyPanel?.isConnected) this.lobbyPanel.replaceWith(panel); else document.getElementById('miniOverlay').replaceChildren(panel);
    this.lobbyPanel = panel; this.paintChat();
  }
  receive(room) {
    this.snapshot = room;const me = room.players.find(p => p.id === room.you);if (!me) return;this.mine = me;
    if (room.phase === 'waiting') { this.paintLobby();return; }
    if (this.state === 'lobby') {
      this.state = 'play';this.time = room.remaining;this.inputAt = 0;
      this.scoreboard = node('div', '', 'soccer-multi-score');this.statusLine = node('div', '', 'soccer-multi-status');
      const overlay = document.getElementById('miniOverlay');overlay.replaceChildren(this.scoreboard, this.statusLine, this.labels);this.lobbyPanel = null;
      this.ring.visible = this.facingArrow.visible = true;this.ball.position.set(room.ball.x, BALL_RADIUS + room.ball.height, room.ball.z);
      miniHud({ title: this.meta.title, showTimer: true, maxHearts: 0, hint: this.meta.hint });
    }
    if (this.lastEvent !== null && room.eventId !== this.lastEvent && room.goalTeam) { sfx.gold();toast(`${TEAM[room.goalTeam]} 골!`); }this.lastEvent = room.eventId;
    this.paintScore();
    if (room.phase === 'countdown') countdown(Math.max(1, Math.ceil(room.countdown)));else countdown(null);
    if (room.phase === 'finished' && this.state !== 'done') this.endRoom();
    this.paintChat();
  }
  paintScore() {
    if (!this.scoreboard || !this.snapshot || !this.mine) return;const r = this.snapshot;
    this.scoreboard.textContent = `블루 ${r.blue} : ${r.red} 레드 · ${Math.ceil(r.remaining)}초`;
    this.statusLine.textContent = `${TEAM[this.mine.team]} 팀 · ${this.mine.team === 'B' ? '오른쪽 →' : '← 왼쪽'} 골대 공격${this.status !== 'online' ? ' · 연결이 끊겼어요. 재접속 중…' : r.goalTeam ? ` · ${TEAM[r.goalTeam]} 골!` : ''}`;
    miniHud({ score: this.mine.team === 'B' ? r.blue : r.red, timer: r.remaining / rules.duration * 100, combo: `내 골 ${this.mine.goals} · 태클 ${this.mine.tackles}` });
  }
  update(dt, t, keys) {
    if (!this.snapshot || this.snapshot.phase === 'waiting') return;
    const room = this.snapshot;dt = Math.min(dt, .05);
    this.inputState = this.state === 'play' && this.status === 'online' && !this.typing ? { x: Number(keys.has('KeyD') || keys.has('ArrowRight')) - Number(keys.has('KeyA') || keys.has('ArrowLeft')), z: Number(keys.has('KeyS') || keys.has('ArrowDown')) - Number(keys.has('KeyW') || keys.has('ArrowUp')), sprint: keys.has('ShiftLeft') || keys.has('ShiftRight') } : { x: 0, z: 0, sprint: false };
    this.inputAt = (this.inputAt || 0) + dt;if (this.inputAt >= .05 && this.status === 'online' && this.state === 'play') { this.client.input(this.inputState);this.inputAt = 0; }
    for (const actor of room.actors) {
      const human = room.players.find(p => p.slot === actor.id), key = JSON.stringify([human?.id, human?.look, actor.team, actor.role]);let item = this.remoteActors.get(actor.id);
      if (!item || item.key !== key) { if (item) this.disposeRemote(item);const look = validLook(human?.look) ? human.look : npcLook();const av = new Avatar({ ...look, top: 'tee', bottom: 'pants', print: null, pants: '#f4f4f4', shirt: actor.role === 'gk' ? actor.team === 'B' ? '#3fbf6a' : '#f2c428' : actor.team === 'B' ? '#3f7fe0' : '#e04a3a' }, { height: 1.5 });const label = node('span', '', `soccer-name ${actor.team}`);this.labels.append(label);this.scene.add(av.root);av.root.position.set(actor.x, 0, actor.z);item = { key, av, label };this.remoteActors.set(actor.id, item); }
      item.av.root.position.lerp(new THREE.Vector3(actor.x, 0, actor.z), 1 - Math.exp(-dt * 22));item.av.animate(dt, t, { moving: actor.speed > .4, run: actor.speed > 4.8, yaw: actor.yaw, armsUp: !!room.goalTeam && room.goalTeam === actor.team });
      const at = item.av.root.position.clone().add(new THREE.Vector3(0, 2.1, 0)).project(this.camera);item.label.style.left = `${(at.x * .5 + .5) * 100}%`;item.label.style.top = `${(-at.y * .5 + .5) * 100}%`;item.label.textContent = human ? `${human.name}${human.id === room.you ? ' (나)' : ''}${human.connected ? '' : ' · AI 대체'}` : `AI ${ROLE[actor.role]}`;
      if (actor.id === this.mine?.slot) { this.player.position.copy(item.av.root.position);this.player.rotation.y = actor.yaw;this.syncIndicators();this.ring.material.color.set(actor.tackling ? '#62e8ff' : '#ffd23f'); }
    }
    this.ball.position.lerp(new THREE.Vector3(room.ball.x, BALL_RADIUS + room.ball.height, room.ball.z), 1 - Math.exp(-dt * 30));this.ballMesh.rotation.z -= room.ball.vx * dt * 3;this.ballMesh.rotation.x += room.ball.vz * dt * 3;
    this.camera.position.x += (room.ball.x * .35 - this.camera.position.x) * Math.min(1, dt * 2);this.camera.lookAt(this.camera.position.x, 0, .6);
  }
  keyDown(code, event) { if (code === 'Enter' && this.chat?.focus()) { event?.preventDefault(); return; }if (this.typing || this.state !== 'play' || this.status !== 'online' || this.snapshot?.phase !== 'playing' || this.snapshot.goalTeam) return;const action = { Space: 'shoot', KeyE: 'pass', KeyK: 'pass', KeyQ: 'tackle' }[code];if (action) this.client.input({ ...this.inputState, action }); }
  cancelInput() { this.inputState = { x: 0, z: 0, sprint: false };this.client?.input(this.inputState); }
  endRoom() { this.state = 'done';this.cancelInput();countdown(null);const r = this.snapshot, own = this.mine.team === 'B' ? r.blue : r.red, other = this.mine.team === 'B' ? r.red : r.blue;const panel = node('section', '', 'panel game-intro soccer-result');panel.append(node('h2', own > other ? '우리 팀 승리!' : own === other ? '무승부!' : '경기 종료'), node('p', `블루 ${r.blue} : ${r.red} 레드`), node('p', `내 골 ${this.mine.goals} · 태클 성공 ${this.mine.tackles}`), node('p', '멀티 축구는 연습 경기로 냥과 개인 기록을 지급하지 않아요.'));const back = node('button', '대기실로 돌아가기', 'btn green');back.onclick = () => this.openLobby();panel.append(back);document.getElementById('miniOverlay').append(panel);sfx.end(); }
  disposeRemote(item) { item.av.dispose();item.av.root.removeFromParent();item.label.remove(); }
  clearRemotes() { for (const item of this.remoteActors.values()) this.disposeRemote(item);this.remoteActors.clear();this.labels.replaceChildren(); }
  leave() { this.epoch = (this.epoch || 0) + 1;this.cancelInput();this.chat?.reset();this.lobbyPanel = null;void this.client?.leave().catch(() => {});this.client = null;this.snapshot = null;this.clearRemotes();countdown(null);super.leave(); }
}

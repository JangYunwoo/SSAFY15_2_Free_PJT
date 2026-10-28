import * as THREE from 'three';
import { Avatar, npcLook } from '../character.js';
import { ui, miniHud, countdown, toast } from '../ui.js';
import { sfx } from '../sfx.js';
import { SurvivalGame } from './survival.js';
import { SurvivalClient } from './survivalClient.js';
import { buildDrawnBlaster, validateBlaster } from './drawnBlaster.js';
import { attachDrawnScope } from './drawnScope.js';
import { survivalClock } from './survivalView.js';
import { rewardButton } from './survivalRewards.js';
import { survivalRewardRows } from '../../api/survivalApi.js';
import { BOSS_RULES } from './survivalBoss.js';

const STATE = { alive: '전투 중', down: '기절 · 구조 대기', upgrading: '강화 선택 중 · 무적' };
const node = (tag, text, cls) => { const el = document.createElement(tag); if (text) el.textContent = text; if (cls) el.className = cls; return el; };

export class SurvivalCoopGame extends SurvivalGame {
  static meta = { ...SurvivalGame.meta, id: 'survivalcoop', title: '그림 총 협동 생존', hint: 'WASD 이동 · 클릭 발사 · E 길게 구조 · Space 회피 · 우클릭/Q 스코프 · Esc 개인 메뉴' };
  build() { super.build(); this.friends = new Map(); this.threatMarkers = []; }
  start() {
    this.coopMode = true;
    if (!this.chosen) { super.start(); return; }
    void this.openLobby();
  }
  async openLobby() {
    const epoch = (this.lobbyEpoch || 0) + 1; this.lobbyEpoch = epoch;
    this.state = 'lobby'; this.firstPerson = false; this.firing = false; this.rescuing = false; this.localMenu = false; this.upgradeKey = null;
    this.releaseLook(); this.viewRig.visible = false; this.clearCombat(); this.clearFriends(); countdown(null);
    miniHud({ title: this.meta.title, showTimer: false, maxHearts: 0, score: 0, combo: '', hint: this.meta.id === 'survival' ? '싱글 · 서버 기록 및 냥 보상' : '2~6명 협동 · 개인 경험치 · E를 3초 눌러 구조' });
    if (this.client) { await this.client.leave().catch(() => {}); if (epoch !== this.lobbyEpoch) return; }
    this.snapshot = null; this.soloStarted = null; this.lobbySignature = ''; this.connection = 'off'; this.lobbyError = ''; this.roomItems = []; this.busy = false;
    this.client = new SurvivalClient({ onRoom: (room) => { if (epoch === this.lobbyEpoch) this.receiveRoom(room); }, onStatus: (status) => {
      if (epoch !== this.lobbyEpoch) return; this.connection = status;
      if (status !== 'online') { this.firing = false; this.rescuing = false; if (this.snapshot?.phase === 'waiting') this.soloStarted = null; }
      if (this.state === 'lobby') this.paintLobby();
    }, onError: (message) => { if (epoch === this.lobbyEpoch) { this.lobbyError = message; if (this.state === 'lobby') this.paintLobby(); else toast(message); } } });
    this.paintLobby();
    try {
      const current = await this.client.mine(); if (epoch !== this.lobbyEpoch) return;
      if (current && current.phase !== 'finished') { if ((current.mode === 'solo') !== (this.meta.id === 'survival')) throw new Error('다른 모드의 게임에 참여 중이에요. 해당 게임으로 돌아가 주세요.'); this.client.connect(current); }
      else { if (current) { this.client.room = current; await this.client.leave(); } if (this.meta.id === 'survival') await this.client.createSolo({ art: this.art, look: this.ctx.save.look }); else await this.refreshRooms(); }
    } catch (e) { if (epoch === this.lobbyEpoch) { this.lobbyError = e.message; this.paintLobby(); } }
  }
  async refreshRooms() {
    const client = this.client, epoch = this.lobbyEpoch; this.busy = true; this.paintLobby();
    try { const items = await client.list(); if (epoch === this.lobbyEpoch) this.roomItems = items; }
    catch (e) { if (epoch === this.lobbyEpoch) this.lobbyError = e.message; }
    finally { if (epoch === this.lobbyEpoch) { this.busy = false; if (this.state === 'lobby') this.paintLobby(); } }
  }
  paintLobby() {
    const room = this.snapshot;
    if (this.meta.id === 'survival') {
      const panel = node('section', '', 'panel game-intro'); panel.append(node('h2', '혼자 생존하기'), node('p', '서버에 연결하고 있어요. 강화 선택 중에는 전투와 시간이 멈춰요.'));
      if (this.lobbyError) { panel.append(node('p', this.lobbyError)); const retry=node('button','다시 연결','btn'); retry.onclick=()=>this.openLobby();panel.append(retry); }
      if (room?.phase === 'waiting' && this.connection === 'online' && this.soloStarted !== room.id) { this.soloStarted=room.id;this.client.send({t:'ready',ready:true});this.client.send({t:'start'}); }
      document.getElementById('miniOverlay').replaceChildren(panel);return;
    }
    const signature = JSON.stringify([room?.id, room?.host, room?.players.map((p) => [p.id, p.ready, p.connected]), this.connection, this.busy, this.lobbyError, this.roomItems]);
    if (this.lobbySignature === signature) return; this.lobbySignature = signature;
    const panel = node('section', '', 'panel game-intro survival-room-panel'); panel.setAttribute('aria-label', '협동 생존 게임방');
    panel.append(node('h2', room ? room.name : '함께 살아남을 동료를 찾아요'));
    panel.append(node('p', '각자 체력 · 개인 레벨 · 기절한 동료는 E를 3초 눌러 구조해요.'), node('p', '같은 적에게 피해를 준 동료끼리 경험치를 똑같이 나눠 받아요.'));
    if (room) {
      const me = room.players.find((p) => p.id === room.you);
      const list = node('div', '', 'survival-room-members');
      for (const p of room.players) list.append(node('p', `${p.id === room.host ? '👑 ' : ''}${p.name}${p.id === room.you ? ' (나)' : ''} · ${p.connected ? p.ready ? '준비 완료' : '준비 중' : '연결 대기'}`));
      panel.append(list);
      const ready = node('button', me?.ready ? '준비 취소' : '준비하기', 'btn green'); ready.disabled = this.connection !== 'online'; ready.onclick = () => this.client.send({ t: 'ready', ready: !me?.ready }); panel.append(ready);
      if (room.host === room.you) { const start = node('button', '모두 준비됐어요 · 시작', 'btn'); start.disabled = room.players.length < 2 || !room.players.every((p) => p.ready && p.connected); start.onclick = () => this.client.send({ t: 'start' }); panel.append(start); }
      const leave = node('button', '방 나가기', 'btn'); leave.onclick = async () => { await this.client.leave().catch(() => {}); this.snapshot = null; this.connection = 'off'; this.lobbySignature = ''; await this.refreshRooms(); }; panel.append(leave);
      panel.append(node('p', this.connection === 'online' ? '모두 준비한 뒤 방장이 시작할 수 있어요.' : '연결 중이에요. 끊기면 최대 30초 동안 다시 연결해요.'));
    } else {
      const name = node('input'); name.placeholder = '방 이름 (선택)'; name.maxLength = 30; name.setAttribute('aria-label', '게임방 이름');
      const capacity = node('select'); capacity.setAttribute('aria-label', '최대 인원'); for (const n of [2, 3, 4, 5, 6]) { const option = node('option', `${n}명`); option.value = String(n); capacity.append(option); } capacity.value = '6'; panel.append(name, capacity);
      const create = node('button', '새 게임방 만들기', 'btn green'); create.disabled = this.busy; create.onclick = () => this.roomAction(() => this.client.create({ name: name.value, capacity: Number(capacity.value), art: this.art, look: this.ctx.save.look })); panel.append(create);
      const refresh = node('button', '방 목록 새로고침', 'btn'); refresh.disabled = this.busy; refresh.onclick = () => this.refreshRooms(); panel.append(refresh);
      const list = node('div', '', 'survival-room-list');
      for (const item of this.roomItems || []) { const button = node('button', `${item.name} · ${item.count}/${item.capacity}명`, 'btn'); button.disabled = this.busy || item.count >= item.capacity; button.onclick = () => this.roomAction(() => this.client.join(item.id, { art: this.art, look: this.ctx.save.look })); list.append(button); }
      if (!this.roomItems?.length) list.append(node('p', '대기 중인 방이 없어요. 첫 방을 만들어 보세요.')); panel.append(list);
    }
    const ranking = node('button', '🏆 랭킹 · 보상 안내', 'btn'); ranking.onclick=()=>ui.set({survivalRanking:{mode:'coop',participants:Math.max(2,room?.players.length||2)}});panel.append(ranking);
    if (this.lobbyError) { const error = node('p', this.lobbyError, 'survival-room-error'); error.setAttribute('role', 'status'); panel.append(error); }
    document.getElementById('miniOverlay').replaceChildren(panel);
  }
  async roomAction(action) { if (this.busy) return; const epoch = this.lobbyEpoch; this.busy = true; this.lobbyError = ''; this.paintLobby(); try { await action(); } catch (e) { if (epoch === this.lobbyEpoch) this.lobbyError = e.message; } finally { if (epoch === this.lobbyEpoch) { this.busy = false; if (this.state === 'lobby') this.paintLobby(); } } }
  receiveRoom(room) {
    if (['done', 'settling'].includes(this.state)) return;
    this.snapshot = room; const me = room.players.find((p) => p.id === room.you); if (!me) return;
    if (room.phase === 'waiting') { this.paintLobby(); return; }
    if (!this.firstPerson) {
      if (me.art && !validateBlaster(me.art)) this.applyArt(me.art);
      super.reset(); this.state = room.phase === 'countdown' ? 'countdown' : 'play'; this.dragLook = true; this.inputAt = 0;
      this.setupHud();
      this.ownState = me.state; this.setupTeamHud();
      const mouse = node('button', '클릭하여 마우스 조준 시작', 'btn survival-lock-mouse'); mouse.onclick = () => { this.requestLook(); mouse.remove(); }; document.getElementById('miniOverlay').append(mouse);
    }
    this.me = me; this.state = room.phase === 'countdown' ? 'countdown' : room.phase === 'finished' ? this.state : 'play';
    this.model = { player: { x: me.x, z: me.z }, enemies: room.enemies || [], bullets: room.bullets || [], kills: me.kills, xp: me.xp, needXp: me.needXp, hp: me.hp, maxHp: me.maxHp, elapsed: room.elapsed, level: me.level, weapon: { damage: 1.5 }, damage: me.damage, burstCount: me.burstCount, pellets: me.pellets, fireRate: me.fireRate, dashCooldown: me.dashCooldown };
    this.hearts = me.hp; this.maxHearts = me.maxHp; this.score = room.score ?? me.kills * 10;
    Object.assign(this.model,{crit:me.crit||0,range:me.range||0,dash:me.dash||0,sustain:me.sustain||0,pierce:me.pierce||0,ricochet:me.ricochet||0,blast:me.blast||0,bossKills:room.bossKills||0,nextBossAt:room.enemies.some((e)=>e.type==='boss')?Infinity:room.elapsed+(room.nextBossIn??BOSS_RULES.interval)});
    miniHud({ maxHearts: me.maxHp });
    if (room.phase === 'countdown') countdown(Math.max(1, Math.ceil(room.countdown))); else countdown(null);
    for (const event of room.events || []) {
      if (event.type === 'shot') { this.flashTime = .06; sfx.note(220, .04, 'triangle', .035); }
      if (event.type === 'hurt') { this.damageUntil = this.model.elapsed + .25; sfx.hurt(); }
      if (['hurt', 'threat'].includes(event.type) && event.source) this.addThreat(event.source, event.type === 'hurt');
      if(event.type==='blast')this.addBlast(event);
      if(event.type==='bossStart'){this.clearBossWave();toast('보스전 시작! 일반 몹이 사라졌어요. 공격 예고를 피하세요.');}
      if(event.type==='bossDefeated')toast('보스 격파! 각자 특수 탄환을 선택할 수 있어요.');
    }
    if (me.state !== 'alive') { this.firing = false; this.rescuing = false; this.setScoped(false); }
    if (me.state === 'upgrading') this.personalUpgrade();
    else if (this.upgradeKey) { this.upgradeKey = null; this.localMenu = false; this.showFirstPersonHud(); this.setupTeamHud(); }
    this.ownState = me.state;
    if (room.phase === 'finished' && this.state !== 'done') this.finish();
  }
  setupTeamHud() {
    this.teamRows = new Map();
    this.teamLabel = node('div', '', 'survival-team'); this.teamLabel.setAttribute('aria-label', '협동 생존 팀 상태');
    this.actionLabel = node('div', '', 'survival-coop-action'); this.actionLabel.setAttribute('role', 'status');
    document.getElementById('miniOverlay').append(this.teamLabel, this.actionLabel);
  }
  personalUpgrade() {
    const key = `${this.me.choices.map((c) => c.id).join(':')}:${this.me.pending}`;
    if (this.upgradeKey === key) { if (this.upgradeClock) this.upgradeClock.textContent = this.meta.id === 'survival' ? '선택하는 동안 전투와 생존 시간이 멈춰요' : `${Math.max(0, this.me.upgradeMs / 1000).toFixed(1)}초 후 최고 등급 자동 선택`; return; }
    this.upgradeKey = key; this.localMenu = false; this.releaseLook(); this.firing = false;
    const panel = node('section', '', 'panel game-intro survival-upgrade');
    const bossReward=this.me.choices[0]?.source==='boss';
    panel.append(node('h2', bossReward?'보스 격파! 총을 진화시키세요':`Lv.${this.me.choices[0]?.level || this.me.level} 보상 · 내 강화 선택`), node('p', this.meta.id === 'survival' ? '선택하는 동안 전투가 멈춰요. 천천히 고르세요.' : '내 캐릭터만 멈추고 무적이 돼요. 동료의 전투는 계속돼요.'), node('p', bossReward?'관통 · 도탄 · 폭발 / 다시 선택하면 효과가 강화돼요':'일반 · 희귀 · 전설 / 5레벨마다 희귀 이상 보장', 'survival-reward-help'));
    this.upgradeClock = node('p', this.meta.id === 'survival' ? '시간 제한 없음' : `${(this.me.upgradeMs / 1000).toFixed(1)}초 후 최고 등급 자동 선택`); panel.append(this.upgradeClock);
    const choices = node('div', '', 'survival-upgrades');
    for (const card of this.me.choices) choices.append(rewardButton(card, this.me, () => {
      this.client.send({ t: 'upgrade', rewardId: card.id }); choices.querySelectorAll('button').forEach((b) => b.disabled = true);
    }));
    panel.append(choices); document.getElementById('miniOverlay').replaceChildren(panel);
  }
  requestLook() {
    const canvas = document.getElementById('view'); canvas?.focus();
    if (!canvas?.requestPointerLock) { this.dragLook = true; return; }
    try { Promise.resolve(canvas.requestPointerLock()).then(() => { this.dragLook = document.pointerLockElement !== canvas; }).catch(() => { this.dragLook = true; }); } catch { this.dragLook = true; }
  }
  pauseFirstPerson() {
    if (!this.firstPerson || ['done', 'settling'].includes(this.state) || this.me?.state === 'upgrading' || this.localMenu) return;
    this.localMenu = true; this.firing = false; this.rescuing = false; this.setScoped(false); this.releaseLook(); this.stopInput();
    const panel = node('section', '', 'panel game-intro'); panel.append(node('h2', '내 조작 메뉴'), node('p', '전투와 시간은 계속 진행돼요. 내 캐릭터도 공격받을 수 있어요.'));
    const resume = node('button', '계속하기', 'btn green'); resume.onclick = () => { this.localMenu = false; this.showFirstPersonHud(); this.setupTeamHud(); this.requestLook(); }; panel.append(resume, node('p', 'Esc를 한 번 더 누르면 방에서 나가요.'));
    document.getElementById('miniOverlay').replaceChildren(panel); this.menuOpenedAt = performance.now();
  }
  handleEscape() { if (this.state === 'settling') return false; if (this.state === 'lobby' || this.state === 'choose' || this.me?.state === 'upgrading') return false; if (this.localMenu) return performance.now() - this.menuOpenedAt < 250; this.pauseFirstPerson(); return true; }
  cancelInput() { this.stopInput(); this.pauseFirstPerson(); }
  stopInput() { this.firing = false; this.rescuing = false; this.dashPressed = false; this.client?.input({ x: 0, z: 0, yaw: this.yaw, pitch: this.pitch, fire: false, revive: false, dash: false }); }
  keyDown(code) { if (this.localMenu || this.me?.state !== 'alive') return; if (code === 'KeyE') this.rescuing = true; else super.keyDown(code); }
  keyUp(code) { if (code === 'KeyE') this.rescuing = false; }
  pointer(e) { if (!this.localMenu && this.me?.state !== 'upgrading') super.pointer(e); }
  pointerDown(e, w, h) { if (this.localMenu || this.me?.state !== 'alive') return; if (document.pointerLockElement !== document.getElementById('view')) this.requestLook(); super.pointerDown(e, w, h); }
  toggleScope() { if (!this.localMenu && this.me?.state === 'alive') super.toggleScope(); }
  update(dt, t, keys) {
    if (this.state === 'choose') { this.pose(dt, t, false); return; }
    if (this.state === 'lobby' || !this.firstPerson || !this.model || ['done', 'settling'].includes(this.state)) return;
    dt = Math.min(.05, dt);
    if (!this.localMenu && this.me?.state !== 'upgrading' && this.connection === 'online' && performance.now() >= (this.inputAt || 0)) {
      this.inputAt = performance.now() + 50;
      this.client.input({ x: Number(keys.has('KeyD') || keys.has('ArrowRight')) - Number(keys.has('KeyA') || keys.has('ArrowLeft')), z: Number(keys.has('KeyS') || keys.has('ArrowDown')) - Number(keys.has('KeyW') || keys.has('ArrowUp')), yaw: this.yaw, pitch: this.pitch, fire: this.firing && this.me.state === 'alive', dash: !!this.dashPressed, revive: !!this.rescuing }); this.dashPressed = false;
    }
    const target = this.model.player, alpha = 1 - Math.exp(-25 * dt);
    if (Math.hypot(this.player.position.x - target.x, this.player.position.z - target.z) > 5) this.player.position.set(target.x, 0, target.z);
    else { this.player.position.x += (target.x - this.player.position.x) * alpha; this.player.position.z += (target.z - this.player.position.z) * alpha; }
    this.pose(dt, t, Math.hypot(this.player.position.x - target.x, this.player.position.z - target.z) > .03);
    if (this.me.state === 'down') this.camera.position.y = .45;
    this.viewRig.visible = this.me.state === 'alive' && !this.scoped;
    this.flashTime = Math.max(0, (this.flashTime || 0) - dt); this.flash.visible = this.flashTime > 0 && !this.scoped && this.me.state === 'alive'; this.flash.position.copy(this.muzzleWorld);
    this.syncMeshes(); this.syncFriends(dt, t);
    // Text/React HUD follows server snapshots; transforms and warnings remain frame smooth.
    if (this.hudSnapshot !== this.snapshot || this.hudTeamLabel !== this.teamLabel) {
      this.hudSnapshot = this.snapshot; this.hudTeamLabel = this.teamLabel;
      this.renderHud();
      if (!this.localMenu && !this.upgradeKey) { this.renderSurvivalStatus(); this.paintTeam(); }
    }
    if (!this.localMenu && !this.upgradeKey) { this.paintThreats(); if (this.hitVignette) this.hitVignette.style.opacity = this.model.elapsed < this.damageUntil ? '1' : '0'; }
  }
  renderSurvivalStatus() {
    if (!this.statusLabel || !this.model) return;
    const me = this.me;
    this.statusLabel.textContent = this.snapshot ? `생존 ${survivalClock(this.model.elapsed)} · 위험도 ${this.snapshot.stage} · ${me?.burstCount || 1}연사 × ${me?.pellets || 1}발 · 관통 ${me?.pierce||0} / 도탄 ${me?.ricochet||0} / 폭발 ${me?.blast||0}${this.model.enemies.some((e)=>e.type==='boss')?'':` · 다음 보스 ${survivalClock(Math.ceil(this.snapshot.nextBossIn??BOSS_RULES.interval))}`}${this.connection !== 'online' ? ' · 재접속 중 (캐릭터는 맵에 남아요)' : ''}` : '';
  }
  paintTeam() {
    if (!this.teamLabel || !this.snapshot) return;
    const members = new Set();
    for (const p of this.snapshot.players) {
      members.add(p.id);
      let row = this.teamRows.get(p.id);
      if (!row) { row = node('div'); this.teamRows.set(p.id, row); this.teamLabel.append(row); }
      const text = `${p.name}${p.id === this.snapshot.you ? ' (나)' : ''} · Lv.${p.level} · ♥ ${p.hp}/${p.maxHp} · ${p.connected ? STATE[p.state] : '재접속 대기'}`;
      if (row.textContent !== text) row.textContent = text;
    }
    for (const [id, row] of this.teamRows) if (!members.has(id)) { row.remove(); this.teamRows.delete(id); }
    const rescuer = this.snapshot.players.find((p) => p.reviveTarget === this.snapshot.you);
    const action = this.me.state === 'down' ? `기절했어요. 동료의 구조를 기다려요.${rescuer ? ` · 구조 ${Math.round(rescuer.reviveProgress * 100)}%` : ''}` : this.me.reviveTarget ? `동료 구조 중 ${Math.round(this.me.reviveProgress * 100)}% · E를 계속 누르세요` : this.snapshot.players.some((p) => p.state === 'down' && Math.hypot(p.x - this.me.x, p.z - this.me.z) <= 2) ? 'E를 3초간 눌러 동료 구조' : '';
    if (this.actionLabel.textContent !== action) this.actionLabel.textContent = action;
  }
  syncFriends(dt, t) {
    const alive = new Set();
    for (const p of this.snapshot?.players || []) {
      if (p.id === this.snapshot.you) continue; alive.add(p.id);
      let friend = this.friends.get(p.id);
      if (friend && (friend.art !== p.art || friend.look !== p.look)) { this.disposeFriend(friend); this.friends.delete(p.id); friend = null; }
      if (!friend) {
        const avatar = new Avatar(p.look || npcLook({}), { height: 1.6 }); this.scene.add(avatar.root);
        let weapon = null, scope = null;
        if (p.art && !validateBlaster(p.art)) { weapon = buildDrawnBlaster(p.art); weapon.mesh.scale.setScalar(.65); scope = attachDrawnScope(weapon, p.art.scope); this.scene.add(weapon.mesh); }
        const shield = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ color: '#88e4ef', transparent: true, opacity: .18, depthWrite: false })); shield.position.y = 1; avatar.root.add(shield);
        const label = node('div', '', 'survival-friend-label'); document.getElementById('miniOverlay').append(label);
        friend = { avatar, weapon, scope, shield, label, art: p.art, look: p.look }; this.friends.set(p.id, friend); avatar.root.position.set(p.x, 0, p.z);
      }
      const { avatar, weapon, shield, label } = friend, root = avatar.root, alpha = 1 - Math.exp(-16 * dt), distance = Math.hypot(root.position.x - p.x, root.position.z - p.z);
      root.position.x += (p.x - root.position.x) * alpha; root.position.z += (p.z - root.position.z) * alpha;
      avatar.animate(dt, t, { moving: distance > .05, yaw: Math.PI - p.yaw }); root.rotation.z = p.state === 'down' ? -Math.PI / 2 : 0;
      avatar.joints.armR.rotation.set(-1.05, 0, -.08); avatar.joints.armL.rotation.set(-1.05, .2, .1); root.updateMatrixWorld(true);
      if (weapon) { avatar.joints.handR.getWorldPosition(weapon.mesh.position); weapon.mesh.rotation.set(0, Math.PI - p.yaw, 0); weapon.mesh.visible = p.state !== 'down'; }
      shield.visible = p.state === 'upgrading';
      if (!label.isConnected && !this.localMenu && !this.upgradeKey) document.getElementById('miniOverlay').append(label);
      const at = (friend.labelPosition ||= new THREE.Vector3()).set(root.position.x, 2, root.position.z).project(this.camera);
      label.hidden = at.z > 1 || at.z < -1 || Math.abs(at.x) > 1 || Math.abs(at.y) > 1 || this.localMenu || !!this.upgradeKey;
      const text = `${p.name} · ${STATE[p.state]}`; if (label.textContent !== text) label.textContent = text; label.style.left = `${(at.x * .5 + .5) * 100}%`; label.style.top = `${(-at.y * .5 + .5) * 100}%`;
    }
    for (const [id, friend] of this.friends) if (!alive.has(id)) { this.disposeFriend(friend); this.friends.delete(id); }
  }
  disposeFriend(friend) { friend.scope?.dispose(); friend.weapon?.dispose(); friend.shield.geometry.dispose(); friend.shield.material.dispose(); friend.avatar.dispose(); friend.avatar.root.removeFromParent(); friend.label.remove(); }
  clearFriends() { for (const friend of this.friends?.values() || []) this.disposeFriend(friend); this.friends?.clear(); }
  async finish() {
    if (['done', 'settling'].includes(this.state)) return;
    this.state = 'settling'; this.stopInput(); this.setScoped(false); this.releaseLook(); countdown(null);
    const client=this.client, epoch=this.lobbyEpoch;
    const panel=node('section','','panel game-intro');panel.append(node('h2','생존 기록 저장'),node('p','기록과 냥 보상을 확인하고 있어요…'));
    document.getElementById('miniOverlay').replaceChildren(panel);
    const settle=async()=>{
      try {
        const receipt=await client.result();
        if(epoch!==this.lobbyEpoch||!client.current())return;
        this.state='done';document.getElementById('miniOverlay').replaceChildren();
        this.onEnd?.({id:this.meta.id,title:this.resultTitle(),score:receipt.score,coins:receipt.grantedCoins,rows:[...this.resultRows(),...survivalRewardRows(receipt)],settlement:receipt});
      } catch(error) {
        if(epoch!==this.lobbyEpoch||!client.current())return;
        panel.replaceChildren(node('h2','결과 확인이 지연되고 있어요'),node('p',error.message));
        const retry=node('button','다시 확인','btn green');retry.onclick=()=>{retry.disabled=true;void settle();};panel.append(retry,node('p','Esc로 나가도 서버에 저장된 기록과 보상은 유지돼요.'));
      }
    };
    await settle();
  }
  resultTitle() { return this.meta.id === 'survival' ? '이번 생존 기록' : '모두 기절했어요 · 협동 생존 기록'; }
  resultRows() { return [['생존 시간', survivalClock(this.snapshot?.elapsed || 0)], ['팀 보스 격파', `${this.snapshot?.bossKills || 0}회`], ['내 레벨', `Lv.${this.me?.level || 1}`], ['내 경험치', String(Math.round(this.me?.xp || 0))], ['내 처치', String(this.me?.kills || 0)], ['도달 위험도', String(this.snapshot?.stage || 1)], ['특수 탄환', `관통 Lv.${this.me?.pierce || 0} / 도탄 Lv.${this.me?.ricochet || 0} / 폭발 Lv.${this.me?.blast || 0}`]]; }
  leave() { this.lobbyEpoch = (this.lobbyEpoch || 0) + 1; this.stopInput(); void this.client?.leave().catch(() => {}); this.client = null; this.clearFriends(); this.snapshot = null; this.upgradeKey = null; this.localMenu = false; super.leave(); }
}

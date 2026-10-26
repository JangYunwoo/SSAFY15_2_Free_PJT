import * as THREE from 'three';
import { SurvivalGame } from './survival.js';
import { BattleClient } from './battleClient.js';
import { BattleTraining } from './battleTraining.js';
import { battleCameraFrame } from './battleCamera.js';
import { BATTLE_RULES as RULES, battleCategory, moveBattle, reconcileBattle, nearestBattleLoot, battleUpgradeLabel } from './battleModel.js';
import { Avatar, npcLook } from '../character.js';
import { ui, miniHud, countdown, toast } from '../ui.js';
import { buildDrawnBlaster } from './drawnBlaster.js';
import { openBlasterEditor } from './blasterEditor.js';
import { survivalClock, threatDirection } from './survivalView.js';
import { sfx } from '../sfx.js';
import '../../styles/battle-royale.css';

const node = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const button = (label, action) => { const e = node('button', label, 'btn'); e.type = 'button'; e.onclick = action; return e; };
export function demoBattleArt() {
  const pixels = new Array(64 * 40 * 4).fill(0);
  for (let y = 10; y < 28; y++) for (let x = 10; x < (y < 19 ? 55 : 23); x++) { const i = (y * 64 + x) * 4; pixels.splice(i, 4, 74, 130, 180, 255); }
  return { pixels, grip: { x: .25, y: .6 }, muzzle: { x: .85, y: .35 } };
}
export class BattleRoyaleGame extends SurvivalGame {
  static meta = { ...SurvivalGame.meta, id: 'battleroyale', title: '그림 총 배틀로얄 · 데모', hint: 'WASD 이동 · 클릭 발사 · V 1/3인칭 · Q 조준 · E 줍기 · R 장전 · 1/2 교체 · 3 회복 · F 강화 · G 버리기 · M 지도 · Esc 메뉴' };
  build() {
    super.build();
    // Placeholder presentation only. Collision and category rules live in the versioned manifest.
    for (const child of this.scene.children) if (child.isMesh) child.visible = false;
    this.scene.fog = new THREE.Fog('#b7ccda', 95, 180); this.scene.background.set('#b7ccda');
    this.camera.far = 260; this.camera.updateProjectionMatrix();
    this.lights({ pos: [-35, 60, 25], size: 115, intensity: 1.8 });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(220, 220), new THREE.MeshStandardMaterial({ color: '#79927b', roughness: 1 })); ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; this.scene.add(ground);
    const grid = new THREE.GridHelper(220, 44, '#66816a', '#829a83'); grid.position.y = .015; this.scene.add(grid);
    const material = new THREE.MeshStandardMaterial({ color: '#b4a38b', roughness: 1 });
    for (const c of RULES.map.covers) { const box = new THREE.Mesh(new THREE.BoxGeometry(c.width, c.height, c.depth), material); box.position.set(c.x, c.height / 2, c.z); box.castShadow = box.receiveShadow = true; this.scene.add(box); }
    this.zoneMesh = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 6, 96, 1, true), new THREE.MeshBasicMaterial({ color: '#e38655', transparent: true, opacity: .16, side: THREE.DoubleSide, depthWrite: false }));
    this.zoneMesh.position.y = 3; this.scene.add(this.zoneMesh);
    this.lootMeshes = new Map(); this.opponents = new Map(); this.pending = []; this.sampleArt = demoBattleArt();
    this.predicted = { x: 0, z: 0 }; this.epoch = 0; this.inputClock = 0;
    // The inherited firstPerson flag activates shooter input; cameraMode selects the actual view.
    this.cameraMode = 'third';
  }
  start() { void this.openWorkshop(); }
  makeClient(epoch) {
    return new BattleClient({ onRoom: (room) => { if (epoch === this.epoch) this.receiveBattle(room); },
      onStatus: (status) => { if (epoch !== this.epoch) return; this.connection = status; if (status !== 'online') { this.firing = false; this.pending = []; } },
      onError: (message) => { if (epoch !== this.epoch) return; toast(message); this.error = message; if (this.state === 'lobby') this.paintLobby(true); } });
  }
  async openWorkshop() {
    this.training = null;
    const epoch = ++this.epoch; this.state = 'choose'; this.firstPerson = false; this.localMenu = false; this.upgradeVisible = false;
    this.firing = false; this.releaseLook(); this.viewRig.visible = false; countdown(null); this.clearBattleMeshes();
    const previous = this.client; this.client = this.makeClient(epoch); void previous?.leave().catch(() => {});
    this.snapshot = null; this.bank = {}; this.error = ''; this.resultKey = null; this.editor?.dispose(); this.editor = null;
    this.player.visible = true; this.player.position.set(0, 0, 0); this.camera.fov = 46; this.camera.position.set(2.8, 2.5, 4.8); this.camera.lookAt(-1.1, .9, 0); this.camera.updateProjectionMatrix();
    miniHud({ title: this.meta.title, maxHearts: 0, score: 0, combo: '', showTimer: false, hint: '그림은 외형만 변경 · 카테고리가 성능 결정 · 경기 시작은 빈손' });
    this.workshopLoading = true; this.paintWorkshop();
    try { const data = await this.client.artworks(); if (epoch !== this.epoch) return; this.bank = data.items || {}; }
    catch (e) { if (epoch === this.epoch) this.error = e.message; }
    finally { if (epoch === this.epoch) { this.workshopLoading = false; this.paintWorkshop(); } }
  }
  paintWorkshop() {
    const panel = node('section', '', 'panel battle-workshop'); panel.setAttribute('aria-label', '배틀로얄 작업실');
    panel.append(node('h2', '내 그림으로 마지막까지'), node('p', '총·탄약·회복 없이 출발해요. 맵에서 총을 주우면 내 카테고리 그림이 적용돼요.'));
    const solo=node('section','','battle-solo');solo.setAttribute('aria-label','혼자 한 판 테스트');
    solo.append(node('span','BOT 연습 경기','battle-mode-stamp'),node('h3','혼자, 끝까지 한 판'),node('p','나 1명 + 봇 7명 · 빈손 출발 · 최대 8분 · 대전 기록과 보상 없음'));
    const lineup=node('div','','battle-lineup');lineup.setAttribute('aria-label','나 1명과 봇 7명');for(let i=0;i<8;i++)lineup.append(node('span',i?'BOT '+i:'나',i?'':'is-human'));solo.append(lineup);
    const practice=button(this.workshopLoading?'작품 불러오는 중…':'봇 7명과 한 판 시작',()=>this.enterQueue(true));practice.disabled=this.workshopLoading;solo.append(practice);panel.append(solo);
    const classes = node('div', '', 'battle-class-grid');
    for (const [id, c] of Object.entries(RULES.categories)) {
      const card = node('div', '', 'battle-class-card');
      card.append(node('h3', c.name), node('p', '피해 ' + c.damage + (c.pellets > 1 ? ' × ' + c.pellets : '') + ' · 탄창 ' + c.magazine + ' · 장전 ' + c.reload + '초'), node('p', this.bank[id] ? '내 그림 저장됨 · v' + this.bank[id].revision : '예시 외형으로 참가 가능'), button('그림 편집', () => this.editCategory(id)), button('사격 연습 · 기록 없음', () => this.startTraining(id)));
      if (this.bank[id]) card.append(button('이 그림을 기존 생존 모드에 사용', () => { try { localStorage.setItem('seoul-island-blaster-v1:' + (ui.get().player?.id || 'guest'), JSON.stringify(this.bank[id].art)); toast('이 브라우저의 싱글·협동 생존에 같은 외형을 준비했어요.'); } catch { toast('이 브라우저에 그림을 저장할 공간이 부족해요.'); } }));
      classes.append(card);
    }
    panel.append(classes, node('p', '데모: 4~8인 · 6~8분 · 에셋 교체 전 임시 경기장 · 벨 보상 없음'));
    const queue = button(this.workshopLoading ? '작품 불러오는 중…' : '빈손으로 매칭 참가', () => this.enterQueue()); queue.disabled = this.workshopLoading; panel.append(queue);
    panel.append(button('최근 경기 기록', () => this.showHistory()));
    if (this.error) panel.append(node('p', this.error, 'battle-error'));
    document.getElementById('miniOverlay').replaceChildren(panel);
  }
  editCategory(category) {
    this.editor?.dispose(); const epoch = this.epoch, entry = this.bank[category]; this.previewCategory = category;
    this.editor = openBlasterEditor(document.getElementById('miniOverlay'), {
      saved: entry?.art || this.sampleArt,
      onPreview: (art) => { if (epoch === this.epoch) this.applyArt(art); },
      onStart: async (art) => {
        if (this.saving) return; this.saving = true; const panel = document.querySelector('.blaster-editor'), save = panel?.querySelector('[data-action="start"]'); if (save) save.disabled = true;
        try {
          const value = await this.client.saveArtwork(category, art, entry?.revision || 0); if (epoch !== this.epoch) return;
          this.bank = value.items; this.editor?.dispose(); this.editor = null; this.paintWorkshop(); toast('계정에 그림을 저장했어요.');
        } catch (e) { if (epoch === this.epoch) { toast(e.message); panel?.querySelector('.blaster-editor-message')?.replaceChildren(node('span', e.message)); } }
        finally { this.saving = false; if (save?.isConnected) save.disabled = false; }
      }
    });
    const panel = document.querySelector('.blaster-editor'); panel.querySelector('h2').textContent = battleCategory(category).name + ' 외형 만들기';
    panel.querySelector('.blaster-start-rule').textContent = '외형만 저장합니다. 피해·탄창·확대율은 카테고리 규칙이며, 경기에서는 빈손으로 출발해요.';
    panel.querySelector('[data-action="start"]').textContent = '계정에 그림 저장';
    panel.querySelector('small').textContent = '그림의 크기·총구·스코프는 전투 판정을 바꾸지 않아요. 저장은 로그인 계정에 보관돼요.';
    panel.append(button('저장하지 않고 작업실로', () => { this.editor?.dispose(); this.editor = null; this.paintWorkshop(); }));
    const legacy = button('기존 서바이벌 그림 불러오기', () => {
      try { const saved = JSON.parse(localStorage.getItem('seoul-island-blaster-v1:' + (ui.get().player?.id || 'guest'))); if (!saved) return toast('이 브라우저에 이전 그림이 없어요.'); this.editor?.dispose(); this.bank[category] = { revision: entry?.revision || 0, art: saved }; this.editCategory(category); }
      catch { toast('이전 그림을 불러오지 못했어요. 원본은 그대로 보관돼요.'); }
    }); panel.append(legacy);
  }
  async showHistory() {
    const epoch = this.epoch;
    try {
      const { items } = await this.client.history(); if (epoch !== this.epoch) return;
      const panel = node('section', '', 'panel battle-workshop'); panel.append(node('h2', '최근 경기 기록'));
      for (const r of items) panel.append(node('p', r.placement + '위 · 처치 ' + r.kills + ' · 피해 ' + r.damage + ' · ' + survivalClock(r.survived)));
      if (!items.length) panel.append(node('p', '확정된 경기 기록이 없어요.'));
      panel.append(button('작업실로', () => this.paintWorkshop())); document.getElementById('miniOverlay').replaceChildren(panel);
    } catch (e) { toast(e.message); }
  }
  async enterQueue(practice = false) {
    this.training = null;
    if (this.busy) return; this.busy = true; this.editor?.dispose(); this.editor = null;
    this.practiceRequested=practice;
    const epoch = ++this.epoch, previous = this.client; this.client = this.makeClient(epoch); this.state = 'lobby'; this.firstPerson = false; this.firing = false; this.localMenu = false; this.resultKey = null; this.releaseLook(); this.viewRig.visible = false; this.clearBattleMeshes(); this.snapshot = null; this.error = ''; this.paintLobby(true);
    try {
      await previous?.leave().catch(() => {}); if (epoch !== this.epoch) return;
      const current = await this.client.mine(); if (epoch !== this.epoch) return;
      if (current && current.phase !== 'finished' && !!current.practice === practice) this.client.connect(current);
      else if(practice) await this.client.practice({look:this.ctx.save.look});
      else await this.client.create({ look: this.ctx.save.look });
    } catch (e) { if (epoch === this.epoch) { this.error = e.message; this.paintLobby(true); } }
    finally { if (epoch === this.epoch) this.busy = false; }
  }
  paintLobby(force = false) {
    const r = this.snapshot, signature = [r?.players.length, Math.ceil(r?.queueIn || 0), this.error, this.connection].join(':'); if (!force && signature === this.lobbySignature) return; this.lobbySignature = signature;
    const isPractice=r?.practice || this.practiceRequested;
    const panel = node('section', '', 'panel battle-workshop'); panel.append(node('h2', isPractice?'봇 연습 준비':'빈손 출발 준비'), node('p', isPractice?'나 1명 + 봇 7명 · 연결되면 3초 후 시작 · 기록/보상 없음':'실제 참가자 ' + (r?.players.length || 0) + '/8명 · 최소 4명'));
    if (r) {
      for (const p of r.players) panel.append(node('p', p.name + (p.id === r.you ? ' (나)' : '') + ' · ' + (p.connected ? '연결됨' : '접속 확인 중')));
      if(!isPractice) panel.append(node('p', r.players.length < 4 ? '참가자를 기다리고 있어요. 봇은 자동으로 채우지 않아요.' : Math.ceil(r.queueIn) + '초 후 자동 시작 · 모두 연결되어야 해요.'));
      if (!isPractice && r.host === r.you) { const start = button('4명 이상 연결 · 지금 시작', () => this.client.send({ t: 'start' })); start.disabled = r.players.length < 4 || r.players.some((p) => !p.connected); panel.append(start); }
    }
    if (this.error) { panel.append(node('p', this.error, 'battle-error'), button('다시 연결', () => this.enterQueue(!!isPractice))); }
    panel.append(button('매칭 취소 · 작업실', () => this.openWorkshop())); document.getElementById('miniOverlay').replaceChildren(panel);
  }
  receiveBattle(room) {
    this.snapshot = room; this.me = room.players.find((p) => p.id === room.you); if (!this.me) return;
    if (room.phase === 'waiting') { this.state = 'lobby'; this.paintLobby(); return; }
    if (!this.firstPerson) {
      this.firstPerson = true; this.localMenu = false; this.state = 'play'; this.pending = []; this.predicted = { x: this.me.x, z: this.me.z }; this.yaw = this.me.yaw || 0; this.pitch = 0; this.drawHud(); this.setScoped(false);
    }
    this.state = room.phase === 'finished' ? 'done' : 'play';
    this.pending = this.pending.filter((p) => p.seq > this.me.ack);
    if (this.me.alive) this.predicted = reconcileBattle(this.me, this.pending);
    if (room.phase === 'countdown') countdown(Math.max(1, Math.ceil(room.countdown))); else countdown(null);
    for (const event of room.events || []) { if (event.type === 'shot') this.battleShot(); if (event.type === 'hurt') this.hitUntil = performance.now() + 180; }
    if (room.phase === 'finished' || !this.me.alive) { this.firing = false; this.pending = []; const key = room.id + ':' + room.phase + ':' + this.me.alive; if (this.resultKey !== key) { this.resultKey = key; this.showBattleResult(); } }
    this.paintHud();
  }
  drawHud() {
    const host = document.getElementById('miniOverlay'); host.innerHTML = '<div class="battle-hud"><div class="battle-top"></div><canvas class="battle-minimap" width="220" height="220" aria-label="안전지대와 내 위치"></canvas><div class="survival-crosshair"><i></i><i></i><i></i><i></i></div><div class="battle-health"></div><div class="battle-inventory"></div><div class="battle-pickup" role="status"></div><div class="battle-connection" role="status"></div><div class="battle-tools"></div></div>';
    this.hud = host.firstElementChild; this.resultPanel = null; this.upgradePanel = null; this.upgradeVisible = false;
    const tools = this.hud.querySelector('.battle-tools'); tools.append(button('조준 시작', () => this.requestLook())); this.viewButton = button('', () => this.toggleBattleView()); tools.append(this.viewButton); if (!this.training) tools.append(button('강화 [F]', () => this.openUpgrade())); tools.append(button('메뉴', () => this.pauseFirstPerson()));
    miniHud({ title: this.meta.title, maxHearts: 0, score: 0, showTimer: false, combo: '', hint: this.meta.hint }); this.crosshair = this.hud.querySelector('.survival-crosshair'); this.scopeOverlay = null;
  }
  paintHud() {
    if (!this.hud || !this.me) return;
    const r = this.snapshot, me = this.me, eye = r.players.find((p) => p.id === r.observer) || me, gun = eye.weapon, c = battleCategory(gun?.category);
    const alive = r.players.filter((p) => p.alive).length, remaining = r.duration - r.elapsed;
    this.hud.querySelector('.battle-top').textContent = this.training ? '로컬 사격 연습 · 적중 ' + this.training.hits + ' · 피해 ' + Math.round(me.damage) + ' · 기록/보상 없음' : (r.practice?'BOT 연습 · 기록/보상 없음 · ':'') + '생존 ' + alive + '명 · ' + survivalClock(remaining) + ' · 안전지대 ' + Math.round(r.zone[0]) + 'm · 다음 단계 ' + Math.ceil(r.zone[2]) + '초' + (r.supplyIn >= 0 && r.supplyIn <= 30 ? ' · 중앙 보급 ' + Math.ceil(r.supplyIn) + '초' : '') + (me.alive ? '' : ' · 관전 중');
    this.hud.querySelector('.battle-health').textContent = '체력 ' + Math.ceil(eye.hp || 0) + '/100 · 회복 ' + (me.heals || 0) + ' · 강화 칩 ' + (me.chips || 0) + (me.healMs > 0 ? ' · 회복 ' + (me.healMs / 1000).toFixed(1) + '초' : '');
    this.hud.querySelector('.battle-inventory').textContent = (eye.guns || []).map((g, i) => (i === eye.slot ? '▶ ' : '') + (i + 1) + ' ' + (g ? battleCategory(g.category).name + ' ' + g.magazine + '/' + (eye.ammo?.[g.category] || 0) : '무기 없음')).join('  |  ') + (eye.reloadMs > 0 ? ' · 장전 중' : '');
    const item = nearestBattleLoot(r, me); this.pickup = item;
    const firstGun = !gun && r.loot.filter(i => i.type === 'gun').sort((a,b)=>Math.hypot(a.x-me.x,a.z-me.z)-Math.hypot(b.x-me.x,b.z-me.z))[0];
    const replacement = me.guns?.every(Boolean) ? me.guns[me.slot] : null;
    const replaceText = replacement ? ' · ' + (me.slot + 1) + '번 ' + battleCategory(replacement.category).name + ' (' + replacement.magazine + '발 · 강화 ' + Object.values(replacement.mods || {}).reduce((a,b)=>a+b,0) + ')와 교체' : ' · 줍고 장착';
    this.hud.querySelector('.battle-pickup').textContent = item ? '[E] ' + (item.type === 'gun' ? battleCategory(item.category).name + replaceText : { ammo: (battleCategory(item.category)?.name || '') + ' 탄약 ' + item.amount, heal: '회복', chip: '강화 칩' }[item.type]) : firstGun && me.alive ? '무기 없음 · ' + threatDirection(firstGun,me,this.yaw).label + ' ' + Math.ceil(Math.hypot(firstGun.x-me.x,firstGun.z-me.z)) + 'm에 총' : '';
    const zoneCenter = r.zoneCenter || [0,0];
    this.hud.querySelector('.battle-connection').textContent = this.connection !== 'online' ? '연결 복구 중 · 캐릭터는 공격받을 수 있어요' : Math.hypot(eye.x-zoneCenter[0], eye.z-zoneCenter[1]) > r.zone[0] ? '⚠ 안전지대 밖 · 표시된 원 안으로 이동하세요' : '';
    this.hud.classList.toggle('battle-hurt', performance.now() < (this.hitUntil || 0));
    const category = c ? gun.category : null, art = category ? this.artFor(eye, category) : null;
    if (this.mountedCategory !== category || this.mountedArt !== art) {
      this.mountedCategory = category; this.mountedArt = art;
      if (art) this.applyArt(art);
    }
    if (this.scoped && !me.weapon) this.setScoped(false);
    if (this.weapon) this.weapon.mesh.visible = !!art && (this.cameraMode === 'first' || this.scoped || this.player.visible);
    this.viewRig.visible = !!art && this.cameraMode === 'first' && !this.scoped;
    this.viewButton.textContent = '시점: ' + (this.cameraMode === 'third' ? '3인칭' : '1인칭') + ' [V]'; this.viewButton.setAttribute('aria-pressed', String(this.cameraMode === 'first'));
    this.paintMinimap(eye);
    if (me.choices?.length) this.showUpgrade(); else if (this.upgradePanel) { this.upgradePanel.remove(); this.upgradePanel = null; this.upgradeVisible = false; }
    if (this.resultPanel && r.phase === 'finished') this.resultPanel.querySelector('[data-result-state]').textContent = r.practice?'봇 연습 종료 · 대전 기록과 보상에 반영하지 않아요':r.resultSaved ? '경기 기록 저장 완료' : '경기 기록 저장 중…';
  }
  artFor(player, category) { return player.art?.[category]?.art || this.sampleArt; }
  paintMinimap(me) {
    const canvas = this.hud.querySelector('canvas'), g = canvas.getContext('2d'), s = 1; g.clearRect(0, 0, 220, 220); g.fillStyle = '#233c38'; g.fillRect(0, 0, 220, 220);
    const center = this.snapshot.zoneCenter || [0,0], next = this.snapshot.nextZone;
    g.strokeStyle = '#f0be80'; g.lineWidth = 2; g.beginPath(); g.arc(110+center[0], 110+center[1], Math.max(.1, this.snapshot.zone[0] * s), 0, Math.PI * 2); g.stroke();
    if (next) { g.setLineDash([4,4]); g.strokeStyle = '#fff'; g.beginPath(); g.arc(110+next.x,110+next.z,Math.max(.1,next.radius),0,Math.PI*2); g.stroke(); g.setLineDash([]); }
    if (this.snapshot.supplyIn >= 0 && this.snapshot.supplyIn <= 30) { g.fillStyle='#f4d485';g.fillRect(106,114,8,8); }
    g.fillStyle = '#fff'; g.beginPath(); g.arc(110 + me.x, 110 + me.z, 4, 0, Math.PI * 2); g.fill();
    for (const p of this.snapshot.players) if (p.visible && p.alive && p.id !== me.id) { g.fillStyle = '#f4b38c'; g.fillRect(108 + p.x, 108 + p.z, 4, 4); }
  }
  openUpgrade() { if (this.me?.alive) this.client.action('upgradeOpen'); }
  showUpgrade() {
    if (this.closedUpgrade === this.me.upgradeToken) return;
    if (this.upgradePanel?.dataset.token === this.me.upgradeToken) { this.upgradePanel.querySelector('p').textContent = '전투 진행 중 · 무적 없음 · ' + (this.me.upgradeMs / 1000).toFixed(1) + '초'; return; }
    this.upgradeVisible = true; this.firing = false; this.releaseLook(); this.upgradePanel?.remove();
    const panel = node('section', '', 'panel battle-upgrade'); panel.dataset.token = this.me.upgradeToken; panel.append(node('h3', '현재 총 강화'), node('p', '전투 진행 중 · 무적 없음 · 8초'));
    const gun = this.me.guns[this.me.slot], token = this.me.upgradeToken;
    for (const choice of this.me.choices) panel.append(button(battleUpgradeLabel(choice, gun), () => this.client.action('upgrade', -1, { token, choice })));
    panel.append(button('닫기 · 마감은 계속 진행', () => { this.closedUpgrade = token; panel.remove(); this.upgradePanel = null; this.upgradeVisible = false; this.requestLook(); }));
    this.upgradePanel = panel; document.getElementById('miniOverlay').append(panel);
  }
  showBattleResult() {
    this.resultPanel?.remove(); this.upgradePanel?.remove(); this.upgradeVisible = false; this.localMenu = true; this.releaseLook(); this.setScoped(false);
    const survivors = this.snapshot.players.filter(p => p.alive).length;
    const panel = node('section', '', 'panel battle-result'); if(this.snapshot.practice)panel.append(node('span','BOT 연습 경기','battle-mode-stamp')); panel.append(node('h2', this.me.alive ? (survivors > 1 ? '제한 시간 종료 · 공동 1위' : '최후 생존 · 경기 종료') : '탈락 · ' + this.me.placement + '위'), node('p', '처치 ' + this.me.kills + ' · 피해 ' + this.me.damage + ' · 다음 판은 다시 빈손으로 시작해요.'));
    const status = node('p', this.snapshot.phase === 'finished' ? '경기 기록 저장 중…' : '남은 참가자를 관전할 수 있어요.'); status.dataset.resultState = ''; panel.append(status);
    panel.append(button(this.snapshot.practice?'봇과 다시 한 판':'바로 다음 판', () => { this.localMenu = false; void this.enterQueue(!!this.snapshot.practice); }), button('관전 계속', () => { panel.remove(); this.resultPanel = null; this.localMenu = false; }), button('그림 수정 · 작업실', () => this.openWorkshop()));
    this.resultPanel = panel; document.getElementById('miniOverlay').append(panel);
  }
  setScoped(on) { this.scoped = !!on && !!this.me?.weapon && this.me.alive && !this.localMenu; this.camera.fov = this.scoped ? battleCategory(this.me.weapon.category).zoom : 72; this.camera.updateProjectionMatrix(); this.mountViewWeapon(); }
  toggleScope() { this.setScoped(!this.scoped); }
  toggleBattleView() { if (!this.firstPerson || this.localMenu || this.upgradeVisible) return; this.cameraMode = this.cameraMode === 'third' ? 'first' : 'third'; this.firing = false; this.setScoped(false); this.paintHud(); this.pose(0,0,false); }
  resize(aspect) { this.camera.aspect=aspect; this.camera.fov=this.firstPerson ? (this.scoped ? battleCategory(this.me.weapon.category).zoom : 72) : 46; this.camera.updateProjectionMatrix(); }
  requestLook() {
    const canvas=document.getElementById('view'); canvas?.focus();
    const fallback=()=>{ if (!this.firstPerson) return; this.dragLook=true; miniHud({hint:'WASD 이동 · 클릭한 채 드래그 조준/발사 · V 1/3인칭 · Q 조준 · R 장전 · Esc 메뉴'}); };
    if (!canvas?.requestPointerLock) return fallback();
    try { canvas.requestPointerLock()?.catch(fallback); } catch { fallback(); }
  }
  pauseFirstPerson() {
    if (!this.firstPerson || this.localMenu || this.upgradeVisible) return; this.localMenu = true; this.firing = false; this.setScoped(false); this.releaseLook(); this.sendStop();
    const panel = node('section', '', 'panel battle-result'); panel.append(node('h2', '개인 메뉴'), node('p', this.training ? '로컬 연습은 경기 기록과 보상을 남기지 않아요.' : '온라인 경기는 계속돼요. 메뉴 중에도 피해를 받습니다.'));
    panel.append(button('계속하기', () => { panel.remove(); this.localMenu = false; this.requestLook(); }), button('매칭 나가기 · 작업실', () => this.openWorkshop())); document.getElementById('miniOverlay').append(panel); this.menuPanel = panel;
  }
  handleEscape() {
    if (!this.firstPerson) return false;
    if (this.upgradePanel) { this.closedUpgrade = this.me.upgradeToken; this.upgradePanel.remove(); this.upgradePanel = null; this.upgradeVisible = false; return true; }
    if (this.localMenu) { this.menuPanel?.remove(); this.localMenu = false; return true; }
    this.pauseFirstPerson(); return true;
  }
  keyDown(code) {
    if (!this.firstPerson || this.localMenu) return;
    if (code === 'KeyE' && this.pickup) this.client.action('pickup', this.pickup.id);
    if (code === 'KeyR') this.client.action('reload');
    if (code === 'KeyG') this.client.action('drop');
    if (code === 'Digit1' || code === 'Digit2') this.client.action('slot', Number(code.at(-1)) - 1);
    if (code === 'Digit3') this.client.action('heal');
    if (code === 'KeyF') { this.closedUpgrade = null; if (this.me.choices?.length) this.showUpgrade(); else this.openUpgrade(); }
    if (code === 'KeyM') this.hud?.classList.toggle('battle-map-large');
    if (code === 'KeyQ') this.toggleScope();
    if (code === 'KeyV') this.toggleBattleView();
  }
  pointer(e, w, h) { if (!this.localMenu && !this.upgradeVisible) super.pointer(e, w, h); }
  pointerDown(e, w, h) { if (this.me?.alive && !this.localMenu && !this.upgradeVisible) super.pointerDown(e, w, h); }
  cancelInput() { this.firing = false; this.sendStop(); if (this.firstPerson) this.pauseFirstPerson(); }
  sendStop() { this.client?.input({ x: 0, z: 0, yaw: this.yaw || 0, pitch: this.pitch || 0, fire: false }); }
  pose(dt, t, moving) {
    if (!this.firstPerson) { if (this.avatar && this.weapon) super.pose(dt, t, moving); return; }
    if (!this.player) return;
    const firstView=this.cameraMode === 'first' || this.scoped;
    this.viewRig.visible=firstView && !this.scoped && !!this.mountedArt;
    if (firstView) {
      this.player.visible=false; this.camera.position.set(this.player.position.x,1.25,this.player.position.z); this.camera.rotation.set(this.pitch,-this.yaw,0,'YXZ'); this.viewRig.position.set(.24,-.26,-.68);
    } else {
      const eye=this.snapshot?.players.find(p=>p.id===this.snapshot.observer) || this.me;
      const frame=battleCameraFrame(this.player.position,this.yaw,this.pitch,RULES.map.covers,this.snapshot?.players,eye?.id,battleCategory(eye?.weapon?.category)?.range || 85);
      this.camera.position.set(frame.position.x,frame.position.y,frame.position.z); this.camera.lookAt(frame.target.x,frame.target.y,frame.target.z);
      this.player.visible=frame.distance>1;
      this.avatar?.animate(dt,t,{moving,yaw:Math.PI-this.yaw});
      if (this.avatar && this.weapon) {
        const j=this.avatar.joints; j.armL.rotation.set(-1.05,0,.08); j.elbowL.rotation.x=-.08; j.armR.rotation.set(-1.05,-.2,-.1);
        this.player.updateMatrixWorld(true); j.handL.getWorldPosition(this.weapon.mesh.position); this.weapon.mesh.rotation.set(0,Math.PI-this.yaw,0); this.weapon.mesh.visible=!!this.mountedArt && this.player.visible;
      }
    }
    this.camera.updateMatrixWorld(true); if (this.weapon) { this.weapon.mesh.updateMatrixWorld(true); this.muzzleWorld.copy(this.weapon.muzzle).applyMatrix4(this.weapon.mesh.matrixWorld); }
  }
  mountViewWeapon() { if (this.cameraMode === 'first' || this.scoped) { super.mountViewWeapon(); if(this.weapon)this.weapon.mesh.scale.setScalar(.42); } else { if(this.weapon){this.scene.add(this.weapon.mesh);this.weapon.mesh.scale.setScalar(.65);} this.viewRig.visible=false; } }
  battleShot() { const category = this.me?.weapon?.category, c = battleCategory(category); this.flashTime=.06; this.pitch=Math.min(1.1,this.pitch+(c?.recoilPitch || 0)); sfx.note(({pistol:280,rifle:200,shotgun:100})[category] || 220,.035,'triangle',.025); }
  startTraining(category) {
    ++this.epoch; void this.client?.leave().catch(() => {}); this.clearBattleMeshes(); this.firstPerson = false; this.localMenu = false; this.resultKey = null;
    this.training = new BattleTraining(category, this.bank, this.ctx.save.look); this.connection = 'online';
    this.client = { input: () => -1, action: (kind) => this.training?.action(kind), leave: async () => {}, send: () => {} };
    this.receiveBattle(this.training.room); this.requestLook();
  }
  update(dt, t, keys) {
    if (!this.firstPerson) { this.pose(dt, t, false); return; }
    const room = this.snapshot, me = this.me; if (!room || !me) return; dt = Math.min(.05, dt);
    const canMove = me.alive && !this.localMenu && this.connection === 'online' && room.phase === 'playing';
    if (this.training) {
      const input = { x: canMove ? Number(keys.has('KeyD')) - Number(keys.has('KeyA')) : 0, z: canMove ? Number(keys.has('KeyS')) - Number(keys.has('KeyW')) : 0, yaw: this.yaw, pitch: this.pitch, fire: canMove && this.firing };
      this.snapshot = this.training.tick(dt,input); this.me = this.snapshot.players[0]; this.predicted = { x:this.me.x,z:this.me.z };
      if (this.snapshot.events.some(e=>e.type==='shot')) this.battleShot();
    }
    this.inputClock += dt;
    if (this.inputClock >= .05 && this.connection === 'online' && !this.training) {
      this.inputClock %= .05;
      const input = { x: canMove ? Number(keys.has('KeyD') || keys.has('ArrowRight')) - Number(keys.has('KeyA') || keys.has('ArrowLeft')) : 0, z: canMove ? Number(keys.has('KeyS') || keys.has('ArrowDown')) - Number(keys.has('KeyW') || keys.has('ArrowUp')) : 0, yaw: this.yaw, pitch: this.pitch, fire: canMove && this.firing && !this.upgradeVisible };
      const seq = this.client.input(input); if (canMove) { this.pending.push({ seq, input, dt: .05 }); this.pending = this.pending.slice(-40); this.predicted = moveBattle(this.predicted, input); }
    }
    const eye = room.players.find((p) => p.id === room.observer) || me, target = me.alive ? this.predicted : eye;
    const distance = Math.hypot(this.player.position.x - target.x, this.player.position.z - target.z), alpha = distance > 3 ? 1 : 1 - Math.exp(-22 * dt);
    this.player.position.x += (target.x - this.player.position.x) * alpha; this.player.position.z += (target.z - this.player.position.z) * alpha;
    if (!me.alive) { this.yaw = eye.yaw || 0; this.pitch = eye.pitch || 0; }
    const moving=canMove && ['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].some(key=>keys.has(key));
    this.pose(dt, t, moving); this.zoneMesh.scale.set(Math.max(.05, room.zone[0]), 1, Math.max(.05, room.zone[0])); this.zoneMesh.position.x=room.zoneCenter?.[0] || 0; this.zoneMesh.position.z=room.zoneCenter?.[1] || 0;
    this.flashTime = Math.max(0,(this.flashTime || 0)-dt); this.flash.visible = this.flashTime>0 && !!this.mountedArt && !this.scoped; this.flash.position.copy(this.muzzleWorld);
    this.syncBattleMeshes(dt, t); this.paintHud();
  }
  syncBattleMeshes(dt, t) {
    const r = this.snapshot, ids = new Set();
    for (const it of r.loot) {
      ids.add(it.id); let mesh = this.lootMeshes.get(it.id);
      if (!mesh) { mesh = new THREE.Mesh(new THREE.BoxGeometry(it.type === 'gun' ? .9 : .5, .35, .5), new THREE.MeshStandardMaterial({ color: { gun: '#f4d485', ammo: '#c6cbd0', heal: '#e2a4a4', chip: '#99bddd' }[it.type] })); this.scene.add(mesh); this.lootMeshes.set(it.id, mesh); }
      mesh.position.set(it.x, .5 + Math.sin(t * 2) * .08, it.z);
    }
    for (const [id, mesh] of this.lootMeshes) if (!ids.has(id)) { mesh.removeFromParent(); mesh.geometry.dispose(); mesh.material.dispose(); this.lootMeshes.delete(id); }
    const visible = new Set();
    for (const p of r.players) if (p.visible && p.alive && p.id !== r.observer) {
      visible.add(p.id); let peer = this.opponents.get(p.id);
      if (!peer) { const avatar = new Avatar(p.look || npcLook({}), { height: 1.6 }); this.scene.add(avatar.root); const label = node('div', '', 'battle-peer-label'); document.getElementById('miniOverlay').append(label); peer = { avatar, label }; this.opponents.set(p.id, peer); avatar.root.position.set(p.x, 0, p.z); }
      peer.avatar.root.position.lerp(new THREE.Vector3(p.x, 0, p.z), 1 - Math.exp(-16 * dt)); peer.avatar.animate(dt, t, { moving: true, yaw: Math.PI - p.yaw });
      const projected = peer.avatar.root.position.clone().add(new THREE.Vector3(0,2,0)).project(this.camera);
      if (!peer.label.isConnected) document.getElementById('miniOverlay').append(peer.label);
      peer.label.hidden = projected.z < -1 || projected.z > 1 || Math.abs(projected.x) > 1 || Math.abs(projected.y) > 1;
      peer.label.textContent = p.name + ' · ' + (p.weapon ? battleCategory(p.weapon.category).name : '맨손');
      peer.label.style.left = (projected.x + 1) * 50 + '%'; peer.label.style.top = (1 - projected.y) * 50 + '%';
      const art = p.weapon ? this.artFor(p, p.weapon.category) : null;
      if (peer.art !== art) { peer.weapon?.dispose(); peer.art = art; peer.weapon = art ? buildDrawnBlaster(art) : null; if (peer.weapon) { peer.weapon.mesh.scale.setScalar(.65); this.scene.add(peer.weapon.mesh); } }
      if (peer.weapon) { peer.avatar.root.updateMatrixWorld(true); peer.avatar.joints.handR.getWorldPosition(peer.weapon.mesh.position); peer.weapon.mesh.rotation.y = Math.PI - p.yaw; }
    }
    for (const [id, peer] of this.opponents) if (!visible.has(id)) { peer.label.remove(); peer.weapon?.dispose(); peer.avatar.dispose(); peer.avatar.root.removeFromParent(); this.opponents.delete(id); }
    const shots = new Set();
    for (const b of r.bullets) { shots.add(b.id); let mesh = this.bulletMeshes.get(b.id); if (!mesh) { mesh = new THREE.Mesh(this.bulletGeometry, this.bulletMaterials.player); this.scene.add(mesh); this.bulletMeshes.set(b.id, mesh); } mesh.position.set(b.x, b.y, b.z); }
    for (const [id, mesh] of this.bulletMeshes) if (!shots.has(id)) { mesh.removeFromParent(); this.bulletMeshes.delete(id); }
  }
  clearBattleMeshes() { for (const mesh of this.lootMeshes?.values() || []) { mesh.removeFromParent(); mesh.geometry.dispose(); mesh.material.dispose(); } this.lootMeshes?.clear(); for (const peer of this.opponents?.values() || []) { peer.label.remove(); peer.weapon?.dispose(); peer.avatar.dispose(); peer.avatar.root.removeFromParent(); } this.opponents?.clear(); this.clearCombat(); this.mountedArt = null; this.mountedCategory = null; }
  restart() { void this.enterQueue(!!this.snapshot?.practice); }
  leave() { ++this.epoch; this.sendStop(); void this.client?.leave().catch(() => {}); this.client = null; this.training = null; this.clearBattleMeshes(); this.pending = []; this.snapshot = null; this.hud = null; this.resultPanel = null; this.localMenu = false; super.leave(); }
}

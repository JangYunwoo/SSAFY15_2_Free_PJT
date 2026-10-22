import * as THREE from 'three';
import { MiniGame } from './base.js';
import { toonMat, rbox } from '../toon.js';
import { ui, miniHud, countdown, toast } from '../ui.js';
import { sfx } from '../sfx.js';
import { SurvivalModel, COVER, traceProjectile, survivalDifficulty } from './survivalModel.js';
import { EYE_HEIGHT, lookFromMouse, movementFromView, viewDirection, threatDirection, survivalClock } from './survivalView.js';
import { buildDrawnBlaster, validateBlaster } from './drawnBlaster.js';
import { openBlasterEditor } from './blasterEditor.js';
import { attachDrawnScope, scopeZoomCanvas } from './drawnScope.js';
import { survivalExperience, createEnemyHealthResources, createEnemyHealthBar, updateEnemyHealthBar } from './survivalHud.js';

export class SurvivalGame extends MiniGame {
  static meta = { id: 'survival', title: '그림 총 서바이벌', duration: 0, hearts: 5, fov: 72, sky: '#172c47', hint: 'WASD 이동 · 마우스 조준 · 클릭 발사 · 우클릭/Q 스코프 · Space 회피 · Esc 일시정지' };
  build() {
    this.lights({ pos: [-8, 20, 12], size: 18, intensity: 2.4 });
    this.scene.fog = new THREE.Fog('#172c47', 40, 80);
    this.tileGround(28, 28, (x, y) => (x + y) % 2 ? 'plaza' : 'road', 29);
    const addBox = (w, h, d, color, x, y, z) => { const m = new THREE.Mesh(rbox(w, h, d), toonMat(color)); m.position.set(x, y, z); this.scene.add(m); return m; };
    for (const sign of [-1, 1]) {
      addBox(28, 0.5, 0.4, '#5a8cba', 0, 0.25, sign * 14);
      addBox(0.4, 0.5, 28, '#5a8cba', sign * 14, 0.25, 0);
    }
    for (const c of COVER) {
      addBox(1.5, 1.2, 1.5, '#e6a85c', c.x, 0.6, c.z);
      addBox(1.58, 0.12, 1.58, '#ffe4a6', c.x, 1.2, c.z);
    }
    for (let i = 0; i < 24; i++) {
      const a = i / 24 * Math.PI * 2;
      addBox(0.22, 1.2, 0.22, i % 2 ? '#68d7f2' : '#f0b6ff', Math.cos(a) * 14.2, 0.6, Math.sin(a) * 14.2);
    }
    this.enemyMeshes = new Map(); this.bulletMeshes = new Map();
    this.healthBars = createEnemyHealthResources();
    this.robotGeometry = new THREE.SphereGeometry(0.46, 12, 8); this.eyeGeometry = new THREE.SphereGeometry(0.07, 8, 6);
    this.enemyMaterials = { chaser: toonMat('#f399b5'), runner: toonMat('#ffd15b'), shooter: toonMat('#bba1f8') };
    this.eyeMaterial = toonMat('#25344e'); this.bulletGeometry = new THREE.SphereGeometry(0.105, 8, 6);
    this.bulletMaterials = { player: new THREE.MeshBasicMaterial({ color: '#80f2ff' }), enemy: new THREE.MeshBasicMaterial({ color: '#ff7f8e' }) };
    this.aimMarker = new THREE.Mesh(new THREE.RingGeometry(0.22, 0.28, 24), new THREE.MeshBasicMaterial({ color: '#65e6ff', side: THREE.DoubleSide }));
    this.aimMarker.rotation.x = -Math.PI / 2; this.aimMarker.position.set(0, 0.03, 7); this.scene.add(this.aimMarker);
    this.flash = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), new THREE.MeshBasicMaterial({ color: '#fff2a0' })); this.flash.visible = false; this.scene.add(this.flash);
    this.muzzleWorld = new THREE.Vector3(); this.aim = { x: 0, z: 7 }; this.yaw = 0;
    this.firstPerson = false; this.pitch = 0;
    this.viewRig = new THREE.Group(); this.camera.add(this.viewRig); this.scene.add(this.camera); this.viewRig.visible = false;
    const gloveMaterial = toonMat('#f2c29b');
    for (const [x, y, z] of [[0, -0.07, 0.02], [-0.13, -0.07, -0.26]]) {
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 8), gloveMaterial); hand.position.set(x, y, z); hand.scale.set(0.8, 1, 1.2); this.viewRig.add(hand);
    }
    this.lockChanged = () => {
      if (document.pointerLockElement !== document.getElementById('view') && this.firstPerson && ['play', 'countdown'].includes(this.state) && !this.dragLook) this.pauseFirstPerson();
    };
    document.addEventListener('pointerlockchange', this.lockChanged);
    this.camera.position.set(0, 22, 18); this.camera.lookAt(0, 0, 0);
  }
  onAvatar() { if (this.art) this.applyArt(this.art); }
  applyArt(art) {
    this.scopeModel?.dispose(); this.weapon?.dispose(); this.art = art; this.weapon = buildDrawnBlaster(art); this.scene.add(this.weapon.mesh);
    this.scopeModel = attachDrawnScope(this.weapon, art.scope);
    if (this.firstPerson) this.mountViewWeapon();
    this.pose(0.016, 0, false);
  }
  start() {
    this.firing = false;
    if (!this.chosen) {
      this.firstPerson = false; this.viewRig.visible = false; this.releaseLook();
      this.state = 'choose'; countdown(null); this.clearCombat(); this.setupHud();
      miniHud({ showTimer: false, maxHearts: 0, score: 0, combo: '', hint: '총 그림이 오른쪽 캐릭터에 바로 반영됩니다' });
      this.player?.position.set(0, 0, 0); if (this.player) this.player.visible = true; this.yaw = -0.5;
      this.camera.fov = 46; this.camera.updateProjectionMatrix(); this.camera.position.set(2.8, 2.5, 4.8); this.camera.lookAt(-1.1, 0.9, 0);
      const owner = ui.get().player?.id || 'guest'; this.artKey = `seoul-island-blaster-v1:${owner}`;
      let saved;
      try { saved = JSON.parse(localStorage.getItem(this.artKey)); } catch { /* 첫 그림 */ }
      this.editor?.dispose();
      this.editor = openBlasterEditor(document.getElementById('miniOverlay'), {
        saved, onPreview: (art) => this.applyArt(art),
        onStart: (art) => {
          if (validateBlaster(art)) return;
          this.applyArt(art);
          try { localStorage.setItem(this.artKey, JSON.stringify(art)); } catch { toast('그림을 저장할 공간이 부족해요. 이번 판에는 적용돼요.'); }
          this.editor?.dispose(); this.editor = null; this.chosen = true;
          document.getElementById('view')?.focus(); this.start();
        },
      });
      return;
    }
    super.start();
    this.requestLook();
  }
  reset() {
    this.clearCombat(); this.model = new SurvivalModel(); this.hearts = this.model.hp; this.maxHearts = this.model.maxHp; this.threatMarkers = []; this.damageUntil = 0; this.player.position.set(0, 0, 0); this.player.visible = true;
    this.yaw = 0; this.pitch = -0.045; this.flashTime = 0; this.firing = false; this.dashPressed = false; this.dragLook = false; this.lastPointer = null;
    this.scoped = false; this.firstPerson = true; this.camera.fov = 72; this.camera.updateProjectionMatrix(); this.mountViewWeapon(); this.showFirstPersonHud(); this.pose(0, 0, false);
  }
  clearCombat() {
    for (const mesh of this.enemyMeshes.values()) this.scene.remove(mesh);
    for (const mesh of this.bulletMeshes.values()) this.scene.remove(mesh);
    this.enemyMeshes.clear(); this.bulletMeshes.clear(); this.flash.visible = false; this.aimMarker.visible = false;
  }
  resize(aspect) { this.camera.aspect = aspect; this.camera.fov = this.firstPerson ? (this.scoped ? 32 : 72) : 46; this.camera.updateProjectionMatrix(); }
  update(dt, t, keys) {
    if (this.state === 'choose') { this.pose(dt, t, false); return; }
    super.update(Math.min(dt, 0.05), t, keys);
    if (this.firstPerson && this.player) this.player.visible = false;
  }
  mountViewWeapon() {
    if (!this.weapon) return;
    this.viewRig.add(this.weapon.mesh); this.viewRig.visible = true;
    this.weapon.mesh.position.set(0, 0, 0); this.weapon.mesh.rotation.set(0, Math.PI + 0.12, 0); this.weapon.mesh.scale.setScalar(0.65);
  }
  pose(dt, t, moving) {
    if (!this.avatar || !this.weapon) return;
    if (this.firstPerson) {
      this.player.visible = false;
      const bob = moving ? Math.sin(t * 11) * 0.012 : 0;
      this.camera.position.set(this.player.position.x, EYE_HEIGHT + bob, this.player.position.z);
      this.camera.rotation.set(this.pitch, -this.yaw, 0, 'YXZ');
      this.viewRig.position.set(0.26, -0.31 + bob * 0.4, -0.56 + (this.flashTime > 0 ? 0.035 : 0));
      this.camera.updateMatrixWorld(true); this.muzzleWorld.copy(this.weapon.muzzle).applyMatrix4(this.weapon.mesh.matrixWorld);
      return;
    }
    this.avatar.animate(dt, t, { moving, yaw: this.yaw });
    const J = this.avatar.joints;
    J.armR.rotation.set(-1.05, 0, -0.08); J.elbowR.rotation.x = -0.08;
    J.armL.rotation.set(-1.05, 0.2, 0.1);
    this.player.updateMatrixWorld(true);
    J.handR.getWorldPosition(this.weapon.mesh.position);
    this.weapon.mesh.rotation.set(0, this.player.rotation.y, 0);
    this.weapon.mesh.updateMatrixWorld(true);
    this.muzzleWorld.copy(this.weapon.muzzle).applyMatrix4(this.weapon.mesh.matrixWorld);
  }
  pointer(e, width, height) {
    if (!this.firstPerson || !['play', 'countdown'].includes(this.state)) return;
    const locked = document.pointerLockElement === document.getElementById('view');
    const dx = locked ? e.movementX : this.dragLook && this.firing && this.lastPointer ? e.clientX - this.lastPointer.x : 0;
    const dy = locked ? e.movementY : this.dragLook && this.firing && this.lastPointer ? e.clientY - this.lastPointer.y : 0;
    const sensitivity = this.scoped ? 0.4 : 1;
    Object.assign(this, lookFromMouse(this.yaw, this.pitch, dx * sensitivity, dy * sensitivity)); this.lastPointer = { x: e.clientX, y: e.clientY };
  }
  pointerDown(e, w, h) {
    if (this.state !== 'play' || e.button !== 0) return;
    if (document.pointerLockElement !== document.getElementById('view') && !this.dragLook) { this.requestLook(); return; }
    this.pointer(e, w, h); this.firing = true;
  }
  pointerUp(e) { if (e && e.button !== 0) return; this.firing = false; this.lastPointer = null; }
  secondaryDown() { this.toggleScope(); }
  toggleScope() {
    if (this.state !== 'play' || !this.art?.scope?.enabled) return;
    this.setScoped(!this.scoped);
  }
  setScoped(on) {
    this.scoped = !!on && !!this.art?.scope?.enabled;
    this.camera.fov = this.scoped ? 32 : 72; this.camera.updateProjectionMatrix();
    this.viewRig.visible = !this.scoped && this.firstPerson;
    this.flash.visible = false;
    this.scopeOverlay?.classList.toggle('hidden', !this.scoped);
    this.crosshair?.classList.toggle('hidden', this.scoped);
  }
  cancelInput() { this.firing = false; this.dashPressed = false; this.lastPointer = null; if (this.firstPerson && ['play', 'countdown'].includes(this.state)) this.pauseFirstPerson(); }
  releaseLook() { if (document.pointerLockElement === document.getElementById('view')) document.exitPointerLock(); }
  requestLook() {
    const canvas = document.getElementById('view'); canvas?.focus();
    const fallback = () => { if (!this.firstPerson) return; this.dragLook = true; miniHud({ hint: 'WASD 이동 · 클릭한 채 드래그로 조준/발사 · 우클릭/Q 스코프 · Space 회피 · Esc 일시정지' }); };
    if (!canvas?.requestPointerLock) { fallback(); return; }
    try { const pending = canvas.requestPointerLock(); pending?.catch(fallback); } catch { fallback(); }
  }
  showFirstPersonHud() {
    document.getElementById('miniOverlay').innerHTML = '<div class="survival-crosshair" aria-label="중앙 조준점"><i></i><i></i><i></i><i></i></div><div class="survival-hit-vignette"></div>';
    this.crosshair = document.querySelector('.survival-crosshair'); this.scopeOverlay = null;
    if (this.art?.scope?.enabled) {
      const overlay = document.createElement('div'); overlay.className = 'survival-scope hidden'; overlay.setAttribute('aria-label', '직접 그린 스코프 확대 조준');
      const lens = document.createElement('div'); lens.className = 'survival-scope-lens'; const image = scopeZoomCanvas(this.art); image.setAttribute('aria-label', '총 그림의 색과 윤곽을 반영한 스코프 테두리와 조준선'); lens.append(image);
      const center = document.createElement('i'); center.className = 'survival-scope-center'; lens.append(center); overlay.append(lens);
      document.getElementById('miniOverlay').append(overlay); this.scopeOverlay = overlay;
    }
    this.threatLayer = document.createElement('div'); this.threatLayer.className = 'survival-threat-layer'; this.threatLayer.setAttribute('aria-label', '공격 방향 표시');
    this.statusLabel = document.createElement('div'); this.statusLabel.className = 'survival-status';
    document.getElementById('miniOverlay').append(this.threatLayer, this.statusLabel);
    this.experiencePanel = document.createElement('div'); this.experiencePanel.className = 'survival-experience';
    this.experiencePanel.innerHTML = '<div class="survival-experience-caption"><b></b><span></span></div><div class="survival-experience-track" role="progressbar" aria-label="내 경험치" aria-valuemin="0"><i></i></div>';
    this.experienceLevel = this.experiencePanel.querySelector('b'); this.experienceText = this.experiencePanel.querySelector('span');
    this.experienceTrack = this.experiencePanel.querySelector('[role="progressbar"]'); this.experienceFill = this.experiencePanel.querySelector('i');
    document.getElementById('miniOverlay').append(this.experiencePanel); this.renderExperience();
    this.renderSurvivalStatus();
    this.setScoped(false);
    this.hitVignette = document.querySelector('.survival-hit-vignette');
  }
  pauseFirstPerson() {
    if (!['play', 'countdown'].includes(this.state)) return;
    this.setScoped(false);
    this.model?.cancelFire(); this.threatMarkers = [];
    this.resumeState = this.state; this.state = 'paused'; this.pausedAt = performance.now(); this.firing = false; this.lastPointer = null; this.releaseLook(); countdown(null);
    const panel = document.createElement('section'); panel.className = 'panel game-intro survival-pause';
    panel.innerHTML = '<h2>잠시 쉬어가요</h2><p>계속하기를 누르면 마우스로 시야를 움직일 수 있어요.</p><button class="btn green big">계속하기</button><p>Esc를 한 번 더 누르면 나가요.</p>';
    panel.querySelector('button').onclick = () => { this.state = this.resumeState; this.showFirstPersonHud(); this.requestLook(); };
    document.getElementById('miniOverlay').replaceChildren(panel);
  }
  handleEscape() {
    if (this.firstPerson && ['play', 'countdown'].includes(this.state)) { this.pauseFirstPerson(); return true; }
    return this.state === 'paused' && performance.now() - this.pausedAt < 250;
  }
  keyDown(code) { if (code === 'Space' && this.state === 'play') this.dashPressed = true; if (code === 'KeyQ') this.toggleScope(); }
  idle(dt, t) { this.pose(dt, t, false); }
  step(dt, t, keys) {
    const x = Number(keys.has('KeyD') || keys.has('ArrowRight')) - Number(keys.has('KeyA') || keys.has('ArrowLeft'));
    const z = Number(keys.has('KeyS') || keys.has('ArrowDown')) - Number(keys.has('KeyW') || keys.has('ArrowUp'));
    const movement = movementFromView(x, z, this.yaw);
    this.model.tick(dt, { ...movement, dash: this.dashPressed }); this.dashPressed = false;
    this.player.position.set(this.model.player.x, 0, this.model.player.z);
    this.pose(dt, t, !!(x || z));
    const direction = viewDirection(this.yaw, this.pitch), from = this.camera.position;
    const far = { x: from.x + direction.x * 50, y: from.y + direction.y * 50, z: from.z + direction.z * 50 };
    const hit = traceProjectile(from, far, this.model.enemies, 0);
    const distance = hit ? Math.min(1, hit.t + 0.003) : 1;
    this.aim = { x: from.x + (far.x - from.x) * distance, y: from.y + (far.y - from.y) * distance, z: from.z + (far.z - from.z) * distance };
    this.model.shoot(this.muzzleWorld, this.aim, this.firing);
    for (const event of this.model.events) {
      if (event.type === 'shot') { this.flashTime = 0.06; sfx.note(220, 0.04, 'triangle', 0.035); }
      if (event.type === 'hurt') { sfx.hurt(); this.hitFlash = 0.6; this.damageUntil = t + 0.25; }
      if ((event.type === 'hurt' || event.type === 'threat') && event.source) this.addThreat(event.source, event.type === 'hurt');
      if (event.type === 'kill') this.float(new THREE.Vector3(event.x, 1.2, event.z), '+10', 'good');
    }
    this.flashTime = Math.max(0, this.flashTime - dt); this.flash.visible = this.flashTime > 0 && !this.scoped; this.flash.position.copy(this.muzzleWorld);
    this.hearts = this.model.hp; this.maxHearts = this.model.maxHp; this.score = this.model.kills * 10;
    if (this.hitVignette) this.hitVignette.style.opacity = t < (this.damageUntil || 0) ? '1' : '0';
    miniHud({ maxHearts: this.maxHearts }); this.syncMeshes();
    this.renderSurvivalStatus(); this.paintThreats();
    if (this.model.upgradeDue && this.model.hp > 0) this.chooseUpgrade();
  }
  addThreat(source, hit) {
    const sector = threatDirection(source, this.model.player, this.yaw).sector;
    const previous = this.threatMarkers.find((m) => threatDirection(m.source, this.model.player, this.yaw).sector === sector);
    if (previous) { previous.source = { ...source }; previous.hit ||= hit; previous.until = this.model.elapsed + (previous.hit ? 1.2 : 0.75); }
    else this.threatMarkers.push({ source: { ...source }, hit, until: this.model.elapsed + (hit ? 1.2 : 0.75) });
    if (this.threatMarkers.length > 8) this.threatMarkers.shift();
  }
  paintThreats() {
    this.threatMarkers = this.threatMarkers.filter((m) => m.until > this.model.elapsed);
    this.threatLayer.replaceChildren(...this.threatMarkers.map((m) => {
      const { angle, label } = threatDirection(m.source, this.model.player, this.yaw), el = document.createElement('div');
      el.className = `survival-threat${m.hit ? ' hit' : ''}`;
      el.style.left = `clamp(65px, ${50 + Math.sin(angle) * 42}%, calc(100% - 65px))`; el.style.top = `clamp(120px, ${50 - Math.cos(angle) * 36}%, calc(100% - 95px))`;
      el.style.setProperty('--threat-angle', `${angle}rad`); el.style.opacity = String(Math.min(1, (m.until - this.model.elapsed) / 0.3));
      el.innerHTML = `<i></i><b>${label} ${m.hit ? '피격' : '탄환 접근'}</b>`; return el;
    }));
  }
  renderSurvivalStatus() {
    if (this.statusLabel) this.statusLabel.textContent = `생존 ${survivalClock(this.model.elapsed)} · 위험도 ${survivalDifficulty(this.model.elapsed).stage} · ${this.model.burstCount === 1 ? '단발' : this.model.burstCount + '연사'} × ${this.model.pellets}발 · 공격력 ${(this.model.weapon.damage * this.model.damage).toFixed(1)}`;
  }
  renderExperience() {
    if (!this.experiencePanel?.isConnected || !this.model) return;
    const { level, current, required, ratio } = survivalExperience(this.model);
    this.experienceLevel.textContent = `Lv.${level}`; this.experienceText.textContent = `${current} / ${required} EXP`;
    this.experienceFill.style.width = `${ratio * 100}%`;
    this.experienceTrack.setAttribute('aria-valuenow', String(current)); this.experienceTrack.setAttribute('aria-valuemax', String(required));
    this.experienceTrack.setAttribute('aria-valuetext', `레벨 ${level}, 다음 레벨까지 경험치 ${current} / ${required}`);
  }
  syncMeshes() {
    this.renderExperience();
    const alive = new Set(this.model.enemies.map((e) => e.id));
    for (const [id, mesh] of this.enemyMeshes) if (!alive.has(id)) { mesh.removeFromParent(); this.enemyMeshes.delete(id); }
    for (const enemy of this.model.enemies) {
      let robot = this.enemyMeshes.get(enemy.id);
      if (!robot) {
        robot = new THREE.Group(); const body = new THREE.Mesh(this.robotGeometry, this.enemyMaterials[enemy.type]); body.position.y = 0.65; robot.add(body);
        for (const x of [-0.16, 0.16]) { const eye = new THREE.Mesh(this.eyeGeometry, this.eyeMaterial); eye.position.set(x, 0.75, 0.39); robot.add(eye); }
        const ring = new THREE.Mesh(this.robotGeometry, this.enemyMaterials[enemy.type]); ring.scale.set(0.72, 0.12, 0.72); ring.position.y = 0.13; robot.add(ring);
        robot.userData.healthBar = createEnemyHealthBar(this.healthBars); robot.add(robot.userData.healthBar);
        this.scene.add(robot); this.enemyMeshes.set(enemy.id, robot);
      }
      robot.position.set(enemy.x, Math.sin(this.model.elapsed * 6 + enemy.id) * 0.06, enemy.z); robot.rotation.y = Math.atan2(this.player.position.x - enemy.x, this.player.position.z - enemy.z);
      const health = robot.userData.healthBar; updateEnemyHealthBar(health, enemy.hp, enemy.maxHp);
      health.quaternion.copy(robot.quaternion).invert().multiply(this.camera.quaternion);
    }
    const bullets = new Set(this.model.bullets.map((b) => b.id));
    for (const [id, mesh] of this.bulletMeshes) if (!bullets.has(id)) { mesh.removeFromParent(); this.bulletMeshes.delete(id); }
    for (const bullet of this.model.bullets) {
      let mesh = this.bulletMeshes.get(bullet.id);
      if (!mesh) { mesh = new THREE.Mesh(this.bulletGeometry, this.bulletMaterials[bullet.enemy ? 'enemy' : 'player']); this.scene.add(mesh); this.bulletMeshes.set(bullet.id, mesh); }
      mesh.position.set(bullet.x, bullet.y ?? 0.95, bullet.z); mesh.scale.set(1, 1, bullet.enemy ? 1.5 : 2);
      mesh.rotation.y = Math.atan2(bullet.vx, bullet.vz);
    }
  }
  chooseUpgrade() {
    this.setScoped(false);
    this.model.cancelFire(); this.threatMarkers = [];
    this.state = 'upgrade'; this.firing = false;
    this.releaseLook();
    const panel = document.createElement('section'); panel.className = 'panel game-intro survival-upgrade';
    panel.innerHTML = `<span class="blaster-eyebrow">LEVEL ${this.model.level}</span><h2>어떤 힘을 더할까요?</h2><p>하나를 선택하세요. 고르는 동안 시간과 탄환이 멈춰요.</p><div class="survival-upgrades">${this.model.upgradeChoices().map((choice) => `<button class="btn" data-upgrade="${choice.id}">${choice.label}</button>`).join('')}</div>`;
    panel.onclick = (e) => { const kind = e.target.closest('[data-upgrade]')?.dataset.upgrade; if (this.model.upgrade(kind)) { panel.remove(); this.state = 'play'; this.hearts = this.model.hp; this.maxHearts = this.model.maxHp; sfx.gold(); this.showFirstPersonHud(); this.requestLook(); } };
    document.getElementById('miniOverlay').replaceChildren(panel);
  }
  extraText() { return this.model ? `Lv.${this.model.level} · ${this.model.kills} 처치 · 회피 ${this.model.dashCooldown > 0 ? this.model.dashCooldown.toFixed(1) + '초' : '준비'}` : ''; }
  resultTitle() { return '이번 생존 기록'; }
  resultRows() { return [['생존 시간', survivalClock(this.model.elapsed)], ['처치한 로봇', `${this.model.kills}마리`], ['도달 레벨', `Lv.${this.model.level}`], ['최종 위험도', `${survivalDifficulty(this.model.elapsed).stage}`], ['내 총', `${this.model.burstCount === 1 ? '단발' : this.model.burstCount + '연사'} × ${this.model.pellets}발 · 공격 속도 ${this.model.fireRate.toFixed(2)}배`]]; }
  coins() { return 0; }
  finish() { if (this.state === 'done') return; this.setScoped(false); document.getElementById('miniOverlay')?.replaceChildren(); super.finish(); this.releaseLook(); }
  leave() { this.setScoped(false); this.firstPerson = false; this.releaseLook(); this.editor?.dispose(); this.editor = null; this.firing = false; document.getElementById('miniOverlay')?.replaceChildren(); this.clearCombat(); this.viewRig.visible = false; super.leave(); }
  dispose() {
    this.leave(); this.scopeModel?.dispose(); this.weapon?.dispose();
    document.removeEventListener('pointerlockchange', this.lockChanged);
    this.scene.traverse((object) => {
      object.geometry?.dispose();
      for (const material of Array.isArray(object.material) ? object.material : object.material ? [object.material] : []) { material.map?.dispose(); material.dispose(); }
    });
    this.robotGeometry.dispose(); this.eyeGeometry.dispose(); this.bulletGeometry.dispose();
    this.healthBars.dispose();
    Object.values(this.enemyMaterials).forEach((m) => m.dispose()); Object.values(this.bulletMaterials).forEach((m) => m.dispose()); this.eyeMaterial.dispose();
  }
}

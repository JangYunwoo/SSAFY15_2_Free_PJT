import * as THREE from 'three';
import { Vehicle, ArriveBehavior, Vector3 } from 'yuka';
import { CatchBallGame } from './catchball.js';
import { FieldingPhysics } from './fieldingPhysics.js';
import { createBaseball } from './baseball.js';
import { sfx } from '../sfx.js';
import { MiniGame } from './base.js';
import { buildGocheokInterior, FIELDING_HOME_Z } from './gocheokInterior.js';
import { signTexture } from '../textures.js';
import { Avatar } from '../character.js';
import { npcSkin } from './npc.js';
import { createBat, poseBat } from './battingPose.js';
import { posePitcher } from './pitchingPose.js';
import { chooseFieldingSituation, judgeFieldingThrow, runnerPosition, throwBeatsRunner, THROW_TARGETS } from './fieldingRules.js';
import { i18n } from '../../i18n.js';

const BASES = THROW_TARGETS;
const HOME = 3; // THROW_TARGETS 의 홈 자리 (1루 · 3루 · 2루 · 홈)
const BASE_NAME_KEY = ['miniFieldingBaseFirst', 'miniFieldingBaseThird', 'miniFieldingBaseSecond', 'miniFieldingBaseHome'];
const SITUATION_TITLE_KEY = {
  'hit-first': 'miniFieldingSitHitFirst', 'hit-second': 'miniFieldingSitHitSecond', 'batter-double': 'miniFieldingSitBatterDouble',
  'batter-triple': 'miniFieldingSitBatterTriple', 'fly-home': 'miniFieldingSitFlyHome', 'fly-third': 'miniFieldingSitFlyThird',
};
const baseName = (target) => i18n.t(BASE_NAME_KEY[target]);
const situationTitle = (situation) => (SITUATION_TITLE_KEY[situation.id] ? i18n.t(SITUATION_TITLE_KEY[situation.id]) : situation.title);

// Experimental replacement; the original catchball implementation remains available.
export class FieldingGame extends CatchBallGame {
  static meta = { ...CatchBallGame.meta, title: '고척돔 수비왕', hearts: 0, fov: 58, resultTitle: '수비 훈련 완료!',
    hint: 'WASD / 방향키 = 이동 · Space = 다이빙 · 포구 후 클릭 / Enter = 송구 · 중앙 PERFECT / 양옆 GOOD' };

  build() {
    super.build(); this.camCtl = null;
    // Replace the legacy stage as a whole, including its duplicate base set.
    const keep = new Set([this.partner.root, this.ball, this.shadow, this.glove, this.aim]);
    for (const child of [...this.scene.children]) {
      if (child.isLight || keep.has(child)) continue;
      this.scene.remove(child);
      child.traverse((mesh) => {
        mesh.geometry?.dispose();
        for (const material of mesh.material ? (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) : []) {
          material.map?.dispose(); material.dispose();
        }
      });
    }
    this.scene.fog = new THREE.Fog('#71818e', 45, 95);
    this.scene.background.set('#71818e');
    this.interior = buildGocheokInterior(this.scene, { outfieldView: true });
    const board = new THREE.Mesh(new THREE.PlaneGeometry(7.5, 1.6), new THREE.MeshBasicMaterial({
      map: signTexture('GOCHEOK SKY DOME', { w: 512, h: 128, size: 36, bg: '#243f59', fg: '#f3f6fa' }) }));
    board.position.copy(this.interior.scoreboard); board.rotation.y = Math.PI; this.scene.add(board);
    this.scene.remove(this.ball); this.ball.geometry.dispose(); this.ball.material.dispose();
    this.ball = createBaseball(0.15); this.ball.scale.setScalar(1.6); this.scene.add(this.ball);
    this.shadow.scale.setScalar(1.6);
    this.glove.visible = false; this.aim.visible = false;
    this.physics = new FieldingPhysics();
    this.receiver = new Vehicle(); this.receiver.maxSpeed = 7; this.receiver.maxForce = 30; this.receiver.mass = 0.2;
    this.arrive = new ArriveBehavior(new Vector3(), 0.2, 0.1); this.receiver.steering.add(this.arrive);
    this.baseRings = BASES.map(([x, z]) => {
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.75, 32), new THREE.MeshBasicMaterial({ color: '#ffe16a', side: THREE.DoubleSide }));
      ring.rotation.x = -Math.PI / 2; ring.position.set(x, 0.08, z); this.scene.add(ring); return ring;
    });
    this.landing = new THREE.Mesh(new THREE.RingGeometry(0.7, 0.8, 32), new THREE.MeshBasicMaterial({ color: '#7deeff', side: THREE.DoubleSide }));
    this.landing.rotation.x = -Math.PI / 2; this.landing.position.y = 0.06; this.scene.add(this.landing);
    this.camera.position.set(0, 15, -35); this.camera.lookAt(0, 0, -10);
    this.batter = new Avatar(npcSkin({ human: true, shirt: '#e8b34c', pants: '#f0ede6' }), { height: 1.8 });
    this.batter.root.position.set(-0.9, 0, FIELDING_HOME_Z); this.scene.add(this.batter.root);
    this.bat = createBat(); this.scene.add(this.bat);
    this.runner = new Avatar(npcSkin({ human: true, shirt: '#e8b34c', pants: '#f0ede6' }), { height: 1.65 });
    this.scene.add(this.runner.root); this.runner.root.visible = false;
    this.pitcher = new Avatar(npcSkin({ human: true, shirt: '#487fbc', pants: '#ffffff' }), { height: 1.75 });
    this.pitcher.root.position.set(0, 0, FIELDING_HOME_Z - 5); this.scene.add(this.pitcher.root);
    this.contactFlash = new THREE.PointLight('#fff4b0', 0, 5); this.contactFlash.position.set(0, 1, FIELDING_HOME_Z); this.scene.add(this.contactFlash);
  }
  onAvatar() { this.player.position.set(0, 0, -21); }
  reset() {
    this.caught = 0; this.goodThrows = 0; this.divingCatches = 0; this.maxCombo = 0; this.combo = 0;
    this.outs = 0; this.perfectThrows = 0; this.goods = 0; this.misses = 0; this.situation = null; this.playElapsed = 0; this.runnerElapsed = null; this.flyCaught = false;
    this.runner.root.visible = false; this.batter.root.visible = true; this.bat.visible = true; this.contactFlash.intensity = 0;
    this.batter.root.rotation.y = Math.PI / 2;
    poseBat(this.batter, this.bat, 1.2, 0.9);
    this.camera.position.set(0, 15, -35); this.camera.lookAt(0, 0, -10);
    this.diveT = 0; this.diveCd = 0; this.direction = new THREE.Vector3(0, 0, 1);
    this.player.position.set(0, 0, -21); this.player.rotation.set(0, 0, 0);
    const receiverZ = BASES[2][1] + 2;
    this.receiver.position.set(0, 0, receiverZ); this.receiver.velocity.set(0, 0, 0);
    this.arrive.target.set(0, 0, receiverZ); this.partner.root.position.set(0, 0, receiverZ);
    this.physics.reset(); this.ball.visible = false; this.shadow.visible = false; this.landing.visible = false;
    this.phase = 'ready'; this.phaseT = 0.9; this.yaw = 0; this.overlay();
    this.bar.classList.add('fielding-bar');
    this.bar.querySelector('span').textContent = 'MISS · GOOD · PERFECT · GOOD · MISS';
    this.baseRings.forEach((ring) => { ring.visible = false; });
  }
  pointer() {}
  pointerDown() { this.release(); }
  keyDown(code) {
    if (this.state !== 'play') return;
    if (code === 'Enter') this.release();
    if (code === 'Space' && this.phase === 'field' && this.diveCd <= 0) {
      this.diveT = 0.34; this.diveCd = 1.5; sfx.jump();
    }
  }
  nextBall() {
    this.situation = chooseFieldingSituation(); this.kind = this.situation.kind;
    this.playElapsed = 0; this.runnerElapsed = null; this.flyCaught = false; this.targetBase = this.situation.target;
    this.runner.root.visible = !this.situation.batterRunner;
    const runner = runnerPosition(this.situation, 0); this.runner.root.position.set(runner.x, 0, runner.z);
    this.batter.root.visible = true; this.bat.visible = true;
    this.batter.root.position.set(-0.9, 0, FIELDING_HOME_Z);
    this.phase = 'pitch'; this.phaseT = 0; this.ball.visible = true; this.landing.visible = false;
    this.baseRings.forEach((ring, i) => { ring.visible = i === this.targetBase; });
    const [x, z] = BASES[this.targetBase]; this.arrive.target.set(x, 0, z);
    this.float(new THREE.Vector3(0, 3.3, FIELDING_HOME_Z), situationTitle(this.situation), 'gold');
  }
  hitBall() {
    const target = { x: (Math.random() * 2 - 1) * 5, z: -23 + Math.random() * 3 };
    this.physics.launch(target, this.kind); this.ball.visible = true;
    this.landing.position.set(target.x, 0.06, target.z); this.landing.visible = true;
    this.phase = 'field'; this.phaseT = 4.2;
    this.contactFlash.intensity = 8; this.cameraReturn = 0; sfx.catch(1);
    this.runnerElapsed = this.kind === 'pop' ? null : 0;
    this.batter.root.visible = !this.situation.batterRunner; this.bat.visible = false;
    this.runner.root.visible = true;
    this.float(new THREE.Vector3(0, 3, -17), i18n.t(this.kind === 'pop' ? 'miniFieldingFlyBall' : 'miniFieldingGrounder'), '');
  }
  release() {
    if (this.state !== 'play' || this.phase !== 'aim') return;
    this.throwGrade = judgeFieldingThrow(this.needle); this.throwGood = this.throwGrade !== 'MISS';
    this.throwPerfect = this.throwGrade === 'PERFECT'; this.throwFrom = this.ball.position.clone();
    if (this.throwPerfect) this.perfectThrows++; else if (this.throwGood) this.goods++; else this.misses++;
    const [x, z] = BASES[this.targetBase];
    this.throwTo = new THREE.Vector3(x + (this.throwGood ? 0 : 2.5), 1, z);
    this.throwDuration = this.throwFrom.distanceTo(this.throwTo) / (this.throwPerfect ? 30 : this.throwGood ? 18 : 12);
    this.float(this.player.position.clone().add(new THREE.Vector3(0, 2, 0)), this.throwGrade, this.throwGood ? 'gold' : 'bad');
    this.phase = 'throw'; this.phaseT = 0; this.bar.classList.add('hidden'); sfx.jump();
  }
  idle(dt, t) {
    this.avatar.animate(dt, t, { yaw: this.yaw ?? 0, wave: this.state === 'done' });
    this.partner.animate(dt, t, { yaw: Math.PI });
  }
  step(dt, t, keys) {
    this.contactFlash.intensity = Math.max(0, this.contactFlash.intensity - dt * 25);
    this.pitcher.animate(dt, t, { yaw: 0 });
    posePitcher(this.pitcher, this.phase === 'pitch' ? this.phaseT - 0.3 : 1);
    this.pitcher.root.position.z += FIELDING_HOME_Z + 6;
    this.batter.animate(dt, t, { yaw: Math.PI / 2 });
    const swing = this.phase === 'pitch' ? THREE.MathUtils.smoothstep(this.phaseT, 0.65, 1.05) : this.phase === 'ready' ? 0 : 1;
    this.batter.root.rotation.y = Math.PI / 2 + swing * 1.3;
    poseBat(this.batter, this.bat, 1.2 - swing * 2.4, 0.9 * (1 - swing));
    if (['field', 'aim', 'throw'].includes(this.phase)) {
      this.playElapsed += dt;
      if (this.runnerElapsed !== null) this.runnerElapsed += dt;
      const runner = runnerPosition(this.situation, this.runnerElapsed ?? 0), old = this.runner.root.position.clone();
      this.runner.root.position.set(runner.x, 0, runner.z);
      this.runner.animate(dt, t, { moving: this.runnerElapsed !== null && !runner.arrived, run: true, yaw: Math.atan2(runner.x - old.x, runner.z - old.z) });
      // A hit also sends the batter to first; the highlighted runner is the one we must stop.
      if (!this.situation.batterRunner && (this.kind !== 'pop' || this.physics.hasBounced)) {
        const batterRun = runnerPosition({ route: [[0, FIELDING_HOME_Z], BASES[0]], speed: 1.8 }, this.playElapsed);
        this.batter.root.position.set(batterRun.x, 0, batterRun.z);
        this.batter.animate(dt, t, { moving: !batterRun.arrived, run: true, yaw: Math.atan2(BASES[0][0], BASES[0][1] - FIELDING_HOME_Z) });
      }
      this.cameraReturn = Math.min(1, (this.cameraReturn ?? 0) + dt * 2);
      this.camera.position.lerp(new THREE.Vector3(0, 15, -35), Math.min(1, dt * 8));
      this.camera.lookAt(0, 0.8, THREE.MathUtils.lerp(FIELDING_HOME_Z, -10, this.cameraReturn));
    }
    this.diveCd = Math.max(0, this.diveCd - dt); this.diveT = Math.max(0, this.diveT - dt);
    const move = new THREE.Vector3(Number(keys.has('KeyA') || keys.has('ArrowLeft')) - Number(keys.has('KeyD') || keys.has('ArrowRight')), 0,
      Number(keys.has('KeyW') || keys.has('ArrowUp')) - Number(keys.has('KeyS') || keys.has('ArrowDown')));
    if (move.lengthSq()) { move.normalize(); this.direction.copy(move); }
    const diving = this.diveT > 0;
    if (this.phase === 'field' || this.phase === 'ready') {
      this.player.position.addScaledVector(diving ? this.direction : move, dt * (diving ? 12 : 5.5));
      this.player.position.x = THREE.MathUtils.clamp(this.player.position.x, -8, 8);
      this.player.position.z = THREE.MathUtils.clamp(this.player.position.z, -26, -13);
    }
    if (move.lengthSq()) this.yaw = Math.atan2(move.x, move.z);
    this.avatar.animate(dt, t, { moving: move.lengthSq() > 0, run: true, yaw: this.yaw });
    this.player.rotation.x = diving ? -0.8 : 0;
    this.receiver.update(dt); this.partner.root.position.set(this.receiver.position.x, 0, this.receiver.position.z);
    this.partner.animate(dt, t, { moving: this.receiver.velocity.length() > 0.2, yaw: Math.PI });
    this.baseRings.forEach((ring) => ring.scale.setScalar(1 + Math.sin(t * 7) * 0.12));
    if (this.phase === 'ready') { this.phaseT -= dt; if (this.phaseT <= 0) this.nextBall(); }
    else if (this.phase === 'pitch') {
      this.phaseT += dt;
      this.camera.position.set(0, 6, -7); this.camera.lookAt(0, 1, FIELDING_HOME_Z);
      const pitch = THREE.MathUtils.clamp((this.phaseT - 0.3) / 0.7, 0, 1);
      this.ball.position.set(0, 1.2, FIELDING_HOME_Z - 5 + pitch * 5);
      if (this.phaseT >= 1) this.hitBall();
    }
    else if (this.phase === 'field') {
      const body = this.physics.step(dt); this.ball.position.copy(body.position); this.ball.quaternion.copy(body.quaternion);
      if (this.kind === 'pop' && this.physics.hasBounced && this.runnerElapsed === null) {
        this.runnerElapsed = 0;
        this.float(this.player.position.clone().add(new THREE.Vector3(0, 2, 0)), i18n.t('miniFieldingBounce', { base: baseName(this.targetBase) }), '');
      }
      this.phaseT -= dt;
      const distance = Math.hypot(this.player.position.x - body.position.x, this.player.position.z - body.position.z);
      if (distance < (diving ? 1.65 : 0.95) && body.position.y < (diving ? 0.9 : 2.1)) {
        this.caught++;
        if (diving) this.divingCatches++;
        this.score += 10 + Math.min(this.combo, 10) * 2 + (diving ? 10 : 0);
        if (this.kind === 'pop' && !this.physics.hasBounced) {
          this.flyCaught = true; this.outs++; this.score += 20; this.runnerElapsed = 0; this.batter.root.visible = false;
          this.float(this.player.position.clone().add(new THREE.Vector3(0, 2, 0)), i18n.t('miniFieldingFlyOut', { base: baseName(this.targetBase) }), 'gold');
        } else {
          this.float(this.player.position.clone().add(new THREE.Vector3(0, 2, 0)), i18n.t(diving ? 'miniFieldingDiveCatch' : 'miniFieldingCatch', { base: baseName(this.targetBase) }), 'gold');
        }
        this.phase = 'aim'; this.aimT = 0; this.needle = 0; this.aimRemaining = 3;
        this.bar.classList.remove('hidden'); this.landing.visible = false; sfx.catch(this.combo);
      } else if (this.phaseT <= 0 || Math.abs(body.position.x) > 11 || body.position.z < -29) {
        this.combo = 0; this.float(this.player.position.clone(), i18n.t('miniFieldingMissed'), 'bad'); this.ready();
      }
    } else if (this.phase === 'aim') {
      this.ball.position.copy(this.player.position).add(new THREE.Vector3(0.3, 1.1, 0));
      this.aimT += dt * 1.2; this.needle = 1 - Math.abs(this.aimT % 2 - 1);
      this.bar.querySelector('.needle').style.left = `${this.needle * 100}%`;
      this.aimRemaining -= dt; if (this.aimRemaining <= 0) { this.needle = -1; this.release(); }
    } else if (this.phase === 'throw') {
      this.phaseT += dt; const progress = Math.min(1, this.phaseT / this.throwDuration);
      this.ball.position.copy(this.throwFrom).lerp(this.throwTo, progress); this.ball.position.y += Math.sin(progress * Math.PI);
      if (progress === 1) {
        const out = throwBeatsRunner(this.situation, this.runnerElapsed ?? 0, this.throwGrade);
        if (this.throwGood) this.goodThrows++;
        if (out) { this.outs++; this.combo++; this.maxCombo = Math.max(this.maxCombo, this.combo); this.score += this.throwPerfect ? 30 : 20; sfx.catch(this.combo); }
        else this.combo = 0;
        const text = out ? i18n.t(this.flyCaught ? 'miniFieldingDoubleOut' : 'miniFieldingTagOut', { pts: this.throwPerfect ? 30 : 20 })
          : this.throwGood ? (this.targetBase === HOME ? i18n.t('miniFieldingSafeHome') : i18n.t('miniFieldingSafeBase', { base: baseName(this.targetBase) })) : i18n.t('miniFieldingThrowMiss');
        this.float(this.throwTo, text, out ? 'gold' : 'bad');
        this.ready();
      }
    }
    this.shadow.visible = this.ball.visible; this.shadow.position.set(this.ball.position.x, 0.04, this.ball.position.z);
  }
  ready() { this.phase = 'ready'; this.phaseT = 1.4; this.ball.visible = false; this.shadow.visible = false; this.runner.root.visible = false; this.landing.visible = false; this.bar.classList.add('hidden'); this.baseRings.forEach((ring) => { ring.visible = false; }); }
  update(dt, t, keys) {
    // Skip the legacy glove input wrapper, retaining MiniGame's timer and HUD.
    return MiniGame.prototype.update.call(this, dt, t, keys);
  }
  start() { return MiniGame.prototype.start.call(this); }
  extraText() {
    const state = this.phase === 'aim' ? i18n.t('miniFieldingThrowTimer', { sec: Math.ceil(this.aimRemaining) }) : this.diveCd > 0 ? i18n.t('miniFieldingDiveCd', { sec: this.diveCd.toFixed(1) }) : i18n.t('miniFieldingDiveKey');
    return `${this.situation ? situationTitle(this.situation) : i18n.t('miniFieldingReady')} · ${state} · ${i18n.t('miniFieldingComboSuffix', { combo: this.combo ?? 0 })}`;
  }
  resultRows() { return [[i18n.t('miniFieldingRowOuts'), i18n.t('miniFieldingCountItems', { count: this.outs })], [i18n.t('miniFieldingRowCatches'), i18n.t('miniFieldingCountItems', { count: this.caught })], ['PERFECT / GOOD / MISS', `${this.perfectThrows} / ${this.goods} / ${this.misses}`], [i18n.t('miniFieldingRowDives'), i18n.t('miniFieldingCountTimes', { count: this.divingCatches })], [i18n.t('miniFieldingRowMaxCombo'), `${this.maxCombo}`]]; }
}

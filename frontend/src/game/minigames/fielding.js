import * as THREE from 'three';
import { Vehicle, ArriveBehavior, Vector3 } from 'yuka';
import { CatchBallGame } from './catchball.js';
import { FieldingPhysics } from './fieldingPhysics.js';
import { createBaseball } from './baseball.js';
import { sfx } from '../sfx.js';
import { MiniGame } from './base.js';
import { buildGocheokInterior, FIELDING_BASES } from './gocheokInterior.js';
import { signTexture } from '../textures.js';

const BASES = FIELDING_BASES;

// Experimental replacement; the original catchball implementation remains available.
export class FieldingGame extends CatchBallGame {
  static meta = { ...CatchBallGame.meta, title: '고척돔 수비왕', hearts: 0, fov: 58, resultTitle: '수비 훈련 완료!',
    hint: 'WASD / 방향키 = 이동 · Space = 다이빙 · 포구 후 클릭 / Enter = 송구 (초록 구간을 노려요)' };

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
  }
  onAvatar() { this.player.position.set(0, 0, -21); }
  reset() {
    this.caught = 0; this.goodThrows = 0; this.divingCatches = 0; this.maxCombo = 0; this.combo = 0;
    this.diveT = 0; this.diveCd = 0; this.direction = new THREE.Vector3(0, 0, 1);
    this.player.position.set(0, 0, -21); this.player.rotation.set(0, 0, 0);
    const receiverZ = BASES[2][1] + 2;
    this.receiver.position.set(0, 0, receiverZ); this.receiver.velocity.set(0, 0, 0);
    this.arrive.target.set(0, 0, receiverZ); this.partner.root.position.set(0, 0, receiverZ);
    this.physics.reset(); this.ball.visible = false; this.shadow.visible = false; this.landing.visible = false;
    this.phase = 'ready'; this.phaseT = 0.9; this.yaw = 0; this.overlay();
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
    this.kind = Math.random() < 0.45 ? 'pop' : 'ground';
    const target = { x: (Math.random() * 2 - 1) * 5, z: -23 + Math.random() * 3 };
    this.targetBase = Math.floor(Math.random() * BASES.length);
    const [x, z] = BASES[this.targetBase]; this.arrive.target.set(x, 0, z);
    this.baseRings.forEach((ring, i) => { ring.visible = i === this.targetBase; });
    this.physics.launch(target, this.kind); this.ball.visible = true;
    this.landing.position.set(target.x, 0.06, target.z); this.landing.visible = true;
    this.phase = 'field'; this.phaseT = 4.2;
    this.float(new THREE.Vector3(0, 3, -17), this.kind === 'pop' ? '뜬공! 낙하 지점으로!' : '땅볼! 앞으로 달려요!', '');
  }
  release() {
    if (this.state !== 'play' || this.phase !== 'aim') return;
    const error = Math.abs(this.needle - 0.55); this.throwGood = error < 0.12;
    this.throwPerfect = error < 0.04; this.throwFrom = this.ball.position.clone();
    const [x, z] = BASES[this.targetBase];
    this.throwTo = new THREE.Vector3(x + (this.throwGood ? 0 : 2.5), 1, z);
    this.phase = 'throw'; this.phaseT = 0; this.bar.classList.add('hidden'); sfx.jump();
  }
  idle(dt, t) {
    this.avatar.animate(dt, t, { yaw: this.yaw ?? 0, wave: this.state === 'done' });
    this.partner.animate(dt, t, { yaw: Math.PI });
  }
  step(dt, t, keys) {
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
    else if (this.phase === 'field') {
      const body = this.physics.step(dt); this.ball.position.copy(body.position); this.ball.quaternion.copy(body.quaternion);
      this.phaseT -= dt;
      const distance = Math.hypot(this.player.position.x - body.position.x, this.player.position.z - body.position.z);
      if (distance < (diving ? 1.65 : 0.95) && body.position.y < (diving ? 0.9 : 2.1)) {
        this.caught++; this.combo++; this.maxCombo = Math.max(this.maxCombo, this.combo);
        if (diving) this.divingCatches++;
        this.score += 10 + Math.min(this.combo, 10) * 2 + (diving ? 10 : 0);
        this.float(this.player.position.clone().add(new THREE.Vector3(0, 2, 0)), diving ? '다이빙 캐치! +10 보너스' : '잡았다! 빛나는 베이스로 송구!', 'gold');
        this.phase = 'aim'; this.aimT = 0; this.needle = 0; this.aimRemaining = 3;
        this.bar.classList.remove('hidden'); this.landing.visible = false; sfx.catch(this.combo);
      } else if (this.phaseT <= 0 || Math.abs(body.position.x) > 11 || body.position.z < -29) {
        this.combo = 0; this.float(this.player.position.clone(), '놓쳤다! 다음 공에 도전!', 'bad'); this.ready();
      }
    } else if (this.phase === 'aim') {
      this.ball.position.copy(this.player.position).add(new THREE.Vector3(0.3, 1.1, 0));
      this.aimT += dt * 1.2; this.needle = 1 - Math.abs(this.aimT % 2 - 1);
      this.bar.querySelector('.needle').style.left = `${this.needle * 100}%`;
      this.aimRemaining -= dt; if (this.aimRemaining <= 0) this.release();
    } else if (this.phase === 'throw') {
      this.phaseT += dt; const progress = Math.min(1, this.phaseT / 0.6);
      this.ball.position.copy(this.throwFrom).lerp(this.throwTo, progress); this.ball.position.y += Math.sin(progress * Math.PI);
      if (progress === 1) {
        if (this.throwGood) { this.goodThrows++; this.score += this.throwPerfect ? 20 : 10; sfx.catch(this.combo); }
        else this.combo = 0;
        this.float(this.throwTo, this.throwPerfect ? '완벽한 송구! +20' : this.throwGood ? '아웃! +10' : '악송구! 콤보 종료', this.throwGood ? 'gold' : 'bad');
        this.ready();
      }
    }
    this.shadow.visible = this.ball.visible; this.shadow.position.set(this.ball.position.x, 0.04, this.ball.position.z);
  }
  ready() { this.phase = 'ready'; this.phaseT = 0.7; this.ball.visible = false; this.landing.visible = false; this.baseRings.forEach((ring) => { ring.visible = false; }); }
  update(dt, t, keys) {
    // Skip the legacy glove input wrapper, retaining MiniGame's timer and HUD.
    return MiniGame.prototype.update.call(this, dt, t, keys);
  }
  start() { return MiniGame.prototype.start.call(this); }
  extraText() { return `${this.phase === 'aim' ? `송구! ${Math.ceil(this.aimRemaining)}초` : this.diveCd > 0 ? `다이빙 ${this.diveCd.toFixed(1)}초` : 'Space 다이빙 준비'} · ${this.combo ?? 0}콤보`; }
  resultRows() { return [['포구', `${this.caught}개`], ['정확한 송구', `${this.goodThrows}번`], ['다이빙 캐치', `${this.divingCatches}번`], ['최대 콤보', `${this.maxCombo}`]]; }
}

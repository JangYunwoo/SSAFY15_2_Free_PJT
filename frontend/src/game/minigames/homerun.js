import * as THREE from 'three';
import { rbox, toonMat } from '../toon.js';
import { box } from '../world.js';
import { Avatar } from '../character.js';
import { signTexture } from '../textures.js';
import { sfx } from '../sfx.js';
import { MiniGame } from './base.js';
import { CamControl } from './camctl.js';
import { npcSkin } from './npc.js';
import { Merger } from '../city.js';
import { createBaseball } from './baseball.js';
import { buildHomerunStadium } from './homerunStadium.js';
import { HomerunPhysics } from './homerunPhysics.js';
import { createBat, poseBat } from './battingPose.js';
import { posePitcher } from './pitchingPose.js';
import { i18n } from '../../i18n.js';

const $ = (id) => document.getElementById(id);
const PITCHES = 10;
const MOUND = new THREE.Vector3(0, 1.45, -11);   // 공이 손을 떠나는 곳
const PLATE = new THREE.Vector3(0, 0.9, 0.35);   // 공이 홈 플레이트를 지나는 곳
const BASE_LOOK = new THREE.Vector3(0, 0.9, -6); // 평소 카메라가 보는 곳
// 배트 방향(y회전): 0이면 홈 플레이트 쪽(+x)을 가로지름. 일정한 속도로 돌아서 CONTACT 때 딱 0이 되게 맞춤
const BAT_READY = -1.6, SWING_T = 0.32, BAT_FINISH = BAT_READY - (BAT_READY * SWING_T) / 0.12;
const CONTACT = 0.12;                            // 스윙 시작 → 배트가 공 자리에 오기까지 (초)
const WIN_HR = 0.055, WIN_HIT = 0.11, WIN_FOUL = 0.2; // 타이밍 판정 (초)
const SWING_V = 1.6;                             // 손 모드: 이보다 빨리 옆으로 움직이면 스윙 (화면 너비/초)
const TYPES = [
  { k: 'fast', nameKey: 'miniHomerunPitchFast', t: 0.82, curve: 0 },
  { k: 'curve', nameKey: 'miniHomerunPitchCurve', t: 0.98, curve: 0.55 },
  { k: 'slow', nameKey: 'miniHomerunPitchSlow', t: 1.3, curve: 0 },
];

// 잠실야구장 홈런 더비: 공이 홈에 오는 순간 맞춰 휘두르기, 10구
export class HomerunGame extends MiniGame {
  static meta = {
    id: 'homerun', title: '잠실야구장 홈런 더비', duration: 0, hearts: 0, resultTitle: '경기 끝!', fov: 44, sky: '#8fd0f5',
    hint: 'Space · 클릭 = 배트 휘두르기 — 공이 홈 플레이트에 오는 순간 딱! 맞추면 홈런',
  };

  build() {
    this.camCtl = new CamControl(this, { hint: i18n.t('miniHomerunCamHint') });
    const s = this.scene;
    this.lights({ pos: [-5, 16, 8], size: 16 });
    // 잔디 + 내야 흙 + 마운드 + 홈 플레이트
    this.tileGround(66, 72, () => 'grass', 33).position.z = -8;
    const stadium = new Merger({ round: false }); buildHomerunStadium(stadium);
    stadium.box(11.8, 0.03, 11.8, '#c48d64', 0, 0.075, -8, Math.PI / 4);
    stadium.box(8.3, 0.025, 8.3, '#6c9f52', 0, 0.09, -8, Math.PI / 4);
    stadium.cyl(0.9, 1, 0.2, '#cfa77e', 0, 0.1, -11, 32);
    stadium.box(0.45, 0.025, 0.12, '#fffaf0', 0, 0.212, -11);
    stadium.cyl(1.25, 1.25, 0.04, '#c48d64', 0, 0.07, 0.35, 48);
    for (const [x, z] of [[8.34, -8], [0, -16.34], [-8.34, -8]]) stadium.box(0.4, 0.07, 0.4, '#fffaf0', x, 0.13, z, Math.PI / 4);
    const line = (x0, z0, x1, z1, width = 0.05) => {
      const dx = x1 - x0, dz = z1 - z0;
      stadium.box(Math.hypot(dx, dz), 0.012, width, '#fffaf0', (x0 + x1) / 2, 0.12, (z0 + z1) / 2, -Math.atan2(dz, dx));
    };
    for (const side of [-1, 1]) {
      line(0, 0.35, side * 17.2, -16.85);
      line(side * 8.34, -8, 0, -16.34, 0.1);
      for (const x of [side * 0.8, side * 1.7]) line(x, -0.5, x, 1.2);
      line(side * 0.8, -0.5, side * 1.7, -0.5); line(side * 0.8, 1.2, side * 1.7, 1.2);
    }
    s.add(stadium.build());
    const plate = new THREE.Shape();
    plate.moveTo(-0.22, 0.2); plate.lineTo(0.22, 0.2); plate.lineTo(0.22, 0);
    plate.lineTo(0, -0.22); plate.lineTo(-0.22, 0); plate.closePath();
    const home = new THREE.Mesh(new THREE.ShapeGeometry(plate).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#fffaf0' }));
    home.position.set(0, 0.125, 0.35); s.add(home);
    const sb = new THREE.Mesh(rbox(12, 3.2, 0.3), new THREE.MeshBasicMaterial({ map: signTexture('잠실 홈런 더비', { w: 384, h: 96, size: 36, bg: '#16342c', fg: '#ffe4a0' }) }));
    sb.position.set(0, 9, -41); s.add(sb);
    box(12.5, 3.7, 0.25, '#384d51', 0, 9, -41.2, s);
    for (const x of [-4.6, 4.6]) box(0.3, 8.5, 0.3, '#7b8c93', x, 4.25, -41.3, s);
    // 투수 (빨간 유니폼)
    this.pitcher = new Avatar(npcSkin({ shirt: '#e8413a', pants: '#f4f1ea', hair: '#1e1a18' }), { height: 1.6 });
    this.pitcher.root.position.set(0, 0.2, -11); this.pitcher.root.rotation.y = 0; s.add(this.pitcher.root);
    this.pitcherGlove = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 12), toonMat({ color: '#956038' }));
    this.pitcherGlove.scale.set(1, 1.15, 0.6); this.pitcherGlove.position.z = 0.035;
    this.pitcher.joints.handL.add(this.pitcherGlove);
    this.heldBall = createBaseball(0.15); this.pitcher.joints.handR.add(this.heldBall);
    // 공 + 그림자
    this.ball = createBaseball(0.15);
    this.hitPhysics = new HomerunPhysics();
    s.add(this.ball);
    this.shadow = new THREE.Mesh(new THREE.CircleGeometry(0.12, 10), new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.3 }));
    this.shadow.rotation.x = -Math.PI / 2; s.add(this.shadow);
    // 배트 (타자 손 위치에서 y축으로 돌며 휘두름)
    this.bat = createBat(); s.add(this.bat);
    this.camera.position.set(0.7, 3.1, 7.2);
    this.look = BASE_LOOK.clone(); this.camera.lookAt(this.look);
  }

  // 나 = 오른손 타자 (포수 쪽에서 보면 홈 플레이트 왼쪽, 투수 쪽을 봄)
  onAvatar() { this.player.position.set(-0.95, 0, 0.35); this.player.rotation.y = Math.PI / 2; }

  reset() {
    this.n = 0; this.hr = 0; this.hits = 0; this.fouls = 0; this.misses = 0; this.longest = 0; this.hrStreak = 0; this.maxStreak = 0;
    this.swingT = -1; this.lastX = null; this.vx = 0; this.cool = 0;
    const o = $('miniOverlay');
    const el = document.createElement('div'); el.className = 'hr-info'; o.appendChild(el); this.infoEl = el;
    this.look.copy(BASE_LOOK); this.camera.lookAt(this.look);
    this.nextPitch();
  }

  nextPitch() {
    this.n++;
    const prog = (this.n - 1) / (PITCHES - 1);
    const base = this.n <= 2 ? TYPES[2] : this.n <= 4 ? TYPES[0] : TYPES[(Math.random() * 3) | 0];
    this.type = { ...base, t: base.t * (1 - prog * 0.18) }; // 뒤로 갈수록 빨라짐
    this.curveDir = Math.random() < 0.5 ? -1 : 1;
    this.phase = 'wait'; this.waitT = 1.3; this.ballT = 0; this.judged = false; this.fly = null;
    this.pitcherT = -1.3; this.releaseOrigin = MOUND.clone();
    this.animatePitcher(this.pitcherT);
    this.hitPhysics.reset();
    this.ball.position.copy(MOUND); this.ball.visible = false;
    this.infoEl.innerHTML = i18n.t('miniHomerunPitchInfo', { n: this.n, total: PITCHES, type: i18n.t(this.type.nameKey) });
  }

  // 공 위치 (던진 뒤 t초)
  pitchPos(t) {
    const k = t / this.type.t;
    const p = (this.releaseOrigin || MOUND).clone().lerp(PLATE, k);
    p.y += Math.sin(Math.min(1, k) * Math.PI) * 0.35;                       // 살짝 포물선
    p.x += this.type.curve * this.curveDir * Math.sin(Math.min(1, k) * Math.PI) * (1 - k * 0.6); // 커브는 옆으로 휘었다가 들어옴
    return p;
  }

  swing() {
    if (this.state !== 'play' || this.swingT >= 0) return;
    this.swingT = 0;
    sfx.jump();
    if (this.phase !== 'pitch' || this.judged) return; // 공이 안 올 때 휘두르면 그냥 연습 스윙
    this.judged = true;
    const eff = this.ballT + CONTACT - this.type.t; // 배트가 오는 순간 - 공이 오는 순간 (+면 늦음)
    const a = Math.abs(eff);
    if (a < WIN_HR) this.hit('hr', eff);
    else if (a < WIN_HIT) this.hit('hit', eff);
    else if (a < WIN_FOUL) this.hit('foul', eff);
    else this.pendingMiss = true; // 헛스윙: 공은 그대로 포수에게
  }
  keyDown(code) { if (code === 'Space' || code === 'Enter') this.swing(); }
  pointerDown() { this.swing(); }

  // 타이밍으로 타격 종류를 정하고, 접촉 뒤 궤적은 cannon-es가 계산한다.
  hit(kind, eff) {
    this.hitKind = kind; this.hitEff = eff;
  }
  launch() {
    const kind = this.hitKind, eff = this.hitEff, from = this.ball.position.clone();
    const dur = kind === 'hr' ? 3 : 1.8;
    let text, cls = 'gold', pts = 0;
    if (kind === 'hr') {
      this.hr++; this.hrStreak++; this.maxStreak = Math.max(this.maxStreak, this.hrStreak);
      pts = 30 + (this.hrStreak - 1) * 10;
      text = this.hrStreak > 1 ? i18n.t('miniHomerunHrStreak', { streak: this.hrStreak, pts }) : i18n.t('miniHomerunHr', { pts });
      sfx.gold(); setTimeout(() => sfx.end(), 300);
    } else if (kind === 'hit') {
      this.hits++; this.hrStreak = 0; pts = 10; text = i18n.t('miniHomerunHit', { pts });
      sfx.catch(6);
    } else {
      this.fouls++; this.hrStreak = 0; pts = 2; text = i18n.t('miniHomerunFoul', { pts }); cls = '';
      sfx.catch(1);
    }
    this.score += pts;
    if (kind !== 'foul') { this.combo++; this.maxCombo = Math.max(this.maxCombo, this.combo); } else this.combo = 0;
    this.hitPhysics.launch(from, kind, eff);
    this.fly = { dur, t: 0, measured: false };
    this.float(new THREE.Vector3(0, 2.6, -1.5), text, cls);
    if (kind === 'hr') for (let i = 0; i < 5; i++) setTimeout(() => this.float(new THREE.Vector3((Math.random() - 0.5) * 6, 3 + Math.random() * 2, -6), ['🎆', '✨', '🎉'][i % 3], 'gold'), 150 + i * 160);
    this.phase = 'result'; this.resultT = dur + 0.6;
  }

  idle(dt, t) {
    this.pitcher.animate(dt, t, { wave: this.state === 'done' });
    if (this.state !== 'done') this.animatePitcher(-1.3);
    else this.heldBall.visible = false;
    this.avatar.animate(dt, t, { yaw: Math.PI / 2, armsUp: this.state === 'done' && this.hr >= 5 });
    this.pose(dt);
  }

  animatePitcher(seconds) {
    const hand = posePitcher(this.pitcher, seconds);
    this.heldBall.visible = this.phase === 'wait' && seconds < 0;
    return hand;
  }

  // 배트 + 팔 자세 (휘두르는 중이면 돌아감)
  pose(dt) {
    let a;
    if (this.swingT >= 0) {
      this.swingT += dt;
      // 오른손 타자 스윙: 어깨 뒤(포수 쪽) → CONTACT 순간 홈 플레이트 위를 가로질러(a=0) → 투수 쪽으로 팔로스루
      const k = Math.min(1, this.swingT / SWING_T);
      a = THREE.MathUtils.lerp(BAT_READY, BAT_FINISH, k);
      if (this.swingT > 0.6) this.swingT = -1;
    } else a = BAT_READY + Math.sin(performance.now() / 300) * 0.05; // 준비 자세에서 살짝 까딱
    const progress = this.swingT >= 0 ? THREE.MathUtils.clamp(this.swingT / CONTACT, 0, 1) : 0;
    const tilt = THREE.MathUtils.lerp(0.9, 0.06, progress);
    poseBat(this.avatar, this.bat, a, tilt);
  }

  step(dt, t) {
    this.pitcher.animate(dt, t);
    this.avatar.animate(dt, t, { yaw: Math.PI / 2 });
    // 손 모드: 두 손(가운데)이 옆으로 빨리 움직이면 스윙
    const hc = this.camCtl.on && this.camCtl.hands.center();
    this.cool = Math.max(0, this.cool - dt);
    if (hc) {
      if (this.lastX !== null) this.vx += ((hc.x - this.lastX) / Math.max(dt, 0.016) - this.vx) * Math.min(1, dt * 25);
      this.lastX = hc.x;
      if (Math.abs(this.vx) > SWING_V && this.cool <= 0) { this.cool = 0.7; this.swing(); }
    } else { this.lastX = null; this.vx = 0; }

    if (this.phase === 'wait') {
      this.waitT -= dt;
      this.pitcherT = -Math.max(0, this.waitT);
      const release = this.animatePitcher(this.pitcherT);
      if (this.waitT <= 0) {
        this.releaseOrigin = release.clone(); this.ball.position.copy(release);
        this.phase = 'pitch'; this.ballT = 0; this.ball.visible = true;
        this.pendingMiss = false; this.hitKind = null; sfx.miss();
      }
    } else if (this.phase === 'pitch') {
      this.ballT += dt;
      this.pitcherT = this.ballT; this.animatePitcher(this.pitcherT);
      this.ball.position.copy(this.pitchPos(this.ballT));
      this.ball.rotation.x += dt * 20;
      // 배트가 공 자리에 온 순간 맞음
      if (this.hitKind && this.swingT >= CONTACT) this.launch();
      else if (this.ballT > this.type.t + 0.35) { // 포수 미트로
        this.misses++; this.hrStreak = 0; this.combo = 0;
        sfx.miss();
        this.float(new THREE.Vector3(0, 2.4, -1), i18n.t(this.pendingMiss ? 'miniHomerunWhiff' : 'miniHomerunStrike'), 'bad');
        this.phase = 'result'; this.resultT = 0.9; this.ball.visible = false;
      }
    } else if (this.phase === 'result') {
      this.pitcherT += dt; this.animatePitcher(this.pitcherT);
      this.resultT -= dt;
      if (this.fly) {
        const f = this.fly; f.t += dt;
        const state = this.hitPhysics.step(dt);
        this.ball.position.copy(state.position); this.ball.quaternion.copy(state.quaternion);
        if (state.distance !== null && !f.measured) {
          f.measured = true;
          if (this.hitKind !== 'foul') {
            this.longest = Math.max(this.longest, state.distance);
            this.float(new THREE.Vector3(0, 2.3, -1.5), i18n.t('miniHomerunDistance', { m: state.distance }), 'gold');
          }
        }
      }
      if (this.resultT <= 0) { if (this.n >= PITCHES) { this.infoEl.innerHTML = ''; this.finish(); return; } this.nextPitch(); }
    }
    // 홈런이면 카메라가 날아가는 공을 올려다봄
    const want = this.fly && this.hitKind === 'hr' && this.ball.visible ? BASE_LOOK.clone().lerp(this.ball.position, 0.45) : BASE_LOOK;
    this.look.lerp(want, Math.min(1, dt * 4)); this.camera.lookAt(this.look);
    this.shadow.visible = this.ball.visible;
    this.shadow.position.set(this.ball.position.x, 0.135, this.ball.position.z);
    this.pose(dt);
  }

  extraText() { return i18n.t('miniHomerunExtra', { hr: this.hr || 0, hits: this.hits || 0 }); }
  resultTitle() { return i18n.t(this.hr >= 5 ? 'miniHomerunKing' : 'miniHomerunGameOver'); }
  resultRows() {
    return [
      [i18n.t('miniHomerunRowHrHits'), `${this.hr} / ${this.hits}`],
      [i18n.t('miniHomerunRowFouls'), `${this.fouls} / ${this.misses}`],
      [i18n.t('miniHomerunRowLongest'), this.longest ? i18n.t('miniHomerunMeters', { m: this.longest }) : '-'],
      [i18n.t('miniHomerunRowStreak'), i18n.t('miniHomerunTimes', { count: this.maxStreak })],
    ];
  }
}

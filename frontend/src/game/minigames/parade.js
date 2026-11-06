import * as THREE from 'three';
import { rbox, toonMat } from '../toon.js';
import { box, makeTree } from '../world.js';
import { Avatar } from '../character.js';
import { rng, signTexture } from '../textures.js';
import { sfx } from '../sfx.js';
import { miniHud, countdown } from '../ui.js';
import { MiniGame } from './base.js';
import { i18n } from '../../i18n.js';
import { cameraErrorText } from '../cameraGames.js';
import { npcSkin, HAIRS, TONES } from './npc.js';
import { PoseInput } from '../pose.js';
import { prefs } from '../prefs.js';

const $ = (id) => document.getElementById(id);
// 동작 4가지 (방향키/WASD) — 이름 · 방법은 nameKey · howKey 로 번역
const KEY_MOVES = [
  { id: 'jump', nameKey: 'miniParadeMoveJump', icon: '⬆️', keys: ['ArrowUp', 'KeyW'], note: 784, howKey: 'miniParadeHowJump' },
  { id: 'wave', nameKey: 'miniParadeMoveWave', icon: '🙋', keys: ['ArrowLeft', 'KeyA'], note: 587, howKey: 'miniParadeHowWave' },
  { id: 'clap', nameKey: 'miniParadeMoveClap', icon: '👏', keys: ['ArrowRight', 'KeyD'], note: 659, howKey: 'miniParadeHowClap' },
  { id: 'spin', nameKey: 'miniParadeMoveSpin', icon: '🌀', keys: ['ArrowDown', 'KeyS'], note: 523 },
];
// 카메라로 할 때는 빙글(뒤돌면 몸이 안 보임) 대신 만세
const CAM_MOVES = [...KEY_MOVES.slice(0, 3), { id: 'hooray', nameKey: 'miniParadeMoveHooray', icon: '🙌', keys: ['ArrowDown', 'KeyS'], note: 523, howKey: 'miniParadeHowHooray' }];
const moveName = (m) => i18n.t(m.nameKey);
const BPM = 100, CAM_BPM = 66; // 카메라는 몸을 움직여야 해서 더 천천히
let BEAT = 60 / BPM; // 판 시작할 때 모드에 맞춰 정함
const WINDOW = 0.24, PERFECT = 0.1; // 박자 판정 (초)
// 대장 시범이 끝나고 내 차례까지 쉬는 박자 (1104: 1박은 너무 짧아 보고 알아챌 틈이 없었음 → 3박 · 3·2·1 세기)
export const REST_BEATS = 3;
// 카메라: 인식이 조금 늦게 들어오므로 그만큼 당겨서 판정하고, 범위도 반 박자로 넉넉히 (박자만 맞으면 OK)
const CAM_LAG = 0.12, CAM_WINDOW = 0.45, CAM_PERFECT = 0.2;
const CAM_PREF = 'cam.paradeCam';
const loadPref = () => prefs.get(CAM_PREF) === true;
const savePref = (on) => prefs.set(CAM_PREF, on);
const cam = new PoseInput();
// 퍼레이드 참가자 망토 색 (여러 나라 국기 색에서 따온 줄무늬)
const CAPES = [['#0055a4', '#ffffff', '#ef4135'], ['#009c3b', '#ffdf00', '#002776'], ['#000000', '#dd0000', '#ffce00'], ['#ff9933', '#ffffff', '#138808'],
  ['#c60b1e', '#ffc400', '#c60b1e'], ['#ffffff', '#cd2e3a', '#0047a0'], ['#007a4d', '#ffb612', '#de3831'], ['#d52b1e', '#ffffff', '#d52b1e']];

// 사람 동작 애니메이션 (아바타 공통)
// 아이콘을 안 봐도 대장 몸짓만으로 구분되게, 동작마다 쓰는 몸 부분을 겹치지 않게 함
//  점프: 몸 전체가 높이 뜀, 팔은 아래·뒤로 / 손 흔들기: 한 팔만 옆으로 들어 크게 좌우로 흔듦, 몸은 제자리
//  박수: 두 팔을 앞으로 뻗어 손뼉 / 만세: 두 팔을 V자로 쭉 뻗고 멈춘 채 무릎만 콩콩
function perform(st, av, dt, t) {
  const r = av.root, J = av.joints;
  st.t += dt;
  const k = Math.min(1, st.t / (BEAT * 0.9));
  const m = st.move, on = m && k < 1;
  r.position.y = st.baseY + (m === 'jump' ? Math.sin(Math.PI * k) * 0.9 : 0) + (m === 'hooray' && on ? Math.abs(Math.sin(Math.PI * 2 * k)) * 0.12 : 0);
  if (m === 'spin') r.rotation.y = st.yaw + k * Math.PI * 2; else r.rotation.y += (st.yaw - r.rotation.y) * Math.min(1, dt * 10);
  av.animate(dt, t, {
    air: m === 'jump' && on,
    clap: m === 'clap' && on ? (Math.floor(st.t / (BEAT / 4)) % 2 === 0 ? 1 : 0) : undefined,
    moving: !on ? st.march : false,
  });
  const arms = (lx, lz, rx, rz) => { J.armL.rotation.set(lx, 0, lz); J.armR.rotation.set(rx, 0, rz); };
  if (on && m === 'jump') arms(0.55, -0.35, 0.55, 0.35);
  if (on && m === 'wave') { arms(0, -0.06, 0, 2.3 + Math.sin(st.t * 15) * 0.6); J.head.rotation.z = 0.15; }
  else J.head.rotation.z *= 0.8;
  if (on && m === 'hooray') { arms(0, -2.65, 0, 2.65); av.torso.rotation.x = -0.12; }
  if (k >= 1) st.move = null;
}
const doMove = (st, move) => { st.move = move; st.t = 0; };

// 이태원 지구촌 축제 퍼레이드: 앞사람이 보여 준 동작을 박자에 맞춰 똑같이 따라 하기
export class ParadeGame extends MiniGame {
  static meta = {
    id: 'parade', title: '지구촌 축제 퍼레이드', duration: 75, hearts: 3, resultTitle: '퍼레이드 끝!', fov: 46, sky: '#9fd8f5',
    hint: '↑/W 점프 · ←/A 손 흔들기 · →/D 박수 · ↓/S 빙글 — 대장이 보여 준 동작을 "내 차례"에 박자 맞춰 그대로!',
  };

  build() {
    const s = this.scene;
    this.lights({ pos: [-6, 14, 10], size: 16 });
    this.tileGround(34, 16, (x, y) => (y >= 5 && y <= 10 ? 'path' : 'grass'), 61).position.z = -1;
    // 길가 가게들 + 만국기 줄
    const r = rng(22), flagC = ['#e8413a', '#ffd23f', '#2f7fd8', '#5fc04a', '#ffffff', '#9b5de5', '#f28c28'];
    for (let i = 0; i < 9; i++) {
      const x = -16 + i * 4, h = 2.4 + r() * 1.5;
      box(3.6, h, 2.4, ['#f4a6c0', '#7fc8f0', '#ffd23f', '#a5e07f', '#ff9e7a', '#c39bf0'][i % 6], x, h / 2, -6.2, s);
      box(3.0, 1.0, 0.06, '#bfe6fa', x, 0.8, -4.98, s);
    }
    for (let i = 0; i < 40; i++) { const f = box(0.3, 0.34, 0.02, flagC[i % flagC.length], -16 + i * 0.82, 3.3 - Math.abs(Math.sin(i * 0.4)) * 0.3, -3.5, s); f.castShadow = false; }
    const banner = new THREE.Mesh(rbox(7, 0.8, 0.1), toonMat({ map: signTexture('이태원 지구촌 축제', { w: 160, h: 20, size: 13, bg: '#2f7fd8', fg: '#ffffff' }) }));
    banner.position.set(0, 4.1, -3.5); s.add(banner);
    for (const x of [-3.6, 3.6]) box(0.2, 4.4, 0.2, '#f4ead8', x, 2.2, -3.5, s);
    for (let i = 0; i < 10; i++) { const t = makeTree(r, 'round'); t.position.set(-17 + i * 3.8, 0, -8.6 - r()); t.scale.setScalar(1.3); s.add(t); } // 가게 뒤쪽 (화면을 가리지 않게)
    // 퍼레이드 줄: 대장(가운데 앞) + 양옆 춤꾼들
    const mkDancer = (i, x, z, lead = false) => {
      const sk = npcSkin({ shirt: lead ? '#ffd23f' : CAPES[i % CAPES.length][1], pants: '#3a3f4a', hair: HAIRS[(i * 3) % HAIRS.length], skin: TONES[(i * 5) % TONES.length] });
      const av = new Avatar(sk, { height: lead ? 1.8 : 1.55 });
      // 망토 (국기 색 세 줄)
      const cape = CAPES[i % CAPES.length];
      const top = av.chestY(1) + 0.08, len = top * 0.79, w = av.P.bodyW * av.s * 1.3;
      cape.forEach((c, j) => box(w, len / 3, 0.04, c, 0, top - len / 6 - j * len / 3, -av.frontZ() - 0.02, av.torso));
      if (lead) { box(0.06, 0.9, 0.06, '#8a5428', 0, 0.07, 0.12, av.joints.handR); box(0.5, 0.32, 0.03, '#e8413a', 0.25, 0.52, 0.12, av.joints.handR); }
      av.root.position.set(x, 0, z); s.add(av.root);
      return { av, st: { move: null, t: 0, baseY: 0, yaw: 0, march: true } };
    };
    this.leader = mkDancer(0, 0, -1.4, true);
    this.dancers = [[-3.2, -0.6], [3.2, -0.6], [-5.6, 0.4], [5.6, 0.4], [-1.9, 1.5], [4.4, 1.7]].map(([x, z], i) => mkDancer(i + 1, x, z));
    this.camera.position.set(0, 3.4, 8.2);
    this.camera.lookAt(0, 1.2, -0.5);
    this.useCam = loadPref();
    cam.onMove = (id) => { if (this.useCam) this.input(this.moves.findIndex((m) => m.id === id)); };
  }

  onAvatar() { this.player.position.set(1.4, 0, 1.9); this.me = { av: this.avatar, st: { move: null, t: 0, baseY: 0, yaw: 0, march: true } }; }

  reset() {
    this.round = 0; this.cleared = 0; this.perfects = 0; this.goods = 0; this.misses = 0;
    this.songT = 0; this.lastBeat = -1;
    this.player.position.set(1.4, 0, 1.9); // 대장을 가리지 않게 살짝 옆
    this.moves = this.useCam ? CAM_MOVES : KEY_MOVES;
    BEAT = 60 / (this.useCam ? CAM_BPM : BPM);
    this.overlay();
    this.newRound(1);
    if (this.useCam) this.openCam(); else cam.stop();
  }
  overlay() {
    const o = $('miniOverlay');
    const tr = document.createElement('div'); tr.className = 'parade-track'; o.appendChild(tr); this.trackEl = tr;
    const ph = document.createElement('div'); ph.className = 'parade-phase'; o.appendChild(ph); this.phaseEl = ph;
    const keys = document.createElement('div'); keys.className = 'parade-keys';
    keys.innerHTML = this.moves.map((m, i) => `<div><b>${['↑', '←', '→', '↓'][i]}</b>${m.icon} ${moveName(m)}${this.useCam && m.howKey ? ` <small>${i18n.t(m.howKey)}</small>` : ''}</div>`).join('');
    o.appendChild(keys);
    const btn = document.createElement('button'); btn.className = 'btn parade-cam-btn';
    btn.textContent = i18n.t(this.useCam ? 'miniParadeUseKeyboard' : 'miniParadeUseBody');
    btn.title = i18n.t(this.useCam ? 'miniParadeUseKeyboardTip' : 'miniParadeUseBodyTip');
    btn.onclick = () => { sfx.click(); btn.blur(); this.setCam(!this.useCam); };
    o.appendChild(btn);
    if (this.useCam) o.appendChild(cam.canvas);
    if (this.camError) {
      const e = document.createElement('div'); e.className = 'parade-cam-err'; e.textContent = this.camError; o.appendChild(e);
      this.camError = null; setTimeout(() => e.remove(), 4000);
    }
  }

  // 카메라 켜기/끄기: 동작 구성이 바뀌므로 처음부터 다시
  setCam(on) { this.useCam = on; savePref(on); this.start(); }
  openCam() {
    if (cam.running) return;
    this.camPending = true;
    cam.start().then(() => {
      this.camPending = false;
      if (this.left) cam.stop(); // 켜는 사이에 나감
    }).catch((e) => {
      this.camPending = false;
      this.camError = cameraErrorText(e);
      if (this.left) { this.useCam = false; savePref(false); } else this.setCam(false);
    });
  }
  start() { this.left = false; super.start(); }
  // 카메라가 준비될 때까지 카운트다운을 멈춰 둠
  update(dt, t, keys) {
    if (this.camPending && this.state === 'countdown') {
      countdown('📷');
      this.phaseEl.textContent = i18n.t('miniParadeCamPreparing');
      this.idle(dt, t); return;
    }
    super.update(dt, t, keys);
  }
  setupHud() {
    super.setupHud();
    if (this.useCam) miniHud({ hint: i18n.t('miniParadeCamHudHint') });
  }
  quit() { super.quit(); this.leave(); }
  leave() { this.left = true; cam.stop(); this.chosen = false; }
  // 시작할 때 고르는 창: 키보드 / 몸으로
  get camChoice() { return { label: i18n.t('miniBodyLabel'), start: i18n.t('miniBodyStart'), desc: i18n.t('miniBodyDesc'), how: i18n.t('miniBodyHowParade'), on: this.useCam, set: (on) => { this.useCam = on; savePref(on); } }; }

  // 한 판: [준비 1박] → [대장 시범 n박] → [쉼 REST_BEATS박 · 3·2·1] → [내 차례 n박]
  newRound(startBeat) {
    this.round++;
    const n = Math.min(7, 2 + Math.floor((this.round - 1) / 2));
    const seq = [];
    for (let i = 0; i < n; i++) { let m; do m = (Math.random() * 4) | 0; while (i > 0 && m === seq[i - 1] && Math.random() < 0.6); seq.push(m); }
    this.seq = seq; this.n = n;
    this.callStart = startBeat + 1; this.respStart = this.callStart + n + REST_BEATS; this.roundEnd = this.respStart + n;
    this.inputs = new Array(n).fill(null); // 박자별 판정 결과
    this.trackEl.innerHTML = seq.map((m, i) => `<span data-i="${i}" class="slot"><i>${this.moves[m].icon}</i></span>`).join('');
    this.slots = [...this.trackEl.querySelectorAll('.slot')];
  }

  keyDown(code) { if (this.moves) this.input(this.moves.findIndex((x) => x.keys.includes(code))); } // 조작 고르는 중엔 아직 moves 없음

  // 키보드·카메라 공통 입력 (m: this.moves의 번호)
  input(m) {
    if (m < 0 || this.state !== 'play') return;
    const MOVES = this.moves;
    doMove(this.me.st, MOVES[m].id);
    const b = (this.songT - (this.useCam ? CAM_LAG : 0)) / BEAT;
    const i = Math.round(b) - this.respStart;
    if (i < 0 || i >= this.n) { this.float(this.player.position.clone().add(new THREE.Vector3(0, 2.4, 0)), i18n.t('miniParadeNotYet'), 'bad'); return; }
    if (this.inputs[i]) return;
    const off = Math.abs(b - Math.round(b)) * BEAT;
    if (off > (this.useCam ? CAM_WINDOW : WINDOW)) return;
    const ok = m === this.seq[i];
    const perf = off < (this.useCam ? CAM_PERFECT : PERFECT);
    this.inputs[i] = ok ? (perf ? 'perfect' : 'good') : 'wrong';
    const slot = this.slots[i]; slot.classList.add(ok ? 'ok' : 'bad');
    const pos = this.player.position.clone().add(new THREE.Vector3(0, 2.4, 0));
    if (ok) {
      this.combo++; this.maxCombo = Math.max(this.maxCombo, this.combo);
      perf ? this.perfects++ : this.goods++;
      this.score += (perf ? 4 : 2) + Math.floor(Math.min(this.combo, 10) / 2);
      sfx.note(MOVES[m].note, 0.18, 'square', 0.06);
      this.float(pos, i18n.t(perf ? 'miniParadePerfect' : 'miniParadeGood'), 'gold');
      for (const d of this.dancers) doMove(d.st, MOVES[m].id); // 다 같이 따라 함
    } else { this.misses++; this.combo = 0; this.hurt(pos, i18n.t('miniParadeWrongMove', { move: moveName(MOVES[this.seq[i]]) })); }
  }

  idle(dt, t) {
    for (const c of [this.leader, ...this.dancers, this.me]) { c.st.march = this.state === 'done' ? false : true; perform(c.st, c.av, dt, t); }
    if (this.state === 'done') this.me.av.animate(dt, t, { wave: true });
  }

  step(dt, t) {
    const MOVES = this.moves;
    this.songT += dt;
    const b = Math.floor(this.songT / BEAT + 0.0001);
    if (b !== this.lastBeat) {
      this.lastBeat = b;
      sfx.drum('kick'); setTimeout(() => sfx.drum('hat'), BEAT * 500);
      if (b >= this.callStart && b < this.callStart + this.n) {
        const i = b - this.callStart, m = this.seq[i];
        doMove(this.leader.st, MOVES[m].id); sfx.note(MOVES[m].note, 0.18, 'triangle', 0.07);
        this.slots[i].classList.add('show');
      }
      if (b === this.respStart - 1) for (const s of this.slots) s.classList.add('dim'); // 내 차례 전: 아이콘 흐리게 (외워서!)
      // 지나간 박자에 입력이 없으면 놓침
      const missI = b - this.respStart - 1;
      if (missI >= 0 && missI < this.n && !this.inputs[missI]) {
        this.inputs[missI] = 'miss'; this.slots[missI].classList.add('bad'); this.misses++; this.combo = 0;
        this.hurt(this.player.position.clone().add(new THREE.Vector3(0, 2.4, 0)), i18n.t('miniParadeMissedMove', { move: moveName(MOVES[this.seq[missI]]) }));
      }
      if (b >= this.roundEnd + 1) {
        const all = this.inputs.every((x) => x === 'perfect' || x === 'good');
        if (all) { this.cleared++; const bonus = this.n * 2; this.score += bonus; sfx.gold(); this.float(new THREE.Vector3(0, 3.5, -1), i18n.t('miniParadeRoundClear', { count: this.n, bonus }), 'gold'); }
        this.newRound(b);
      }
    }
    // 단계 안내
    const bf = this.songT / BEAT;
    const restLeft = Math.ceil(this.respStart - 0.5 - bf); // 쉬는 박자에 남은 박 (3 · 2 · 1)
    const soon = bf >= this.callStart + this.n && bf < this.respStart - 0.5, mine = bf >= this.respStart - 0.5 && bf < this.roundEnd - 0.5;
    const ph = bf < this.callStart ? i18n.t('miniParadePhaseReady') : bf < this.callStart + this.n ? i18n.t('miniParadePhaseWatch')
      : soon ? i18n.t('miniParadePhaseSoon', { count: restLeft }) : mine ? i18n.t('miniParadePhaseMine') : '👏';
    this.phaseEl.textContent = ph;
    this.phaseEl.classList.toggle('mine', soon || mine);
    // 내 차례 박자 표시
    const cur = Math.round(bf) - this.respStart;
    this.slots.forEach((s, i) => s.classList.toggle('now', i === cur && bf > this.respStart - 0.5));
    for (const c of [this.leader, ...this.dancers, this.me]) perform(c.st, c.av, dt, t);
  }

  extraText() { return i18n.t('miniParadeStatus', { round: this.round, combo: this.combo }); }
  resultRows() { return [[i18n.t('miniParadeRowCleared'), i18n.t('miniParadeCountRounds', { count: this.cleared })], [i18n.t('miniParadeRowPerfectGood'), `${this.perfects} / ${this.goods}`], [i18n.t('miniParadeRowMisses'), i18n.t('miniParadeCountTimes', { count: this.misses })], [i18n.t('miniParadeRowMaxCombo'), `${this.maxCombo}`]]; }
}

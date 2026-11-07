import * as THREE from 'three';
import { toonMat } from '../toon.js';
import { Avatar } from '../character.js';
import { rng, canvasTexture, drawTile } from '../textures.js';
import { sfx } from '../sfx.js';
import { INTRO } from './intro.js';
import { miniHud, countdown } from '../ui.js';
import { handBonusBadge } from '../cameraGames.js';
import { i18n } from '../../i18n.js';
import { miniTitle, miniHint, miniResultTitle, miniIntroLines } from './metaText.js';

const $ = (id) => document.getElementById(id);
const PRACTICE_SEC = 30; // 연습하기: 이만큼만 해 보고 끝 (하트가 줄지 않고 · 판 기록·보상 없음)

// ============================================================
//  모든 미니게임의 공통 뼈대
//  - 하위 클래스가 정의: static meta, build(), reset(), step(dt,t,keys), idle(dt,t), resultRows()
//  - 공통 처리: 카운트다운, 제한시간, 하트, HUD, 피격 깜빡임, 결과 전달
//  - 연습하기(practice): 설명 화면에서 고름 → PRACTICE_SEC 동안 하트가 줄지 않고, 끝나면 결과 대신 '진짜로 시작 / 한 번 더' 창
//  - meta.lobby 를 켠 게임은 start() 뒤 'lobby'(출발 전 대기)에서 멈추고 go() 로 카운트다운을 시작
// ============================================================
export class MiniGame {
  constructor({ onEnd, onFloat, onStart, ctx }) {
    this.onEnd = onEnd; this.onFloat = onFloat; this.onStart = onStart; this.ctx = ctx;
    const m = this.constructor.meta;
    this.meta = m;
    this.duration = m.duration || 0;
    this.maxHearts = m.hearts || 0;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(m.sky || '#a8dcf5');
    this.baseFov = m.fov || 42;
    this.camera = new THREE.PerspectiveCamera(this.baseFov, 1, 0.1, 200);
    this.ray = new THREE.Raycaster();
    this.flashTargets = [];
    this.build();
  }

  // ---------- 무대 도우미 ----------
  lights({ pos = [-6, 14, 9], size = 12, intensity = 2.0 } = {}) {
    this.scene.add(new THREE.HemisphereLight('#e0f3ff', '#7a9a55', 1.3));
    const sun = new THREE.DirectionalLight('#fff0d0', intensity);
    sun.position.set(...pos); sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -size, right: size, top: size, bottom: -size, far: 80 });
    this.scene.add(sun);
    this.sun = sun;
    return sun;
  }
  tileGround(w, h, pick, seed = 9) {
    const c = document.createElement('canvas'); c.width = w * 16; c.height = h * 16;
    const g = c.getContext('2d'); const r = rng(seed);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) drawTile(g, x * 16, y * 16, pick(x, y), r);
    const tex = canvasTexture(c);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), toonMat({ map: tex }));
    m.rotation.x = -Math.PI / 2; m.receiveShadow = true;
    this.scene.add(m);
    return m;
  }
  ndc(e, w, h) { return new THREE.Vector2((e.clientX / w) * 2 - 1, -(e.clientY / h) * 2 + 1); }

  setPlayer(skin, height = 1.6) {
    if (this.avatar) { this.scene.remove(this.avatar.root); this.avatar.dispose(); }
    this.avatar = new Avatar(skin, { height });
    if (this.avatar.handProp) this.avatar.handProp.visible = false; // 손 소품 (인형) 대신 미니게임 소품을 쥠
    this.player = this.avatar.root;
    this.scene.add(this.player);
    this.onAvatar?.();
  }

  resize(aspect) {
    this.camera.aspect = aspect;
    this.camera.fov = aspect < 1.4 ? this.baseFov * (1.4 / aspect) ** 0.8 : this.baseFov;
    this.camera.updateProjectionMatrix();
  }

  // 입력 (main.js가 전달)
  pointer() {} pointerDown() {} pointerUp() {} keyDown() {} keyUp() {}

  // ---------- 진행 ----------
  start() {
    if (!this.chosen) { this.showIntro(); return; }
    if (!this.practice) this.onStart?.(this.meta.id, this.camChoice?.on ? 'MEDIAPIPE' : this.camChoice ? 'KEYBOARD' : null); // 판 티켓 (S9): 회원이면 서버가 이 판의 시작 시각을 기록
    this.practiceT = PRACTICE_SEC;
    this.time = this.duration; this.score = 0; this.combo = 0; this.maxCombo = 0;
    this.hearts = this.maxHearts; this.hitFlash = 0;
    this.state = this.meta.lobby ? 'lobby' : 'countdown'; this.cdT = this.meta.countdown ?? 3.2; this.goT = 0;
    $('miniOverlay').innerHTML = '';
    this.reset();
    this.setupHud();
    this.camCtl?.mount(); // ✋ 손으로 하기 (camctl.js)
    this.renderHud();
  }
  restart() { this.start(); }
  // lobby → 출발: launch()(하위 클래스가 경기 기록 등을 시작) 뒤 카운트다운. skipCountdown 이면 바로 play
  go({ skipCountdown = false } = {}) {
    if (this.state !== 'lobby') return false;
    this.launch?.();
    if (skipCountdown) { this.state = 'play'; countdown(null); } else { this.state = 'countdown'; this.cdT = this.meta.countdown ?? 3.2; }
    return true;
  }

  // 카메라로도 할 수 있는 게임: { label, desc, how, on, set(on) } (손 → camctl.js, 몸 → parade·kpop이 직접 정함)
  get camChoice() { return this.camCtl?.choice || null; }
  // 들어오면 먼저: 게임 설명 + 시작 버튼 (카메라 게임은 키보드/카메라 중 골라서 시작). 다시 하기 땐 안 나옴
  showIntro() {
    const t = i18n.t, ch = this.camChoice, info = INTRO[this.meta.id] || {}, m = this.meta, lines = miniIntroLines(m.id);
    this.state = 'choose'; this.practice = false;
    const practice = !!INTRO[m.id]; // 연습하기는 설명이 있는 혼자 하는 게임만 (멀티·서바이벌 협동은 없음)
    $('miniOverlay').innerHTML = '';
    this.setupHud();
    miniHud({ showTimer: false, maxHearts: 0, score: 0, combo: '', hint: '' });
    const chips = [m.duration && t('miniIntroDuration', { seconds: m.duration }), m.hearts && t('miniIntroHearts', { count: m.hearts })].filter(Boolean);
    const camGreen = !!ch?.on;
    const el = document.createElement('div');
    el.className = `panel game-intro${info.big ? ' gi-big' : ''}`; // big: 설명 글자를 조금 크게 (intro.js)
    el.innerHTML = `<h2>${miniTitle(m)}</h2>
      ${chips.length ? `<div class="gi-chips">${chips.map((c) => `<span>${c}</span>`).join('')}</div>` : ''}
      ${lines ? `<p class="gi-goal">${lines.map((l) => `<span>${l}</span>`).join('')}</p>` : ''}
      <div class="gi-ctrl"><div><b>${t('miniIntroKeyboard')}</b><span>${miniHint(m)}</span></div>${ch ? `<div><b>${ch.label}</b><span>${ch.how || ch.desc}</span></div>` : ''}</div>
      <div class="btn-row">${ch
        ? `<button class="btn big${camGreen ? '' : ' green'}" data-on="0">${t('miniIntroStartKeyboard')}<small>1</small></button><button class="btn big${camGreen ? ' green' : ''}" data-on="1">${ch.start || ch.label}<small>2 · ${ch.desc}</small><em class="gi-bonus">${handBonusBadge()}</em></button>`
        : `<button class="btn big green" data-on="0">${t('miniIntroStart')}<small>Enter</small></button>`}${practice ? `<button class="btn big" data-practice>${t('miniIntroPractice')}<small>${t('miniIntroPracticeNote', { seconds: PRACTICE_SEC, hearts: m.hearts ? t('miniIntroPracticeHearts') : '' })}</small></button>` : ''}</div>
      <p class="gi-foot">${t('miniIntroFoot', { green: ch ? t('miniIntroFootGreen') : '', practice: practice ? t('miniIntroFootPractice') : '', camera: ch ? t('miniIntroFootCamera') : '' })}</p>`;
    const pick = (on, practice = false) => { removeEventListener('keydown', onKey); sfx.click(); ch?.set(on); this.chosen = true; this.practice = practice; this.start(); };
    const onKey = (e) => {
      if (this.state !== 'choose') return removeEventListener('keydown', onKey);
      if (e.code === 'Enter' || e.code === 'NumpadEnter') pick(!!camGreen);
      else if (practice && e.code === 'KeyP') pick(!!ch?.on, true);
      else if (ch && e.code === 'Digit1') pick(false);
      else if (ch && e.code === 'Digit2') pick(true);
    };
    el.onclick = (e) => {
      if (e.target.closest('[data-practice]')) return pick(!!ch?.on, true);
      const b = e.target.closest('[data-on]'); if (b && !b.disabled) pick(b.dataset.on === '1');
    };
    removeEventListener('keydown', this.chooseKey); this.chooseKey = onKey; // 예전 창의 키 처리는 떼어 냄
    addEventListener('keydown', onKey);
    $('miniOverlay').appendChild(el);
  }

  update(dt, t, keys) {
    if (this.state === 'choose') return; // 조작 고르는 중: 아직 reset() 전이라 화면만 보여 줌
    if (this.state === 'countdown' && this.camCtl?.pending) { // 카메라 준비될 때까지 기다림
      countdown('📷');
      this.idle(dt, t); return;
    }
    if (this.state === 'countdown') {
      // meta.countdown(초)을 정한 게임만: 정확히 그 시각에 play 로 넘어가고 '시작!'은 goOverlay 동안 겹쳐 보임
      // 정하지 않은 게임은 예전 그대로 (3.2초 + '시작!' 0.5초 뒤 play)
      const exact = this.meta.countdown != null;
      const prev = Math.ceil(this.cdT);
      this.cdT -= dt;
      const n = Math.ceil(this.cdT);
      countdown(n > 0 ? String(n) : i18n.t('miniCountdownGo'));
      if (n !== prev) n > 0 ? sfx.tick() : sfx.go();
      if (exact ? this.cdT <= 0 : this.cdT < -0.5) {
        this.state = 'play';
        if (exact) { this.goT = this.meta.goOverlay ?? 0.5; dt = -this.cdT; } // 이번 프레임에서 0초를 넘긴 만큼만 play
        else countdown(null);
      }
      if (!exact || this.state === 'countdown') { this.idle(dt, t); return; }
    }
    if (this.state !== 'play') { this.idle(dt, t); return; }
    if (this.goT > 0) { this.goT -= dt; if (this.goT <= 0) countdown(null); }
    if (this.duration) this.time = Math.max(0, this.time - dt);
    this.step(dt, t, keys);
    if (this.practice && this.state === 'play') {
      if (this.maxHearts) this.hearts = this.maxHearts; // 연습: 다쳐도 하트는 그대로
      this.practiceT -= dt;
      if (this.practiceT <= 0) this.finish();
    }
    // 피격 깜빡임
    if (this.player) {
      if (this.hitFlash > 0) { this.hitFlash -= dt; this.player.visible = Math.floor(this.hitFlash * 15) % 2 === 0; }
      else this.player.visible = true;
      for (const o of this.flashTargets) o.visible = this.player.visible;
    }
    if (this.state === 'play' && ((this.duration && this.time <= 0) || (this.maxHearts && this.hearts <= 0))) this.finish();
    this.renderHud();
  }

  hurt(pos, text = i18n.t('miniHurt')) {
    if (this.hitFlash > 0) return false;
    this.hearts--; this.combo = 0; this.hitFlash = 1.2;
    sfx.hurt();
    this.float(pos, text, 'bad');
    const v = $('view'); v.classList.remove('shake'); void v.offsetWidth; v.classList.add('shake');
    return true;
  }
  float(pos, text, cls = '') { this.onFloat?.(pos, text, cls, this.camera); }

  // 위쪽 표시줄은 React(MiniHud)가 그림 — 여기선 값만 넘김
  setupHud() {
    miniHud({ title: this.practice ? `${miniTitle(this.meta)}${i18n.t('miniPracticeSuffix')}` : miniTitle(this.meta), hint: miniHint(this.meta), maxHearts: this.maxHearts, showTimer: !!this.duration });
  }
  renderHud() {
    miniHud({
      hearts: this.hearts ?? 0,
      timer: this.duration ? Math.round((this.time / this.duration) * 1000) / 10 : 0,
      score: this.score,
      combo: [this.practice && i18n.t('miniPracticeTimer', { seconds: Math.max(0, Math.ceil(this.practiceT)) }), this.extraText?.()].filter(Boolean).join(' · '),
    });
  }

  // 도중에 나가기: 결과를 전달하지 않으므로 이번 판 보상은 반영되지 않음
  quit() {
    this.state = 'done';
    countdown(null);
    this.leave();
  }
  // 미니게임에서 나갈 때 (main.js가 부름)
  leave() { this.camCtl?.stop(); this.chosen = false; this.practice = false; }

  finish() {
    if (this.state === 'done' || this.state === 'practiceDone') return;
    if (this.practice) { this.practiceDone(); return; }
    this.state = 'done';
    countdown(null);
    sfx.end();
    this.onEnd?.({ id: this.meta.id, title: this.resultTitle?.() || miniResultTitle(this.meta, this.constructor.meta), score: this.score, coins: this.coins?.() ?? this.score, rows: this.resultRows() });
  }

  // 연습 끝: 결과·보상 없이 '진짜로 시작 / 한 번 더 연습' (Esc = 나가기는 engine 이 처리 — 그래서 'done' 이 아닌 상태로 둠)
  practiceDone() {
    this.state = 'practiceDone';
    countdown(null);
    sfx.end();
    $('miniOverlay').innerHTML = '';
    const el = document.createElement('div');
    el.className = 'panel game-intro';
    el.innerHTML = `<h2>${i18n.t('miniPracticeDoneTitle')}</h2>
      <p class="gi-goal">${i18n.t('miniPracticeDoneBody')}</p>
      <div class="btn-row"><button class="btn big green" data-go="real">${i18n.t('miniIntroStart')}<small>Enter</small></button><button class="btn big" data-go="again">${i18n.t('miniPracticeAgain')}<small>P</small></button></div>
      <p class="gi-foot">${i18n.t('miniPracticeDoneFoot')}</p>`;
    const go = (practice) => { removeEventListener('keydown', onKey); sfx.click(); this.practice = practice; this.start(); };
    const onKey = (e) => {
      if (this.state !== 'practiceDone') return removeEventListener('keydown', onKey);
      if (e.code === 'Enter' || e.code === 'NumpadEnter') go(false);
      else if (e.code === 'KeyP') go(true);
    };
    el.onclick = (e) => { const b = e.target.closest('[data-go]'); if (b) go(b.dataset.go === 'again'); };
    removeEventListener('keydown', this.chooseKey); this.chooseKey = onKey; // 나갈 때 engine 이 떼어 냄
    addEventListener('keydown', onKey);
    $('miniOverlay').appendChild(el);
  }
}

// 공통 소품
export function addFence(scene, box, x0, z0, x1, z1, color = '#8a5428') {
  const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(len));
  for (let i = 0; i <= n; i++) box(0.16, 0.8, 0.16, color, x0 + ((x1 - x0) * i) / n, 0.4, z0 + ((z1 - z0) * i) / n, scene);
  const w = Math.abs(x1 - x0) || 0.08, d = Math.abs(z1 - z0) || 0.08;
  box(w, 0.1, d, '#b5763b', (x0 + x1) / 2, 0.55, (z0 + z1) / 2, scene);
  box(w, 0.1, d, '#b5763b', (x0 + x1) / 2, 0.3, (z0 + z1) / 2, scene);
}

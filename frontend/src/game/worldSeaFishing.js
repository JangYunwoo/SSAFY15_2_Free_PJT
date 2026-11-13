import * as THREE from 'three';
import { SEA_FISH } from './seaFishCatalog.js';
import { fishingWaterAt, isSeaFishingWater, nearPier, PIER_NO_FISHING_MESSAGE } from './seaFishingShore.js';
import { armBite, armLive, biteNow, bobberOffset, createBite, hookChallenge, hookProgress, hookResult, nibbleNow, pressBite, tickBite } from './fishingBite.js';
import { catchCardHtml } from '../fishdex/fishArt.js';
import { animateCaughtFish, buildCaughtFish, disposeCaughtFish } from './caughtFishMesh.js';
import { poseShowcaseFish } from './fishShowcase.js';
import { FISHING_CHECKING_TEXT, FISHING_LOST_TEXT, FISHING_RECONNECTING_TEXT, fishingErrorText, retryFishing } from './fishingErrors.js';
import { stylize, U } from './toon.js';

// 필드 낚시 (1101 #9): 힘 모으기 → 던지기 → 찌가 둥실 · 가짜 입질 톡톡 → 진짜 입질에 찌가 쑥 + 머리 위 "!" → 연타로 낚기.
// 별도 미니게임 화면 없이 월드 장면에서 진행한다. 어종 · 길이 · 보상은 서버가 정하고 연타 결과도 서버가 다시 검증한다.
const MINNOW = SEA_FISH[0];
export const WATER_Y = -0.48;
const TURN_SPEED = 1.5;
export const READY_TEXT = 'A/D 방향 · Space/클릭 길게 눌렀다 떼어 던지기 · E 종료';
// 낚아 올린 뒤 카드 · 물고기는 Space · 클릭으로 내려놓을 때까지 남는다.
// 연타하던 손이 바로 닫지 않게 잠깐은 눌러도 무시한다.
export const DISMISS_GRACE_SECONDS = 0.5;
export const CATCH_DISMISS_HINT = 'Space · 클릭으로 내려놓기 · E 낚시 그만하기';
const RESULT_SECONDS = 1.8;
// 낚은 직후 물고기 보여 주기: 얼굴 앞에 띄운 물고기를 카메라가 오른쪽 → 정면 → 왼쪽으로 반 바퀴. Space · 클릭으로 건너뜀
export const SHOWCASE_SECONDS = 3.2;
export const SHOWCASE_HINT = 'Space · 클릭으로 건너뛰기';
const smooth01 = (x) => { const k = Math.min(1, Math.max(0, x)); return k * k * (3 - 2 * k); };
/** 물고기 머리 방향(y 회전): 던진 방향(dir)과 직각 — 오른쪽의 시작 카메라를 보게 */
//  시작점(k=0)의 카메라 쪽을 머리가 본다. y 회전 θ 는 +X 를 (cos θ, 0, -sin θ) 로 돌린다
export function showcaseHeading(dx, dz) {
  const a = Math.atan2(-dx, -dz) + Math.PI / 2;
  return Math.atan2(-Math.cos(a), Math.sin(a));
}
/**
 * k(0~1) 때 카메라 자리 · 보는 곳. 오른쪽에서 시작해 정면(+dir)을 지나 왼쪽까지 반 바퀴.
 * center: 물고기 자리 · length: 물고기 길이(m)
 */
export function showcaseOrbit(center, dx, dz, length, k) {
  const a = Math.atan2(-dx, -dz) + Math.PI / 2 + Math.PI * smooth01(k);
  const r = 0.3 + length * 1.5; // 손바닥만 한 물고기도 화면에 크게
  return {
    pos: { x: center.x + Math.sin(a) * r, y: center.y + 0.05 + length * 0.15, z: center.z + Math.cos(a) * r },
    look: { x: center.x, y: center.y, z: center.z },
  };
}

// The fishing camera faces the player from behind: screen-right is decreasing world yaw.
// 낚은 결과 한 줄: 이름 · 길이 · 등급 · 판매가 · 도감 새 등록
export const catchText = (caught, total) => `${caught.grade ? `[${caught.grade}] ` : ''}${caught.name} ${caught.lengthCm}cm 낚았다! · 지금까지 ${total}마리`
  + `${caught.salePrice ? ` · 판매가 ${caught.salePrice}냥` : ''}${caught.collection?.newSpecies ? ' · 📖 도감 새 등록!' : ''}`;
// 🐟 낚시 100마리 선물 (서버 giftItem · 고등어 크로스백): 퀘스트 완료 카드 (ui.questCompleted)
export const fishingGiftCard = (gift) => ({
  icon: '🐟', kicker: 'FISHING', heading: `${gift?.catches || 100}마리 달성!`, title: gift?.name || '고등어 크로스백', coins: 0, note: '옷장에서 메어 보세요',
});
// 처음 낚은 어종: 결과 안내 맨 위에 눈에 띄게 (2026-11-07)
export const NEW_SPECIES_TEXT = '새로운 물고기예요! 도감에 등록됐어요.';
// 낚은 결과를 칸별로: 등급 · 어종 · 크기 / 누적 · 판매가 · 도감 / 조작 안내. 칸 사이는 공백 문자가 아니라 CSS gap 으로 띄운다
export const catchParts = (caught, total) => ({
  newSpecies: !!caught.collection?.newSpecies,
  headline: [caught.grade ? `[${caught.grade}]` : null, caught.name, `${caught.lengthCm}cm`].filter(Boolean),
  stats: [`지금까지 ${total}마리`, caught.salePrice ? `판매가 ${caught.salePrice}냥` : null, caught.collection?.newSpecies ? '📖 도감 새 등록' : null].filter(Boolean),
  hint: null,
});
const withHint = (text, hint) => (text && typeof text === 'object' ? { ...text, hint } : `${text} · ${hint}`);
// 서버가 정한 입질까지 남은 시간 (초). 응답을 기다린 시간만큼 뺀다
export const waitAfterServerBite = (biteInMs, elapsed) => Math.max(0, biteInMs / 1000 - (elapsed || 0));
export const fishingTurnInput = (keys) => Number(keys.has('KeyA')) - Number(keys.has('KeyD'));
// 낚싯대 · 찌 · 줄 재질은 섬처럼 지평선을 따라 휘게 (stylize · toon.js 의 y -= z² · uCurve)
//  안 휘면 멀어질수록 섬 · 몸은 가라앉는데 낚시 도구만 제자리에 남아 머리 위로 떠올라 보였음
function part(w, h, d, color, x, y, z, parent) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), stylize(new THREE.MeshStandardMaterial({ color })));
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

// 낚싯대(손에 쥠 · tip = 줄이 나가는 끝) · 찌 · 낚싯줄 — 내 낚시와 다른 주민의 낚시 모습(others.js)이 같이 씀
const CHEM_DAY = new THREE.Color('#e8413a'), CHEM_NIGHT = new THREE.Color('#b6ff3c');
// 스프라이트 셰이더엔 project_vertex 가 없어 stylize 대신 휘기만 따로 붙임 (찌 빛무리가 찌와 같이 가라앉게)
function bentSprite(m) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uCurve = U.uCurve;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uCurve;')
      .replace('gl_Position = projectionMatrix * mvPosition;', 'mvPosition.y -= mvPosition.z * mvPosition.z * uCurve;\n\tgl_Position = projectionMatrix * mvPosition;');
  };
  m.customProgramCacheKey = () => 'seoulisland-bent-sprite';
  return m;
}
function glowHalo() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  if (!g) return null;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(210,255,120,1)');
  grad.addColorStop(0.35, 'rgba(160,255,70,.55)');
  grad.addColorStop(1, 'rgba(120,255,60,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  const sprite = new THREE.Sprite(bentSprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 })));
  sprite.scale.setScalar(0.7);
  sprite.name = 'halo';
  sprite.visible = false;
  return sprite;
}

/** 찌 형광: night 0(낮)~1(밤). 밤일수록 케미가 형광 연두로 빛나고 빛무리가 커진다 */
export function setBobberGlow(bobber, night) {
  const k = Math.min(1, Math.max(0, Number(night) || 0));
  const chem = bobber?.getObjectByName?.('chem');
  if (chem) chem.material.color.copy(CHEM_DAY).lerp(CHEM_NIGHT, k);
  const halo = bobber?.getObjectByName?.('halo');
  if (halo) { halo.visible = k > 0.05; halo.material.opacity = 0.9 * k; }
  return k;
}

export function fishingGear() {
  const rod = new THREE.Group();
  part(0.035, 0.035, 1.7, '#8a5428', 0, 0, 0.75, rod);
  part(0.07, 0.07, 0.25, '#3b2416', 0, 0, -0.08, rod);
  part(0.08, 0.08, 0.08, '#a5a5b5', 0.05, 0, 0.12, rod);
  const tip = new THREE.Object3D();
  tip.position.z = 1.65;
  rod.add(tip);
  const bobber = new THREE.Group();
  part(0.13, 0.1, 0.13, '#ffffff', 0, 0, 0, bobber);
  part(0.13, 0.1, 0.13, '#e8413a', 0, 0.1, 0, bobber);
  // 찌 끝 케미(야광 막대): 낮엔 빨강, 밤엔 형광 연두로 빛나고 둘레에 빛무리 (setBobberGlow)
  const chem = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.16, 0.045), stylize(new THREE.MeshBasicMaterial({ color: '#e8413a' })));
  chem.position.y = 0.23;
  chem.name = 'chem';
  bobber.add(chem);
  const halo = glowHalo();
  if (halo) { halo.position.y = 0.26; bobber.add(halo); }
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), stylize(new THREE.LineBasicMaterial({ color: '#f6f0e0' })));
  // 점 두 개를 매 프레임 옮기는 줄: 처음 잰 경계 구가 그대로 남아 엉뚱한 곳 기준으로 잘리지 않게 컬링하지 않음
  line.frustumCulled = false;
  bobber.visible = line.visible = false;
  return { rod, tip, bobber, line };
}

// 머리 위 "!" — 크림 말풍선 · 주황 테두리 (게임 UI 색과 같게)
function biteMark() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext?.('2d');
  if (!g) return null;
  g.fillStyle = '#FFFAEA';
  g.strokeStyle = '#F2A73B';
  g.lineWidth = 10;
  g.beginPath();
  g.arc(64, 58, 44, 0, Math.PI * 2);
  g.fill(); g.stroke();
  g.beginPath(); g.moveTo(52, 98); g.lineTo(64, 122); g.lineTo(76, 98); g.closePath();
  g.fillStyle = '#F2A73B'; g.fill();
  g.fillStyle = '#E0552B';
  g.font = 'bold 70px Jua, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('!', 64, 62);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  sprite.renderOrder = 999;
  sprite.visible = false;
  return sprite;
}

export class WorldSeaFishing {
  // piers: () => 선착장 목록 (찌가 선착장 둘레에 떨어지면 낚시하지 않음)
  constructor(scene, hudParent, onCatch, onCast, map, piers = () => []) {
    this.scene = scene;
    this.piers = piers;
    this.onCatch = onCatch;
    this.onCast = onCast;
    this.map = map;
    Object.assign(this, fishingGear());
    this.scene.add(this.bobber, this.line);
    this.mark = biteMark();
    if (this.mark) this.scene.add(this.mark);

    this.hud = document.createElement('div');
    this.hud.className = 'sea-fishing-hud';
    this.hud.hidden = true;
    this.hud.innerHTML = '<div class="sea-fishing-card" hidden></div><div class="sea-fishing-message"></div><div class="sea-fishing-meter"><i></i></div>'
      + '<div class="sea-fishing-mash" hidden><kbd class="sea-fishing-mash-key">Space</kbd><div class="sea-fishing-mash-bars">'
      + '<div class="sea-fishing-mash-fill"><i></i></div><div class="sea-fishing-mash-time"><i></i></div><small class="sea-fishing-mash-hint">클릭으로도 가능</small></div><span class="sea-fishing-mash-count"></span></div>';
    hudParent.appendChild(this.hud);
    // 낚시 안내(메시지 · 힘 막대 · 연타 · 잡은 물고기 카드)의 높이 → CSS --sea-fishing-h: 그 위로 E 칩(낚시 그만하기)을 띄움 (2026-11-02: 둘이 붙어 보임)
    if (typeof ResizeObserver === 'function') {
      new ResizeObserver(() => { if (!this.hud.hidden) document.documentElement.style.setProperty('--sea-fishing-h', `${Math.ceil(this.hud.offsetHeight)}px`); }).observe(this.hud);
    }
    this.messageEl = this.hud.querySelector('.sea-fishing-message');
    this.meterEl = this.hud.querySelector('.sea-fishing-meter');
    this.fillEl = this.meterEl.querySelector('i');
    this.cardEl = this.hud.querySelector('.sea-fishing-card');
    this.mashEl = this.hud.querySelector('.sea-fishing-mash');
    this.mashKeyEl = this.mashEl.querySelector('.sea-fishing-mash-key');
    this.mashFillEl = this.mashEl.querySelector('.sea-fishing-mash-fill i');
    this.mashTimeEl = this.mashEl.querySelector('.sea-fishing-mash-time i');
    this.mashCountEl = this.mashEl.querySelector('.sea-fishing-mash-count');
    this.phase = 'off';
    this.caught = 0;
    this.armX = -0.9;
    this.arm = -0.9;
    this.tmp = new THREE.Vector3();
    this.from = new THREE.Vector3();
    this.to = new THREE.Vector3();
  }

  get active() { return this.phase !== 'off'; }

  // 글 한 줄이거나, 낚은 결과(catchParts)면 칸별 요소로 그린다 (서버 값은 textContent 로만 넣음)
  message(text) {
    if (!text || typeof text !== 'object') { this.messageEl.textContent = text ?? ''; return; }
    const el = this.messageEl, doc = el.ownerDocument;
    el.textContent = '';
    const box = doc.createElement('div');
    box.className = 'sea-fishing-result';
    if (text.newSpecies) {
      const banner = doc.createElement('strong');
      banner.className = 'sea-fishing-new';
      banner.textContent = NEW_SPECIES_TEXT;
      box.append(banner);
    }
    for (const [cls, items] of [['sea-fishing-head', text.headline], ['sea-fishing-stats', text.stats], ['sea-fishing-hint', text.hint ? [text.hint] : []]]) {
      if (!items?.length) continue;
      const line = doc.createElement('div');
      line.className = `sea-fishing-line ${cls}`;
      for (const item of items) { const span = doc.createElement('span'); span.textContent = item; line.append(span); }
      box.append(line);
    }
    el.append(box);
  }
  meter(value) {
    this.meterEl.hidden = value == null;
    if (value != null) this.fillEl.style.width = `${Math.round(THREE.MathUtils.clamp(value, 0, 1) * 100)}%`;
  }
  // 연타 HUD (DOM 이 없는 테스트용 부분 객체에서는 건너뜀)
  mash(run) {
    if (!this.mashEl) return;
    this.mashEl.hidden = !run;
    if (!run?.challenge) return;
    const p = hookProgress(run);
    this.mashFillEl.style.width = `${Math.round(p.filled * 100)}%`;
    this.mashTimeEl.style.width = `${Math.round(p.timeLeft * 100)}%`;
    this.mashTimeEl.classList.toggle('urgent', run.challenge.windowMs - run.hookMs <= 1000);
    this.mashCountEl.textContent = `${run.presses} / ${run.challenge.presses}`;
  }
  showMark(on) { if (this.mark) this.mark.visible = !!on; }
  /** 밤 정도 (0~1, 엔진이 매 프레임) — 찌가 형광으로 */
  setNight(night) { if (this.bobber) setBobberGlow(this.bobber, night); }
  /** 낚은 물고기 보여 주기 중이면 카메라 자리 { pos, look }, 아니면 null (엔진이 카메라를 덮어씀) */
  showcaseView() { return this.showcase?.view || null; }
  // 보여 주기 끝 (다 돌았거나 Space · 클릭): 물고기는 다시 줄에 매달리고 카드가 뜬다
  endShowcase() {
    const sc = this.showcase;
    if (!sc) return;
    this.showcase = null;
    if (this.rod) this.rod.visible = true;
    if (this.line) this.line.visible = true;
    const inner = this.heldFish?.userData?.inner;
    if (inner) { inner.rotation.z = Math.PI / 2; inner.position.y = -0.5 * this.heldFish.userData.length; }
    if (sc.fish) this.showCard(sc.fish);
    this.dismissT = DISMISS_GRACE_SECONDS;
    if (sc.text) this.message(sc.text);
  }
  showCard(caught) {
    if (!this.cardEl) return;
    this.cardEl.innerHTML = catchCardHtml(caught, this.caught) + `<p class="sea-fishing-card-hint">${CATCH_DISMISS_HINT}</p>`;
    const photo = this.cardEl.querySelector?.('[data-catch-photo]');
    photo?.addEventListener('error', () => {
      photo.hidden = true;
      const fallback = photo.nextElementSibling;
      if (fallback) fallback.hidden = false;
    }, { once: true });
    this.cardEl.hidden = false;
  }
  hideCard() { if (this.cardEl) this.cardEl.hidden = true; }
  // 낚은 물고기를 줄 끝에 매단다 (장면이 없는 테스트용 부분 객체에서는 건너뜀)
  showHeldFish(caught) {
    this.hideHeldFish();
    if (!this.scene) return;
    this.heldFish = buildCaughtFish(caught);
    this.heldCatch = caught;
    this.scene.add(this.heldFish);
  }
  /** 다른 화면에 보낼, 지금 들고 있는 물고기 겉모습 (없으면 null) */
  heldFishLook() {
    if (this.phase !== 'caught' || !this.holding || !this.heldCatch) return null;
    const { speciesCode, shape, color, grade, lengthCm } = this.heldCatch;
    return { speciesCode, shape, color, grade, lengthCm };
  }
  hideHeldFish() {
    this.showcase = null;
    if (this.rod) this.rod.visible = true;
    this.heldCatch = null;
    if (this.heldFish) disposeCaughtFish(this.heldFish);
    this.heldFish = null;
  }
  // 낚은 물고기를 얼굴 앞에 옆으로 띄우고 카메라 반 바퀴 시작 (카드는 끝난 뒤)
  startShowcase(fish, text) {
    const inner = this.heldFish?.userData?.inner;
    if (!inner || !this.avatar?.joints?.head || !this.spot) { this.showCard(fish); return false; }
    inner.rotation.z = 0; inner.position.y = 0; // 매달린 자세(머리 위) → 옆으로 누운 자세
    if (this.rod) this.rod.visible = false;
    if (this.line) this.line.visible = false;
    this.showcase = { t: 0, fish, text, view: null, center: new THREE.Vector3() };
    this.dismissT = SHOWCASE_SECONDS + 1;
    this.message(withHint(text, SHOWCASE_HINT));
    this.onShowcase?.(fish);
    return true;
  }

  /** 낚아 든 물고기 내려놓기 → 다시 던질 준비. 내려놓았으면 true */
  dismiss() {
    if (this.phase !== 'caught' || !this.holding || this.dismissT > 0) return false;
    this.holding = false;
    this.hideCard();
    this.hideHeldFish();
    if (this.bobber) this.bobber.visible = true;
    this.phase = 'ready'; this.armX = -0.9;
    this.message(READY_TEXT);
    return true;
  }

  start(player, avatar, spot) {
    if (this.active) this.stop();
    this.player = player;
    this.avatar = avatar;
    this.spot = spot;
    this.phase = 'ready';
    this.castToken = (this.castToken || 0) + 1;
    this.fish = null;
    this.run = null;
    this.pendingResult = null;
    this.hookPromise = null;
    this.held = false;
    this.heldInputs?.clear();
    this.holding = false;
    this.caught = 0;
    this.arm = this.armX = -0.9;
    this.rod.position.set(0, -1.3 * avatar.s, 0);
    avatar.joints.handR.add(this.rod);
    this.bobber.visible = this.line.visible = true;
    this.hud.hidden = false;
    this.hideCard();
    this.mash(null);
    this.showMark(false);
    this.meter(null);
    this.message(READY_TEXT);
    this.rodCare?.open();
  }

  stop() {
    this.cancelCast();
    this.rodCare?.close();
    this.phase = 'off';
    this.castToken = (this.castToken || 0) + 1;
    this.pendingResult = null;
    this.run = null;
    this.held = false;
    this.heldInputs?.clear();
    this.holding = false;
    this.hideHeldFish();
    this.rod.removeFromParent();
    this.bobber.visible = this.line.visible = false;
    this.hud.hidden = true;
    this.hideCard();
    this.mash(null);
    this.showMark(false);
    this.player = this.avatar = this.spot = null;
  }

  turn(direction, dt) {
    if (!direction || !this.spot || !['ready', 'charge'].includes(this.phase)) return;
    const delta = direction * TURN_SPEED * dt;
    const yaw = Math.atan2(this.spot.dx, this.spot.dz) + delta;
    this.spot.dx = Math.sin(yaw);
    this.spot.dz = Math.cos(yaw);
    return delta;
  }

  // Space · 마우스: 꾹 눌러 힘 모으기 / 찌가 물에 있으면 당기기(연타)
  press(source = 'legacy') {
    if (!this.active || (source === 'legacy' && this.held)) return;
    this.heldInputs ||= new Set();
    if (this.heldInputs.has(source)) return;
    this.heldInputs.add(source);
    this.held = true;
    // 결과를 보는 중: 보여 주기 중이면 건너뛰기, 낚아 든 물고기면 내려놓기만 한다 (이 누름으로 던지지 않음 — 떼고 다시 눌러야 힘 모으기)
    if (this.phase === 'caught' && this.showcase) { this.endShowcase(); return; }
    if (this.phase === 'caught') { this.dismiss(); return; }
    if (this.phase === 'ready') {
      if (this.rodCare && !this.rodCare.canCast()) { void this.rodCare.attemptCast?.(); return; }
      this.phase = 'charge'; this.chargeT = 0; this.meter(0);
      this.hideCard();
      this.message('던질 힘을 모으는 중…');
    } else this.tap();
  }

  // Space · 클릭 한 번 = 당기기. 진짜 입질 전이면 도망, "!" 뒤면 연타 1회
  tap() {
    if (this.phase !== 'wait' && this.phase !== 'bite') return;
    if (!this.run) this.run = createBite();
    // 서버가 입질 시각을 아직 안 알려 줬으면 벌주지 않는다 (응답 대기). 실시간 입질은 신호가 오기 전 누름 = 일찍 당김
    if (this.phase === 'wait' && this.run.biteAt == null && !this.run.live) { this.message('입질 정보를 확인하는 중…'); return; }
    const r = pressBite(this.run);
    // 실시간 입질: 처음 당기기를 서버 시계로 기록 (일찍이면 서버도 달아난 것으로 남김)
    if ((r === 'early' || r === 'press' || r === 'hooked') && this.run.live && !this.hookPromise) this.sendHook(r !== 'early');
    if (r === 'early') {
      this.pendingResult = { caught: false, text: '너무 일찍 당겼어요! 물고기가 놀라서 달아났어요' };
      this.message('앗, 너무 일찍 당겼어요!');
      this.retrieve();
    } else if (r === 'press') {
      this.mash(this.run);
      this.mashKeyAnimation?.cancel();
      this.mashKeyAnimation = this.mashKeyEl?.animate?.([{ transform: 'translateY(2px)' }, { transform: 'none' }], 110);
      this.armX = -1.5;
    } else if (r === 'hooked') {
      this.land();
    }
  }

  // 채팅·창 전환으로 포커스를 넘길 때 누르기는 해제하되, 충전 중인 찌를 던지지는 않는다.
  cancelInput() {
    this.held = false;
    this.heldInputs?.clear();
    if (this.phase !== 'charge') return;
    this.phase = 'ready';
    this.chargeT = this.power = 0;
    this.armX = -0.9;
    this.meter(null);
    this.message(READY_TEXT);
  }

  release(source = 'legacy') {
    this.heldInputs?.delete(source);
    this.held = !!this.heldInputs?.size;
    if (this.held) return;
    if (this.phase !== 'charge') return;
    this.phase = 'fly'; this.flyT = 0;
    this.castToken = (this.castToken || 0) + 1;
    this.fish = null;
    this.run = null;
    this.pendingResult = null;
    this.hookPromise = null;
    this.pollT = 0; this.pollBusy = false; this.seenNibbles = 0;
    this.meter(null);
    this.from.copy(this.tip.getWorldPosition(this.tmp));
    const distance = (2.2 + this.power * 4) * 3;
    this.to.set(this.player.position.x + this.spot.dx * distance, WATER_Y,
      this.player.position.z + this.spot.dz * distance);
    this.armX = -0.5;
    this.message('찌를 던졌어요');
  }

  cancelCast(fish = this.fish) {
    if (!fish?.castId) return;
    Promise.resolve().then(() => this.onCancel?.(fish)).catch(() => {});
  }

  retrieve() {
    if (!this.pendingResult?.caught) this.cancelCast();
    this.phase = 'retrieve';
    this.retT = 0;
    this.from.copy(this.bobber.position);
    this.meter(null);
    this.mash(null);
    this.showMark(false);
  }

  // 찌가 물에 닿은 뒤 서버(또는 손님 체험) 응답으로 진짜 입질 시각 · 연타 조건을 정한다
  armFromFish(fish) {
    if (!this.run || this.run.phase !== 'wait') return;
    // 실시간 입질: 입질 시각을 모른다 — 서버 신호(liveSignal) · 확인 요청(onPoll)으로만 온다
    if (fish?.liveBite) { armLive(this.run, hookChallenge(fish)); return; }
    const seconds = Number.isFinite(fish?.biteInMs) ? waitAfterServerBite(fish.biteInMs, this.run.t)
      : Math.max(0.8, (this.clientWait ?? 2) - this.run.t);
    armBite(this.run, seconds, hookChallenge(fish));
  }

  /** 실시간 입질 신호 { t:fish-bite, castId, kind: nibble | bite } — 지금 던진 찌의 것만 */
  liveSignal(message) {
    if (!message || !this.run?.live || this.phase !== 'wait' || message.castId !== this.fish?.castId) return;
    if (message.kind === 'nibble') { nibbleNow(this.run); this.seenNibbles = (this.seenNibbles || 0) + 1; }
    else if (message.kind === 'bite') biteNow(this.run);
  }

  /** 실시간 접속이 끊겼을 때를 위해 가끔 서버에 "지금까지 일어난 일"을 물어본다 (2초 뒤부터 1.5초마다) */
  pollSignal(dt) {
    this.pollT = (this.pollT || 0) + dt;
    if (this.pollBusy || this.pollT < 2 || !this.onPoll || !this.fish?.castId) return;
    this.pollT = 0.5;
    this.pollBusy = true;
    const token = this.castToken, run = this.run;
    Promise.resolve().then(() => this.onPoll(this.fish)).then((signal) => {
      if (token !== this.castToken || run !== this.run || this.phase !== 'wait') return;
      if (signal?.bite) biteNow(run);
      else if (Number.isInteger(signal?.nibbles) && signal.nibbles > (this.seenNibbles || 0)) { this.seenNibbles = signal.nibbles; nibbleNow(run); }
    }).catch(() => {}).finally(() => { if (token === this.castToken) this.pollBusy = false; });
  }

  /** 처음 당기기를 서버에 기록 (실시간 입질). 거절되면(일찍 · 늦게 · 달아남) 서버 안내로 끝낸다 */
  sendHook(expectOk) {
    const token = this.castToken;
    const valid = () => token === this.castToken && this.active;
    // 연결 문제면 같은 당기기를 다시 보낸다 (서버는 이미 당긴 던지기에 같은 성공 응답)
    const sent = !expectOk ? Promise.resolve().then(() => this.onHook?.(this.fish))
      : retryFishing(() => this.onHook?.(this.fish), {
        stillValid: valid, onRetry: () => { if (this.phase === 'claim') this.message(FISHING_RECONNECTING_TEXT); },
      });
    this.hookPromise = sent;
    sent.catch((error) => {
      if (!expectOk || !valid() || !['bite', 'claim'].includes(this.phase)) return;
      if (this.phase === 'claim') return; // land() 가 같은 오류를 받아 안내한다
      this.pendingResult = { caught: false, text: fishingErrorText(error) };
      this.message(this.pendingResult.text);
      this.retrieve();
    });
    if (!expectOk) sent.catch(() => {});
  }

  // 연타를 다 채움 → 서버에 연타 결과를 보내 끌어올리기
  land() {
    this.phase = 'claim';
    this.mash(null);
    this.showMark(false);
    this.armX = -2.3;
    this.message('끌어올리는 중…');
    const token = this.castToken;
    const result = hookResult(this.run);
    const valid = () => token === this.castToken && this.active;
    // 연타를 다 채운 뒤의 연결 문제는 바로 실패로 보이지 않고, 같은 castId · 같은 요청으로 먼저 다시 보낸다.
    // 서버는 castId 마다 같은 Idempotency-Key 로 받으므로 다시 보내도 물고기가 두 번 생기지 않는다.
    Promise.resolve(this.hookPromise).then(() => retryFishing(() => this.onCatch?.(this.fish, result), {
      stillValid: valid, onRetry: () => this.message(FISHING_CHECKING_TEXT),
    })).then((caught) => {
      if (!valid()) return;
      if (!caught?.name || !Number.isInteger(caught.lengthCm)) throw new Error(FISHING_LOST_TEXT);
      this.pendingResult = { caught: true, text: catchParts(caught, this.caught + 1), fish: caught };
      this.retrieve();
    }).catch((error) => {
      if (token !== this.castToken || !this.active) return;
      this.pendingResult = { caught: false, text: fishingErrorText(error) };
      this.retrieve();
    });
  }

  update(dt, t) {
    if (!this.active) return;
    this.rodCare?.update();
    const b = this.bobber;
    if (this.phase === 'charge') {
      this.chargeT += dt;
      this.power = (1 - Math.cos(this.chargeT * 3.2)) / 2;
      this.armX = -1.4 - this.power * 1.3;
      this.meter(this.power);
    } else if (this.phase === 'fly') {
      this.flyT += dt / 0.6;
      const k = Math.min(1, this.flyT);
      b.position.lerpVectors(this.from, this.to, k);
      b.position.y += Math.sin(k * Math.PI) * 1.2;
      if (k >= 1) {
        if (!isSeaFishingWater(this.map, this.to.x, this.to.z)) {
          this.pendingResult = { caught: false, text: '찌가 물에 닿지 않았어요. 다시 던져 보세요.' };
          this.retrieve();
        } else if (nearPier(this.piers?.(), this.to.x, this.to.z)) {
          this.pendingResult = { caught: false, text: `${PIER_NO_FISHING_MESSAGE}. 다른 쪽으로 던져 보세요.` };
          this.retrieve();
        } else {
          this.phase = 'wait';
          this.run = createBite();
          this.clientWait = 1.3 + Math.random() * 3; // 서버 입질 시각이 없을 때(손님 체험 · 예전 규칙)
          this.armX = -1; this.message('찌를 지켜보세요… 진짜 입질에 "!"가 뜨면 연타!');
          const token = this.castToken;
          const spot = { x: this.to.x, z: this.to.z, water: fishingWaterAt(this.map, this.to.x, this.to.z) };
          Promise.resolve().then(() => this.onCast?.(spot) || MINNOW).then((fish) => {
            if (token !== this.castToken || !this.active) { this.cancelCast(fish); return; }
            this.fish = fish;
            // 낚시 v2: 입질 시각은 서버가 정한다 (그보다 빨리 낚으면 서버가 거절)
            this.armFromFish(fish);
          }).catch((error) => {
            if (token !== this.castToken || !this.active) return;
            // 서버가 거절한 이유(출항권 · 구역 · 정박 등)는 찌를 거둔 뒤에도 잠깐 남긴다 (바로 '던질 준비' 로 덮지 않음)
            this.pendingResult = { caught: false, text: error?.message || '낚시 기록을 시작하지 못했어요' };
            this.message(this.pendingResult.text);
            this.retrieve();
          });
        }
      }
    } else if (this.phase === 'wait') {
      if (!this.run) this.run = createBite();
      if (this.run.live) this.pollSignal(dt);
      const ev = tickBite(this.run, dt);
      b.position.y = WATER_Y + bobberOffset(this.run, t);
      this.armX = ev === 'nibble' ? -1.08 : -1;
      if (ev === 'bite') {
        this.phase = 'bite';
        this.showMark(true);
        this.mash(this.run);
        this.message('입질이다! 빠르게 연타!');
      }
    } else if (this.phase === 'bite') {
      const ev = tickBite(this.run, dt);
      b.position.y = WATER_Y + bobberOffset(this.run, t);
      this.armX = -1.2 + Math.sin(t * 24) * 0.1;
      this.mash(this.run);
      if (ev === 'escape') {
        this.pendingResult = { caught: false, text: '물고기가 바늘을 털고 달아났어요. 다시 던져 보세요' };
        this.message('놓쳤어요…');
        this.retrieve();
      }
    } else if (this.phase === 'claim') {
      b.position.y = WATER_Y - 0.05 + Math.sin(t * 18) * 0.05;
    } else if (this.phase === 'caught') {
      if (this.holding) {
        this.dismissT = Math.max(0, (this.dismissT || 0) - dt);
        this.armX = -2.1;
      } else {
        this.caughtT -= dt;
        if (this.caughtT <= 0) { this.phase = 'ready'; this.armX = -0.9; this.message(READY_TEXT); }
      }
    } else if (this.phase === 'retrieve') {
      this.retT += dt / 0.45;
      const k = Math.min(1, this.retT);
      b.position.lerpVectors(this.from, this.tip.getWorldPosition(this.tmp), k);
      b.position.y += Math.sin(k * Math.PI) * 0.6;
      if (k >= 1) {
        this.armX = -0.9;
        if (this.pendingResult) {
          const result = this.pendingResult;
          this.pendingResult = null;
          this.phase = 'caught';
          if (result.caught) {
            // 낚았다: 카드 · 물고기는 내려놓을 때까지 그대로
            this.caught++;
            this.holding = true; this.dismissT = DISMISS_GRACE_SECONDS;
            this.message(result.text);
            if (result.fish) { this.showHeldFish(result.fish); this.startShowcase(result.fish, result.text); }
            if (this.bobber && this.heldFish) this.bobber.visible = false;
          } else { this.caughtT = RESULT_SECONDS; this.message(result.text); } // 실패 · 오류 안내는 잠깐 보이고 저절로 넘어감
        } else {
          this.phase = 'ready'; this.message(READY_TEXT);
        }
      }
    }

    // 머리 위 "!" — 통통 튀며 살짝 커졌다 작아짐
    if (this.mark?.visible && this.avatar?.joints?.head) {
      this.avatar.joints.head.getWorldPosition(this.mark.position);
      this.mark.position.y += 0.95 + Math.abs(Math.sin(t * 9)) * 0.12;
      this.mark.scale.setScalar(0.62 + Math.sin(t * 18) * 0.04);
    }
    this.arm += (this.armX - this.arm) * Math.min(1, dt * (this.phase === 'fly' ? 25 : 12));
    this.avatar.joints.armR.rotation.x = this.arm;
    this.avatar.joints.armR.rotation.z = 0.05;
    this.tip.getWorldPosition(this.tmp);
    if (this.phase === 'ready' || this.phase === 'charge') b.position.set(this.tmp.x, this.tmp.y - 0.55, this.tmp.z);
    if (this.heldFish && this.showcase) {
      // 실제 관절로 양손에 물고기를 들고, 잡은 사람의 카메라만 그 주위를 반 바퀴 돈다.
      const sc = this.showcase, fish = this.heldFish;
      sc.t += dt;
      poseShowcaseFish(this.avatar, fish, t, sc.center);
      sc.view = showcaseOrbit(sc.center, this.spot.dx, this.spot.dz, fish.userData.length, sc.t / SHOWCASE_SECONDS);
      b.position.set(this.tmp.x, this.tmp.y - 0.7, this.tmp.z);
      if (sc.t >= SHOWCASE_SECONDS) this.endShowcase();
    } else if (this.heldFish) {
      // 줄 끝(입)에 매달려 살랑살랑
      b.position.set(this.tmp.x, this.tmp.y - 0.7, this.tmp.z);
      this.heldFish.position.set(b.position.x, b.position.y + 0.15, b.position.z);
      animateCaughtFish(this.heldFish, t);
    }
    const pos = this.line.geometry.attributes.position;
    pos.setXYZ(0, this.tmp.x, this.tmp.y, this.tmp.z);
    pos.setXYZ(1, b.position.x, b.position.y + 0.15, b.position.z);
    pos.needsUpdate = true;
  }

  dispose() {
    this.stop();
    this.scene.remove(this.bobber, this.line);
    if (this.mark) { this.scene.remove(this.mark); this.mark.material.map?.dispose(); this.mark.material.dispose(); }
    this.hud.remove();
    this.rod.traverse((obj) => { obj.geometry?.dispose(); obj.material?.dispose(); });
    this.bobber.traverse((obj) => { obj.geometry?.dispose(); obj.material?.dispose(); });
    this.line.geometry.dispose(); this.line.material.dispose();
  }
}
